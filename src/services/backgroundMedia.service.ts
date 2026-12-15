import type {BackgroundAsset, BackgroundSettings} from '../utils/backgroundSettings';
import {backgroundService, subscribeBackgroundStorageChanges} from './background.service';

/**
 * 背景素材的内存缓存 / 预取控制器。
 *
 * 解决三个重复读取：
 * - 组件每次挂载（包括 React StrictMode 的二次挂载）都从 IndexedDB 读整份 Blob；
 * - 主题切换时 `useSkinBackground` 为了判断素材存在把整份素材读一遍，组件随后再读一遍；
 * - 同一 id 的素材被覆盖写入（主题包 `skin:<id>`）后，缓存里仍是旧内容。
 *
 * 这里统一持有「IndexedDB → Blob/HTML → ObjectURL」这段生命周期：
 * - **in-flight 去重**：同一个 id 同时只发一次读取，后来者复用同一个 Promise；
 * - **有界 LRU**：视频默认最多 2 份、网页默认最多 4 份；正在被组件显示（`refs > 0`）
 *   的条目不参与淘汰，等最后一个 lease 归还后再按上限回收；
 * - **ObjectURL 生命周期**：缓存条目创建一次 URL，淘汰 / 失效 / 归还最后一份引用后
 *   `revokeObjectURL`；组件只持有 lease，不自己 create/revoke；
 * - **失效通知**：存储层写入或删除时（`subscribeBackgroundStorageChanges`）清掉同 id 缓存，
 *   并通知订阅者（背景组件据此重新取内容，覆盖同 id 更换素材的场景）。
 *
 * 注意：`load` / `loadWeb` 仍由存储服务提供；这里的 `prefetch*` 是**读来缓存**，
 * `has` / `hasWeb` 才是只探测存在性的轻量接口（调用方在 prefetch 前先用它）。
 */

/** 视频/图片素材的基本信息；主题切换时用它填 `BackgroundAsset` 的元数据。 */
export interface BackgroundVideoInfo {
    size: number;
    /** 原始 MIME（可能为空，视导入时的 File 而定） */
    type: string;
}

/** 网页壁纸的基本信息。`size` 为 HTML 文本长度，与旧实现保持一致。 */
export interface BackgroundWebInfo {
    size: number;
}

/** 视频/图片素材的展示租约：组件借到 URL，归还时由缓存决定是否回收。 */
export interface BackgroundVideoLease {
    url: string;
    release: () => void;
}

/** 网页壁纸的展示租约。 */
export interface BackgroundWebLease {
    html: string;
    release: () => void;
}

export type BackgroundMediaKind = 'video' | 'web';

/** 某个 id 的缓存被失效（写入/删除/手动 invalidate）。 */
export interface BackgroundMediaInvalidation {
    kind: BackgroundMediaKind;
    id: string;
}

/** 创建独立缓存实例所需的外部依赖（便于测试时注入假读取与假 URL）。 */
export interface BackgroundMediaCacheDeps {
    loadVideo: (id: string) => Promise<Blob | null>;
    loadWeb: (id: string) => Promise<string | null>;
    createObjectUrl: (blob: Blob) => string;
    revokeObjectUrl: (url: string) => void;
    /** 可选覆盖近似值，默认见 {@link DEFAULT_MAX_VIDEO_ENTRIES} / {@link DEFAULT_MAX_WEB_ENTRIES}。 */
    maxVideoEntries?: number;
    maxWebEntries?: number;
}

export interface BackgroundMediaCache {
    /** 预取视频/图片素材；命中缓存或复用 in-flight 读取，不产生租约。失败返回 null。 */
    prefetchVideo: (id: string) => Promise<BackgroundVideoInfo | null>;
    /** 预取网页壁纸 HTML；语义同 {@link BackgroundMediaCache.prefetchVideo}。 */
    prefetchWeb: (id: string) => Promise<BackgroundWebInfo | null>;
    /** 取得展示租约；必须调用 `lease.release()`。素材不存在/读取失败返回 null。 */
    retainVideo: (id: string) => Promise<BackgroundVideoLease | null>;
    /** 取得网页壁纸展示租约；语义同 {@link BackgroundMediaCache.retainVideo}。 */
    retainWeb: (id: string) => Promise<BackgroundWebLease | null>;
    /** 丢弃某视频 id 的缓存并通知订阅者（同 id 内容替换时用）。 */
    invalidateVideo: (id: string) => void;
    /** 丢弃某网页 id 的缓存并通知订阅者。 */
    invalidateWeb: (id: string) => void;
    /** 订阅缓存失效通知，返回取消订阅函数。 */
    subscribe: (listener: (change: BackgroundMediaInvalidation) => void) => () => void;
    /** 清空全部缓存（测试 / 窗口关闭前可按需调用）。 */
    clear: () => void;
}

