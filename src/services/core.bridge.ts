/**
 * 本机核心桥接：**全应用唯一允许调用 Tauri IPC 的地方**（AGENTS 约束 13）。
 *
 * 职责：
 * - 用唯一的入口命令 `core_invoke` 承载契约里的全部命令（Tauri 命令名无法表达
 *   `plugin.import` 这种点号名，因此核心侧做了统一分发，见 `core/src/commands.rs`）；
 * - 把「永不抛异常」的信封语义落到前端：调用方永远拿到 `CoreResult<T>`，
 *   IPC reject（版本不匹配、反序列化失败）统一归为 `common.internal`；
 * - 浏览器（`pnpm dev` 无 Tauri）下返回 `available: false` 的事实，
 *   由 `services/**` 退回 mock —— **前端必须始终能在浏览器里跑**。
 *
 * UI / store 不得直接 `invoke`，一律经此层或基于它的 service。
 */

import type {
    BackupExportDto,
    BackupImportDto,
    BrowseDirDto,
    CacheClearKind,
    CacheClearResultDto,
    CacheStatusDto,
    CoreError,
    CoreErrorCode,
    CoreResult,
    CreatedDirDto,
    DataDirInfoDto,
    DataDirMigrationDto,
    ImportSource,
    PathCheckDto,
    PluginImportPreview,
    PluginImportResult,
    PluginObservedHosts,
    PluginSummary,
    SystemPathsDto,
    SystemStatusDto,
    WebLoginResult,
} from '../api';
import {invokeHostEntry, isHost} from './host';
import {debugLog} from '../utils/debugLog';

/** 唯一入口命令名（Tauri 命令 / Electron sidecar 的 entry 都用它） */
const ENTRY = 'core_invoke';

/** 是否运行在桌面宿主里（Tauri / Electron；浏览器为 false，此时所有命令都不可用）。 */
export const coreAvailable = (): boolean => isHost();

function fail(code: CoreErrorCode, message: string, traceId = 'client'): CoreResult<never> {
    return {ok: false, error: {code, message}, traceId};
}

/**
 * 调用一条契约命令。
 *
 * @param command 契约名，如 `system.status`（见 `docs/contracts/local-core-api.md`）
 * @param params 命令参数对象（缺省为空对象）
 */
/** 日志里脱敏 + 截断：绝不把凭据/token/cookie 原样写进可导出的调试日志。 */
function summarize(value: unknown, depth = 0): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return value.length > 180 ? `${value.slice(0, 180)}…` : value;
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'function') return '[function]';
    if (depth >= 4) return '[deep]';
    if (Array.isArray(value)) {
        const head = value.slice(0, 6).map((item) => summarize(item, depth + 1));
        return value.length > 6 ? [...head, `…+${value.length - 6}`] : head;
    }
    if (typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
            out[key] = /token|cookie|password|secret|credential|authorization|session/i.test(key)
                ? '***'
                : summarize(item, depth + 1);
        }
        return out;
    }
    return String(value);
}

export async function invokeCore<T>(
    command: string,
    params: Record<string, unknown> = {},
): Promise<CoreResult<T>> {
    if (!coreAvailable()) {
        return fail('common.unsupported_platform', '当前不在桌面宿主中，浏览器预览使用 mock 数据');
    }

    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    debugLog('core', `→ ${command}`, {params: summarize(params)});
    try {
        const result = await invokeHostEntry<CoreResult<T>>(ENTRY, {command, params});
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt);

        // 核心保证返回信封；这里再挡一次，避免调用方拿到 undefined 才炸（版本不匹配时会发生）
        if (result && typeof result === 'object' && 'ok' in result) {
            debugLog('core', `← ${command}`, {
                ms,
                ok: result.ok,
                traceId: result.traceId,
                ...(result.ok
                    ? {data: summarize(result.data)}
                    : {error: result.error, errorCode: result.error.code}),
            });
            return result;
        }
        debugLog('core', `← ${command}（无信封）`, {ms, result: summarize(result)});
        return fail('common.internal', `命令 ${command} 未返回契约信封`);
    } catch (err) {
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt);
        debugLog('core', `✕ ${command}`, {
            ms,
            error: err instanceof Error ? err.message : String(err),
            stack: err instanceof Error ? err.stack : undefined,
        });
        return fail('common.internal', err instanceof Error ? err.message : String(err));
    }
}

