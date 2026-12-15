import {useEffect, useLayoutEffect, useRef, useState, type CSSProperties} from 'react';
import {useTranslation} from 'react-i18next';
import {useSelect} from '../../../store';
import {useTheme} from '../../../theme';
import {wrapWebWallpaper} from '../../../utils/backgroundWeb';
import {isMobilePlatform} from '../../../utils/platform';
import {useShellMode} from '../../../hooks/useShellMode';
import {debugLog} from '../../../utils/debugLog';
import {
    backgroundMediaService,
    isImageBackgroundAsset,
    resolveBackgroundSource,
    type BackgroundVideoLease,
    type BackgroundWebLease,
} from '../../../services/backgroundMedia.service';
import styles from './BackgroundVideo.module.css';

/**
 * 动态背景素材（可选）。
 *
 * `bgc.mp4` 体积较大（>100MB），**不入库**，需要本地测试时把它放回
 * `src/assets/bgc.mp4`（见 `src/assets/README.md`）。
 * 用 `import.meta.glob` 而非静态 import：文件缺失时构建不会失败，
 * 动态背景自动关闭，其余功能不受影响。
 */
/* 内置演示视频（`src/assets/bgc.mp4`）是个**虚拟模块**：`vite.config.ts` 的
   `bundledBackgroundPlugin` 在 android 构建里直接回 `null`，资源因此根本不会进产物
   ——APK 里不该出现一段 100 MB+ 的测试素材（R123）。桌面端照旧。 */
import bundledBgUrl from 'virtual:gently-bundled-bg';

const bgVideoUrl: string | null = bundledBgUrl;

/**
 * 动态背景：铺满整个应用视图。
 *
 * 来源优先级：
 * 1. 用户在设置里导入的本地视频（Blob 存 IndexedDB）；
 * 2. 单文件静态网页壁纸（HTML 存 IndexedDB，空 sandbox + CSP 渲染；脚本/外链不执行）；
 * 3. 随包/本地测试用的 `bgc.mp4`；
 * 4. 都没有 → 不渲染，外壳保持不透明。
 *
 * 透明度 / 模糊默认取主题 token；用户预设里的数值覆盖到本层的 CSS 变量上。
 * `prefers-reduced-motion` 默认关闭，但用户可在设置里显式覆盖。
 *
 * 可见性门控：媒体元素先在隐藏状态下挂载并解码，**首帧就绪**（视频 loadeddata/canplay、
 * 图片/iframe load）后才加上淡入动画并让内容表面变半透明；加载失败则不挂载背景层、
 * 内容表面保持不透明，不会出现「背景没出来但表面已经透出白底」。
 */