/**
 * 视频缓存上限。
 *
 * 切换皮肤时当前背景被借出（`refs = 1`），下一套皮肤要能预取进来，所以至少 2；
 * 再大就会同时持有过多大 Blob（单文件上限 512MB）。超出的按 LRU 淘汰。
 */
export const DEFAULT_MAX_VIDEO_ENTRIES = 2;

/** 网页壁纸缓存上限；HTML 有 1MB 上限，留 4 份也足够小。 */
export const DEFAULT_MAX_WEB_ENTRIES = 4;

interface VideoEntry {
    id: string;
    blob: Blob;
    url: string;
    refs: number;
    lastUsed: number;
    revoked: boolean;
}

interface WebEntry {
    id: string;
    html: string;
    refs: number;
    lastUsed: number;
}

/**
 * 创建一个独立的背景缓存实例。
 *
 * 生产环境用模块底部的单例 `backgroundMediaService`；测试可以注入假的读取函数与
 * ObjectURL 实现来验证去重、淘汰和 revoke 生命周期，不依赖浏览器。
 */
export function createBackgroundMediaCache(deps: BackgroundMediaCacheDeps): BackgroundMediaCache {
    const maxVideoEntries = Math.max(1, deps.maxVideoEntries ?? DEFAULT_MAX_VIDEO_ENTRIES);
    const maxWebEntries = Math.max(1, deps.maxWebEntries ?? DEFAULT_MAX_WEB_ENTRIES);

    const videos = new Map<string, VideoEntry>();
    const webs = new Map<string, WebEntry>();
    const videoLoads = new Map<string, Promise<VideoEntry | null>>();
    const webLoads = new Map<string, Promise<WebEntry | null>>();
    /* 每次失效递增；异步读取完成时若代次已变，说明期间内容被覆盖，结果不能写回缓存。 */
    const videoEpochs = new Map<string, number>();
    const webEpochs = new Map<string, number>();
    const listeners = new Set<(change: BackgroundMediaInvalidation) => void>();
    /* 用单调计数器做 LRU，不依赖 Date.now() 的时钟精度。 */
    let tick = 0;
    const nextTick = () => ++tick;

    const emit = (change: BackgroundMediaInvalidation) => {
        for (const listener of [...listeners]) {
            try {
                listener(change);
            } catch {
                /* 一个订阅者失败不影响其余订阅者 */
            }
        }
    };

    const revokeVideoEntry = (entry: VideoEntry) => {
        if (entry.revoked) return;
        entry.revoked = true;
        try {
            deps.revokeObjectUrl(entry.url);
        } catch {
            /* URL 已失效 / 环境不支持：忽略 */
        }
    };

    const trimVideos = () => {
        if (videos.size <= maxVideoEntries) return;
        const evictable = [...videos.values()]
            .filter((entry) => entry.refs === 0)
            .sort((a, b) => a.lastUsed - b.lastUsed);
        for (const entry of evictable) {
            if (videos.size <= maxVideoEntries) break;
            videos.delete(entry.id);
            revokeVideoEntry(entry);
        }
    };

    const trimWebs = () => {
        if (webs.size <= maxWebEntries) return;
        const evictable = [...webs.values()]
            .filter((entry) => entry.refs === 0)
            .sort((a, b) => a.lastUsed - b.lastUsed);
        for (const entry of evictable) {
            if (webs.size <= maxWebEntries) break;
            webs.delete(entry.id);
        }
    };

    const releaseVideoEntry = (entry: VideoEntry) => {
        if (entry.refs > 0) entry.refs -= 1;
        if (entry.refs > 0) return;
        if (videos.get(entry.id) === entry) trimVideos();
        else revokeVideoEntry(entry);
    };

    const releaseWebEntry = (entry: WebEntry) => {
        if (entry.refs > 0) entry.refs -= 1;
        if (entry.refs > 0) return;
        if (webs.get(entry.id) === entry) trimWebs();
    };

    const loadVideoEntry = async (id: string, epoch: number): Promise<VideoEntry | null> => {
        try {
            const blob = await deps.loadVideo(id);
            if (!blob) return null;
            if ((videoEpochs.get(id) ?? 0) !== epoch) return null;
            const cached = videos.get(id);
            if (cached) {
                cached.lastUsed = nextTick();
                return cached;
            }
            let url: string;
            try {
                url = deps.createObjectUrl(blob);
            } catch {
                return null;
            }
            const entry: VideoEntry = {id, blob, url, refs: 0, lastUsed: nextTick(), revoked: false};
            videos.set(id, entry);
            trimVideos();
            return entry;
        } catch {
            return null;
        }
    };

    const loadWebEntry = async (id: string, epoch: number): Promise<WebEntry | null> => {
        try {
            const html = await deps.loadWeb(id);
            if (!html) return null;
            if ((webEpochs.get(id) ?? 0) !== epoch) return null;
            const cached = webs.get(id);
            if (cached) {
                cached.lastUsed = nextTick();
                return cached;
            }
            const entry: WebEntry = {id, html, refs: 0, lastUsed: nextTick()};
            webs.set(id, entry);
            trimWebs();
            return entry;
        } catch {
            return null;
        }
    };

    const ensureVideo = (id: string): Promise<VideoEntry | null> => {
        const cached = videos.get(id);
        if (cached) {
            cached.lastUsed = nextTick();
            return Promise.resolve(cached);
        }
        const pending = videoLoads.get(id);
        if (pending) return pending;
        const epoch = videoEpochs.get(id) ?? 0;
        const promise = loadVideoEntry(id, epoch);
        videoLoads.set(id, promise);
        void promise.then(() => {
            if (videoLoads.get(id) === promise) videoLoads.delete(id);
        });
        return promise;
    };

    const ensureWeb = (id: string): Promise<WebEntry | null> => {
        const cached = webs.get(id);
        if (cached) {
            cached.lastUsed = nextTick();
            return Promise.resolve(cached);
        }
        const pending = webLoads.get(id);
        if (pending) return pending;
        const epoch = webEpochs.get(id) ?? 0;
        const promise = loadWebEntry(id, epoch);
        webLoads.set(id, promise);
        void promise.then(() => {
            if (webLoads.get(id) === promise) webLoads.delete(id);
        });
        return promise;
    };

    const invalidateVideo = (id: string) => {
        videoEpochs.set(id, (videoEpochs.get(id) ?? 0) + 1);
        videoLoads.delete(id);
        const entry = videos.get(id);
        if (entry) {
            videos.delete(id);
            /* 正在被组件显示时不能立即 revoke；等 release 时 map 中已无此条，由 release 回收。 */
            if (entry.refs === 0) revokeVideoEntry(entry);
        }
        emit({kind: 'video', id});
    };

    const invalidateWeb = (id: string) => {
        webEpochs.set(id, (webEpochs.get(id) ?? 0) + 1);
        webLoads.delete(id);
        webs.delete(id);
        emit({kind: 'web', id});
    };

    const retainVideo = async (id: string): Promise<BackgroundVideoLease | null> => {
        /* ensure 与 refs++ 之间没有 await，但缓存可能在 await 恢复前被其它请求淘汰/失效，
           所以拿到条目后还要确认它仍在 map 中，最多重试一次。 */
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const entry = await ensureVideo(id);
            if (!entry) return null;
            if (entry.revoked || videos.get(id) !== entry) continue;
            entry.refs += 1;
            entry.lastUsed = nextTick();
            let released = false;
            return {
                url: entry.url,
                release: () => {
                    if (released) return;
                    released = true;
                    releaseVideoEntry(entry);
                },
            };
        }
        return null;
    };

    const retainWeb = async (id: string): Promise<BackgroundWebLease | null> => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const entry = await ensureWeb(id);
            if (!entry) return null;
            if (webs.get(id) !== entry) continue;
            entry.refs += 1;
            entry.lastUsed = nextTick();
            let released = false;
            return {
                html: entry.html,
                release: () => {
                    if (released) return;
                    released = true;
                    releaseWebEntry(entry);
                },
            };
        }
        return null;
    };

    const clear = () => {
        const videoIds = new Set([...videos.keys(), ...videoLoads.keys()]);
        for (const id of videoIds) invalidateVideo(id);
        const webIds = new Set([...webs.keys(), ...webLoads.keys()]);
        for (const id of webIds) invalidateWeb(id);
    };

    return {
        prefetchVideo: async (id) => {
            const entry = await ensureVideo(id);
            return entry ? {size: entry.blob.size, type: entry.blob.type} : null;
        },
        prefetchWeb: async (id) => {
            const entry = await ensureWeb(id);
            return entry ? {size: entry.html.length} : null;
        },
        retainVideo,
        retainWeb,
        invalidateVideo,
        invalidateWeb,
        subscribe: (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        clear,
    };
}