/**
 * M0 已实现的 system 域。
 *
 * 其余域（catalog / library / plugin / …）在对应里程碑接入时在此追加，
 * 保持「一个域一个命名空间」与契约分组一致。
 */
export const coreSystem = {
    status: () => invokeCore<SystemStatusDto>('system.status'),
    paths: () => invokeCore<SystemPathsDto>('system.paths'),
    reveal: (path: string) => invokeCore<null>('system.reveal', {path}),
    cacheStatus: () => invokeCore<CacheStatusDto>('system.cacheStatus'),
    cacheClear: (kind: CacheClearKind = 'all') =>
        invokeCore<CacheClearResultDto>('system.cacheClear', {kind}),
    /** 改播放缓存上限；核心立即按新上限淘汰并返回最新状态 */
    cacheConfig: (limitBytes: number) => invokeCore<CacheStatusDto>('system.cacheConfig', {limitBytes}),
    /** 数据目录：现在在哪、为什么在那儿（`default` / `portable` / `pointer` / `override`） */
    dataDir: () => invokeCore<DataDirInfoDto>('system.dataDir'),
    /** 迁移数据目录：拷贝 + 写指针，**下次启动生效**；只拷贝不删除 */
    dataDirMove: (target: string) => invokeCore<DataDirMigrationDto>('system.dataDir.move', {target}),
    /**
     * 列目录（交互式目录选择器）。`path` 缺省 = 主目录。
     * 读不动时仍然返回（`readable=false` + `error`），界面据此给出「权限不足」。
     */
    browse: (path?: string) =>
        invokeCore<BrowseDirDto>('system.browse', path ? {path} : {}),
    /** 校验手输路径：规范化 / 存在 / 目录 / 读写 / 敏感位置 */
    pathCheck: (path: string) => invokeCore<PathCheckDto>('system.pathCheck', {path}),
    /** 新建一层目录（父目录必须已存在）；已存在时 created=false */
    pathCreate: (path: string) => invokeCore<CreatedDirDto>('system.pathCreate', {path}),
    backupExport: (dir: string, ui?: unknown) =>
        invokeCore<BackupExportDto>('backup.export', ui === undefined ? {dir} : {dir, ui}),
    backupImport: (path: string) => invokeCore<BackupImportDto>('backup.import', {path}),
};

/**
 * 宿主命令：**重启应用**（数据目录迁移后由设置页调用）。
 *
 * 为什么必须是宿主命令：核心不知道「进程」这回事，重启只能由 Tauri 宿主发起。
 * 浏览器预览是安全空操作（没有进程可重启）。
 */
export async function hostRestartApp(): Promise<void> {
    if (!coreAvailable()) return;
    try {
        await invokeHostEntry('app_restart');
    } catch (err) {
        console.warn('[core] 重启应用失败', err);
    }
}

/**
 * 调用一条**桌面层**命令（`generate_handler!` 里与 `core_invoke` 并列注册的那几个）。
 *
 * 用途：少数能力必须由宿主提供（例如读 webview 的 Cookie 罐），核心拿不到。
 * 约定与 `invokeCore` 完全一致：永不抛异常，统一回契约信封。
 */
async function invokeHost<T>(entry: string, args: Record<string, unknown>): Promise<CoreResult<T>> {
    if (!coreAvailable()) {
        return fail('common.unsupported_platform', '当前不在桌面宿主中，浏览器预览不支持该操作');
    }
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    debugLog('host', `→ ${entry}`, {args: summarize(args)});
    try {
        const result = await invokeHostEntry<CoreResult<T>>(entry, args);
        const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt);
        if (result && typeof result === 'object' && 'ok' in result) {
            debugLog('host', `← ${entry}`, {ms, ok: result.ok, traceId: result.traceId});
            return result;
        }
        debugLog('host', `← ${entry}（无信封）`, {ms});
        return fail('common.internal', `宿主命令 ${entry} 未返回契约信封`);
    } catch (err) {
        debugLog('host', `✕ ${entry}`, {
            error: err instanceof Error ? err.message : String(err),
            stack: err instanceof Error ? err.stack : undefined,
        });
        return fail('common.internal', err instanceof Error ? err.message : String(err));
    }
}