export function BackgroundVideo() {
    const {t} = useTranslation();
    const {config} = useTheme();
    const background = useSelect((state) => state.ui.background);
    const {enabled} = config.components.background;
    /* 手机形态（R122）：内容表面默认**不做毛玻璃**、且不透明度有下限——
       毛玻璃盖在会动的视频上既贵（每帧重绘整屏）又会让滚动中的文字压色块（用户反馈 #9「字体重叠」）。
       这是**默认值**，用户在设置里显式调过的仍然生效。 */
    const mobile = isMobilePlatform();
    const shellMode = useShellMode();
    /* 小尺寸外壳（手机 / 迷你播放器）的**视觉中心是封面与当前曲目**，不是壁纸。
       但两者的取舍不同（R139 用户反馈「手机导入背景还是白屏」）：
       - **迷你播放器**：表面不透明度给下限，否则一张人像照片会把封面和按钮淹没；
       - **手机**：不能用 0.92 的硬下限——那等于把背景盖成白板（默认 0.66 才看得到），
         文字可读性交给用户可调的「内容透明度」与背景自身的 scrim/opacity。
       两边的毛玻璃都默认关掉（滚动时省 GPU，也避免字压色块）。 */
    const mini = shellMode === 'mini';
    const MOBILE_CONTENT_OPACITY = 0.92;

    const videoRef = useRef<HTMLVideoElement>(null);
    const videoLeaseRef = useRef<BackgroundVideoLease | null>(null);
    const webLeaseRef = useRef<BackgroundWebLease | null>(null);
    /* 异步媒体事件可能来自已经被替换的旧元素；用最新的 sourceKey 丢掉过期事件。 */
    const sourceKeyRef = useRef('');
    const [media, setMedia] = useState<{key: string; url: string} | null>(null);
    const [web, setWeb] = useState<{key: string; html: string} | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    /* 首帧就绪只对**当前来源**成立：保存就绪时的 sourceKey，换来源后自然失配。 */
    const [readyKey, setReadyKey] = useState<string | null>(null);
    /* 同一 id 被覆盖写入（皮肤包换背景）时递增，强制重新取缓存内容。 */
    const [reloadSeq, setReloadSeq] = useState(0);

    const asset = background.asset;
    const webAsset = background.web;
    const assetId = asset?.id ?? '';
    const webId = webAsset?.id ?? '';
    const isWeb = background.kind === 'web' && !mobile;
    /* 背景素材既可以是视频，也可以是图片（R139）：两者都存 IndexedDB `videos` store，
       靠 MIME / 扩展名区分渲染成 `<video>` 还是 `<img>`。 */
    const isImage = !isWeb && isImageBackgroundAsset(asset);
    const source = resolveBackgroundSource(background, {mobile});
    const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    /* 系统偏好只作默认：用户可以在设置里显式允许「减少动态效果时仍播放」。
       静态图片不受 reduced-motion 影响（它本来就不动）。 */
    const motionAllowed = !reduceMotion || background.playWhenReducedMotion;
    /* 当前配置下是否允许加载/显示背景（图片不受 reduced-motion 限制）。 */
    const mediaAllowed = enabled && background.enabled && (isImage || motionAllowed);

    const mediaKey =
        !isWeb && asset
            ? `${asset.id}:${asset.importedAt}:${asset.size}:${asset.type}:${reloadSeq}`
            : '';
    const webKey =
        isWeb && webAsset ? `${webAsset.id}:${webAsset.size}:${webAsset.name}:${reloadSeq}` : '';

    /* 只监听当前正在使用的 id：存储层覆盖写入同 id 素材后重新取一份。
       其它 id（例如保留着的另一类素材）变化不应打断当前画面。 */
    const watchedVideoId = !isWeb ? assetId : '';
    const watchedWebId = isWeb ? webId : '';
    useEffect(() => {
        return backgroundMediaService.subscribe((change) => {
            if (change.kind === 'video' && watchedVideoId && change.id === watchedVideoId) {
                setReloadSeq((seq) => seq + 1);
            } else if (change.kind === 'web' && watchedWebId && change.id === watchedWebId) {
                setReloadSeq((seq) => seq + 1);
            }
        });
    }, [watchedVideoId, watchedWebId]);

    /*
     * 用户素材：通过共享缓存读取 Blob / HTML，组件只借一个 lease，在本 effect 清理时归还。
     * 缓存负责 in-flight 去重与 ObjectURL revoke；StrictMode 的二次挂载不会产生第二次完整读取。
     * 内置默认视频不走 IndexedDB，这里不处理；手机形态没有导入素材时也没有来源。
     */
    useEffect(() => {
        setLoadFailed(false);
        setMedia(null);
        setWeb(null);
        setReadyKey(null);
        if (!mediaAllowed) return;

        if (isWeb) {
            if (!webAsset) return;
            let cancelled = false;
            let lease: BackgroundWebLease | null = null;
            void backgroundMediaService.retainWeb(webAsset.id).then((next) => {
                if (cancelled) {
                    next?.release();
                    return;
                }
                if (!next) {
                    setLoadFailed(true);
                    return;
                }
                lease = next;
                webLeaseRef.current = next;
                setWeb({key: webKey, html: next.html});
            });
            return () => {
                cancelled = true;
                if (webLeaseRef.current === lease) webLeaseRef.current = null;
                lease?.release();
            };
        }

        if (!asset) return;
        let cancelled = false;
        let lease: BackgroundVideoLease | null = null;
        void backgroundMediaService.retainVideo(asset.id).then((next) => {
            if (cancelled) {
                next?.release();
                return;
            }
            if (!next) {
                setLoadFailed(true);
                return;
            }
            lease = next;
            videoLeaseRef.current = next;
            setMedia({key: mediaKey, url: next.url});
        });
        return () => {
            cancelled = true;
            if (videoLeaseRef.current === lease) videoLeaseRef.current = null;
            lease?.release();
        };
    }, [asset, webAsset, isWeb, mediaAllowed, mediaKey, webKey]);

    const mediaUrl = !isWeb && asset && source.kind === 'video' && media?.key === mediaKey
        ? media.url
        : null;
    const imageSrc = isImage ? mediaUrl : null;
    const bundledSrc = source.kind === 'bundled' ? bgVideoUrl : null;
    const videoSrc = isWeb || isImage ? null : (bundledSrc ?? mediaUrl);
    const webHtml = source.kind === 'web' && web?.key === webKey ? web.html : null;
    const sourceAvailable = isWeb ? !!webHtml : isImage ? !!imageSrc : !!videoSrc;
    /* 来源身份：包含素材内容标识（reloadSeq 覆盖同 id 换内容）与 ObjectURL。 */
    const sourceKey = !mediaAllowed || !sourceAvailable
        ? ''
        : isWeb
          ? `web:${webKey}`
          : isImage
            ? `image:${mediaKey}:${imageSrc}`
            : `video:${source.kind === 'bundled' ? 'bundled' : mediaKey}:${videoSrc}`;
    const frameReady = sourceKey !== '' && readyKey === sourceKey;
    const active = mediaAllowed && sourceAvailable && frameReady && !loadFailed;
    useLayoutEffect(() => {
        sourceKeyRef.current = sourceKey;
    }, [sourceKey]);

    /* 首帧就绪：视频 loadeddata/canplay，图片 / iframe load。 */
    const markReady = (key: string) => {
        if (key && key === sourceKeyRef.current) setReadyKey(key);
    };
    /* 首帧失败：归还租约、停止激活；外壳保持不透明（退回「没有背景」）。 */
    const markFailed = (key: string) => {
        if (!key || key !== sourceKeyRef.current) return;
        const videoLease = videoLeaseRef.current;
        videoLeaseRef.current = null;
        videoLease?.release();
        const webLease = webLeaseRef.current;
        webLeaseRef.current = null;
        webLease?.release();
        setReadyKey(null);
        setLoadFailed(true);
    };

    /* 构图：`自由` 才启用锚点 / 缩放 / 翻转；其余对齐方式用标准 object-fit，
       避免「选了铺满却还被旧参数拉偏」。 */
    const free = background.options.fit === 'free';
    const transforms: string[] = [];
    if (free && background.options.scale !== 1) {
        transforms.push(`scale(${background.options.scale})`);
    }
    if (free && background.options.flip) {
        transforms.push('scaleX(-1)');
    }
    const mediaStyle: CSSProperties = {
        objectFit:
            background.options.fit === 'free' ? 'cover' : background.options.fit,
        objectPosition: free
            ? `${background.options.positionX}% ${background.options.positionY}%`
            : '50% 50%',
        transform: transforms.length > 0 ? transforms.join(' ') : undefined,
        transformOrigin: 'center center',
    };

    /* 用户预设只覆盖自己改过的值；null 继续跟随主题 token */
    const layerStyle: CSSProperties & Record<string, string> = {};
    if (background.options.opacity !== null) {
        layerStyle['--bg-video-opacity'] = String(background.options.opacity);
    } else if (mobile) {
        /* 手机默认把壁纸本体放到 0.75：内容面板已经压了一层，背景本体再暗就真的看不见 */
        layerStyle['--bg-video-opacity'] = '0.75';
    }
    /* 手机关掉壁纸自身的模糊：用户反馈「背景仍然是模糊」——移动端优先看清内容，
       模糊在桌面端仍可按预设调。 */
    if (mobile) {
        layerStyle['--bg-video-blur'] = '0px';
    } else if (background.options.blurPx !== null) {
        layerStyle['--bg-video-blur'] = `${background.options.blurPx}px`;
    }

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        video.playbackRate = background.options.playbackRate;
    }, [videoSrc, background.options.playbackRate]);

    /*
     * 只在**真正隐藏**（最小化 / 切到其他虚拟桌面）时暂停视频；普通失焦不暂停。
     *
     * 为什么改掉「blur 就 pause」：Alt+Tab 到 IDE 再回来，每次 focus 都要重新
     * `play()`，解码器会短暂吐不出画面——日志里每次 focus 都出现 `视频开始播放`，
     * 看起来就像「背景重新加载」。窗口仍可见时保持解码，回窗没有这一帧。
     * 网页壁纸没有可靠的外部暂停信号（静态 iframe 无 JS 控制），保持挂载。
     */
    useEffect(() => {
        const video = videoRef.current;
        if (!video || !active || isWeb) return;
        const sync = () => {
            if (document.hidden) video.pause();
            else void video.play().catch(() => undefined);
        };
        sync();
        document.addEventListener('visibilitychange', sync);
        return () => {
            document.removeEventListener('visibilitychange', sync);
        };
    }, [active, videoSrc, isWeb]);

    /* 内容表面透明度/虚化：只改表面 token，文字/图标不受影响 */
    useEffect(() => {
        const root = document.documentElement;
        const rawOpacity =
            background.options.contentOpacity ?? config.components.background.contentOpacity;
        /* 手机默认用 0.35（而不是主题的 0.66）：只有用户显式调过才用他的值。
           之前 0.92 的下限把背景盖成白板，用户反馈「导入背景仍然白屏」就是它。 */
        const mobileDefaultOpacity = 0.35;
        const mobileCap = 0.5;
        const opacity = mini
            ? Math.max(rawOpacity, MOBILE_CONTENT_OPACITY)
            : mobile
              ? Math.min(
                    background.options.contentOpacity === null
                        ? mobileDefaultOpacity
                        : rawOpacity,
                    mobileCap,
                )
              : rawOpacity;
        /* 手机强制关掉内容毛玻璃：背景被 backdrop-filter 模糊也是「看不清背景」的原因之一 */
        const blur =
            mobile || mini
                ? 0
                : background.options.contentBlurPx ??
                  config.components.background.surfaceBlurPx;
        const rawDrawerOpacity =
            background.options.drawerOpacity ?? config.components.background.drawerOpacity;
        const drawerOpacity = mini
            ? Math.max(rawDrawerOpacity, MOBILE_CONTENT_OPACITY)
            : rawDrawerOpacity;
        const drawerBlur =
            mobile || mini
                ? 0
                : background.options.drawerBlurPx ??
                  config.components.background.drawerBlurPx;
        const mix = (base: string, value: number) => {
            const percent = Math.round(value * 100);
            return percent >= 100
                ? `var(${base})`
                : `color-mix(in srgb, var(${base}) ${percent}%, transparent)`;
        };
        if (active) {
            root.style.setProperty('--surface-chrome', mix('--bg-surface', opacity));
            root.style.setProperty('--surface-content', mix('--bg-surface', opacity));
            root.style.setProperty('--surface-content-alt', mix('--bg-surface-alt', opacity));
            root.style.setProperty('--surface-elevated', mix('--bg-elevated', opacity));
            root.style.setProperty('--surface-drawer', mix('--bg-elevated', drawerOpacity));
            root.style.setProperty(
                '--surface-blur',
                blur > 0 ? `blur(${Math.round(blur)}px) saturate(140%)` : 'none',
            );
            root.style.setProperty(
                '--surface-drawer-blur',
                drawerBlur > 0 ? `blur(${Math.round(drawerBlur)}px) saturate(140%)` : 'none',
            );
        } else {
            root.style.removeProperty('--surface-chrome');
            root.style.removeProperty('--surface-content');
            root.style.removeProperty('--surface-content-alt');
            root.style.removeProperty('--surface-elevated');
            root.style.removeProperty('--surface-drawer');
            root.style.removeProperty('--surface-blur');
            root.style.removeProperty('--surface-drawer-blur');
        }
        return () => {
            root.style.removeProperty('--surface-chrome');
            root.style.removeProperty('--surface-content');
            root.style.removeProperty('--surface-content-alt');
            root.style.removeProperty('--surface-elevated');
            root.style.removeProperty('--surface-drawer');
            root.style.removeProperty('--surface-blur');
            root.style.removeProperty('--surface-drawer-blur');
        };
    }, [
        active,
        mobile,
        mini,
        background.options.contentOpacity,
        background.options.contentBlurPx,
        background.options.drawerOpacity,
        background.options.drawerBlurPx,
        config.components.background.contentOpacity,
        config.components.background.surfaceBlurPx,
        config.components.background.drawerOpacity,
        config.components.background.drawerBlurPx,
    ]);

    useEffect(() => {
        if (enabled && !bgVideoUrl && import.meta.env.DEV && !background.asset && !isWeb) {
            console.info(
                '[background] 未找到 src/assets/bgc.mp4，动态背景已关闭；' +
                    '需要本地测试请把测试视频放回该路径（见 src/assets/README.md）。',
            );
        }
    }, [enabled, background.asset, isWeb]);

    useEffect(() => {
        const root = document.documentElement;
        if (active) root.dataset.videoBg = 'on';
        else delete root.dataset.videoBg;
        debugLog('background', active ? '背景已激活' : '背景未激活', {
            kind: background.kind,
            hasAsset: !!background.asset,
            videoSrc: !!videoSrc,
            web: !!webHtml,
            loadFailed,
            frameReady,
            mini,
        });

        return () => {
            delete root.dataset.videoBg;
        };
    }, [active]);

    /* 没有可用来源 / 不允许显示 / 加载失败：不挂载任何背景层（外壳保持不透明）。
       来源已就绪但首帧未到时仍挂载隐藏层，让媒体元素能继续解码，就绪后由 .visible 淡入。 */
    if (!mediaAllowed || !sourceAvailable || loadFailed) return null;

    return (
        <div
            className={active ? `${styles.layer} ${styles.visible}` : styles.layer}
            style={layerStyle}
            aria-hidden="true"
        >
            {isWeb && webHtml ? (
                <iframe
                    className={styles.frame}
                    title={t('page.background.webFrameTitle')}
                    sandbox=""
                    tabIndex={-1}
                    referrerPolicy="no-referrer"
                    srcDoc={wrapWebWallpaper(webHtml)}
                    onLoad={() => markReady(sourceKey)}
                    onError={() => markFailed(sourceKey)}
                />
            ) : isImage && imageSrc ? (
                <img
                    key={imageSrc}
                    className={styles.video}
                    src={imageSrc}
                    alt=""
                    style={mediaStyle}
                    onLoad={() => markReady(sourceKey)}
                    onError={() => markFailed(sourceKey)}
                />
            ) : (
                videoSrc && (
                    <video
                        key={videoSrc}
                        ref={videoRef}
                        className={styles.video}
                        src={videoSrc}
                        style={mediaStyle}
                        autoPlay
                        muted
                        loop
                        playsInline
                        preload="auto"
                        onLoadedData={() => {
                            debugLog('background', '视频首帧就绪');
                            markReady(sourceKey);
                        }}
                        onCanPlay={() => markReady(sourceKey)}
                        onPlaying={() => debugLog('background', '视频开始播放')}
                        onError={() => {
                            debugLog('background', '视频加载失败', {src: videoSrc});
                            markFailed(sourceKey);
                        }}
                    />
                )
            )}
            <div className={styles.scrim}/>
        </div>
    );
}

export default BackgroundVideo;