/**
 * 生产环境共享单例：`BackgroundVideo`、`useSkinBackground` 与主窗口启动预热都走这里。
 */
export const backgroundMediaService = createBackgroundMediaCache({
    loadVideo: (id) => backgroundService.load(id),
    loadWeb: (id) => backgroundService.loadWeb(id),
    createObjectUrl: (blob) => URL.createObjectURL(blob),
    revokeObjectUrl: (url) => URL.revokeObjectURL(url),
});

/* 存储层写入/删除后清掉同 id 缓存，避免同一 `skin:<id>` 覆盖后还显示旧内容。 */
subscribeBackgroundStorageChanges((change) => {
    if (change.kind === 'video') backgroundMediaService.invalidateVideo(change.id);
    else backgroundMediaService.invalidateWeb(change.id);
});

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|bmp)$/i;

/** 背景素材是图片还是视频：MIME 可能为空，扩展名兜底（与设置页一致）。 */
export function isImageBackgroundAsset(
    asset: Pick<BackgroundAsset, 'name' | 'type'> | null | undefined,
): boolean {
    if (!asset) return false;
    return asset.type.startsWith('image/') || IMAGE_EXT.test(asset.name);
}

/** 当前背景会走哪条来源；纯函数，供组件与启动预热共用，保证两边判断一致。 */
export type BackgroundSource =
    | {kind: 'web'; id: string}
    | {kind: 'video'; id: string; image: boolean}
    | {kind: 'bundled'}
    | {kind: 'none'};