/**
 * 打开源站自己的登录页，登录完成后**自动读取 webview 里的会话**并写进凭据库。
 *
 * 为什么需要宿主命令：Cookie 罐属于 webview，只有宿主读得到；而「读哪些 Cookie、写进哪个键」
 * 由插件清单的 `@login` 声明（核心的 `catalog.loginWeb` 只负责校验与转手）。
 */
export const coreWebLogin = (source: string) => invokeHost<WebLoginResult>('web_login', {source});

let probed: Promise<CoreResult<SystemStatusDto>> | null = null;

/**
 * 启动时探测一次本机核心，结果**进程内缓存**。
 *
 * 用途：UI 需要尽早知道「这是桌面宿主还是浏览器预览」——决定是否显示依赖核心的能力
 * （插件导入、本地库、下载等），诊断页也直接复用这次结果，避免打开设置时再等一次往返。
 * 探测失败不抛异常（信封语义），调用方按 `ok` 分支即可。
 */
export function probeCore(): Promise<CoreResult<SystemStatusDto>> {
    probed ??= coreSystem.status();
    return probed;
}

/**
 * 插件域（M1 已接入的部分）。
 *
 * 注意：**安装必须带 consent: true**，核心用它当硬门槛；界面因此一定要先 preview
 * 把权限与凭据需求展示给用户，拿到显式勾选后再调用 install。
 */
export const corePlugin = {
    list: () => invokeCore<PluginSummary[]>('plugin.list'),
    /**
     * 只读检查：读取并解析插件，展示权限/凭据/警告，**不落盘**。
     *
     * `compat: true` 表示用户显式开启兼容模式（ADR-0006）：没有头部元数据的 MusicFree / LX
     * 插件才可能导入成功——核心会在沙箱里只读执行一次源码，从 `module.exports` 合成清单。
     */
    preview: (from: ImportSource, compat = false) =>
        invokeCore<PluginImportPreview>('plugin.preview', {from, compat}),
    /** 落盘安装；consent: true 表示用户已确认权限。`compat` 必须与预览时一致（核心从暂存副本重新解析） */
    install: (from: ImportSource, compat = false) =>
        invokeCore<PluginImportResult>('plugin.import', {from, consent: true, compat}),
    /** 建立运行时并重新探测能力（安装只落盘，真正可用发生在这里） */
    reload: (id: string) => invokeCore<PluginSummary>('plugin.reload', {id}),
    /**
     * 兼容模式收敛（ADR-0006/TOFU）：该插件**实际访问过**的域名。
     *
     * 兼容插件没有域名声明，这份观测结果就是把权限收窄成白名单的唯一依据；
     * 界面必须先把域名摆给用户看，拿到显式同意后再调 `confirmHosts`。
     */
    observedHosts: (id: string) => invokeCore<PluginObservedHosts>('plugin.compat.observed', {id}),
    /** 固化成白名单并关闭兼容模式（**收窄**，不可逆：要恢复兼容模式只能重新导入） */
    confirmHosts: (id: string, hosts: string[]) =>
        invokeCore<PluginSummary>('plugin.compat.confirm', {id, hosts, consent: true}),
    setEnabled: (id: string, enabled: boolean) =>
        invokeCore<PluginSummary>('plugin.setEnabled', {id, enabled}),
    /** 回退优先级：数值越小越优先（决定播放候选顺序） */
    setPriority: (id: string, priority: number) => invokeCore<null>('plugin.setPriority', {id, priority}),
    /** 卸载；`deleteFiles` 缺省为 true（核心侧默认连文件一起删） */
    remove: (id: string, deleteFiles = true) => invokeCore<null>('plugin.remove', {id, deleteFiles}),
};

/** 供设置页展示的错误文案（不再区分错误码，直接给开发者说明）。 */
export const describeError = (error: CoreError): string => error.message;