/**
 * 解析当前背景来源。
 *
 * - 桌面端 `kind: 'web'` 只认网页壁纸（没有网页素材时不回落到内置视频）；
 * - 手机形态没有网页壁纸（沿用 R128 的降级）：`kind: 'web'` 时按视频处理；
 * - 手机形态没有用户素材时不用内置演示视频（沿用 R122）。
 */
export function resolveBackgroundSource(
    settings: Pick<BackgroundSettings, 'kind' | 'asset' | 'web'>,
    options: {mobile: boolean},
): BackgroundSource {
    const isWeb = settings.kind === 'web' && !options.mobile;
    if (isWeb) {
        return settings.web ? {kind: 'web', id: settings.web.id} : {kind: 'none'};
    }
    if (settings.asset) {
        return {
            kind: 'video',
            id: settings.asset.id,
            image: isImageBackgroundAsset(settings.asset),
        };
    }
    return options.mobile ? {kind: 'none'} : {kind: 'bundled'};
}

/** 启动预热的目标；只包含需要从 IndexedDB 读取并缓存的素材。 */
export interface BackgroundPreloadTarget {
    kind: 'video' | 'web';
    id: string;
}

/**
 * 决定启动时是否预热以及预热什么。
 *
 * 关掉背景、或系统开启 reduced-motion 且用户没覆盖时，视频/网页预热没有意义；
 * 静态图片不受 reduced-motion 影响，仍会预热。内置默认视频不在 IndexedDB 里，
 * 由 `BackgroundVideo` 挂载时直接加载，这里不返回它（避免重复读一份大文件）。
 */
export function backgroundPreloadTarget(
    settings: Pick<
        BackgroundSettings,
        'enabled' | 'kind' | 'asset' | 'web' | 'playWhenReducedMotion'
    >,
    options: {mobile: boolean; reduceMotion: boolean},
): BackgroundPreloadTarget | null {
    if (!settings.enabled) return null;
    const source = resolveBackgroundSource(settings, options);
    const motionAllowed = !options.reduceMotion || settings.playWhenReducedMotion;
    if (source.kind === 'web') return motionAllowed ? {kind: 'web', id: source.id} : null;
    if (source.kind === 'video') {
        return source.image || motionAllowed ? {kind: 'video', id: source.id} : null;
    }
    return null;
}

/**
 * 尽早预热当前背景素材（只发请求，不等待）。
 *
 * 主窗口在 `main.tsx` 渲染前调用即可；组件随后 `retain*` 会复用同一份缓存 /
 * 同一个 in-flight Promise，因此不会读第二次。歌词 / 宠物窗口不要调用。
 */
export function prefetchBackground(
    settings: Pick<
        BackgroundSettings,
        'enabled' | 'kind' | 'asset' | 'web' | 'playWhenReducedMotion'
    >,
    options: {mobile: boolean; reduceMotion: boolean},
): void {
    const target = backgroundPreloadTarget(settings, options);
    if (!target) return;
    if (target.kind === 'web') {
        void backgroundMediaService.prefetchWeb(target.id);
    } else {
        void backgroundMediaService.prefetchVideo(target.id);
    }
}
