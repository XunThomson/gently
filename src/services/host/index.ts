/**
 * 宿主抽象：同一份渲染层代码运行在 Tauri 与 Electron 两个外壳里。
 *
 * 分工与 `src-tauri` / `src-electron` 的架构一一对应：
 * - **命令**：`invokeHostEntry` 承载 `core_invoke` / `pet_invoke` / 宿主命令；
 * - **事件**：`listenHostEvent` / `emitHostEvent` 承载核心事件与窗口间事件；
 * - **窗口**：见 `window.ts`（Tauri 窗口对象 ↔ Electron BrowserWindow）。
 *
 * 浏览器（`pnpm dev` 无宿主）下：命令层由 `core.bridge` 判定不可用并退回 mock；
 * 事件发送是安全空操作；窗口操作全部 no-op。
 *
 * 这里**只用动态 import** 引 Tauri API：Electron 渲染层不加载它，浏览器预览也不会
 * 因为缺少 `__TAURI_INTERNALS__` 而在导入期报错。
 */

import type {HostBridge} from './types';
import {debugLog} from '../../utils/debugLog';

export type {HostBridge} from './types';

/** Electron 预加载桥；浏览器 / Tauri 下为 null。 */
export function electronBridge(): HostBridge | null {
    if (typeof window === 'undefined') return null;
    const bridge = (window as Window & {gentlyHost?: HostBridge}).gentlyHost;
    return bridge && bridge.kind === 'electron' ? bridge : null;
}

/** 是否运行在 Tauri 宿主里（含 Android）。 */
export function isTauriHost(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** 是否运行在 Electron 宿主里。 */
export function isElectronHost(): boolean {
    return electronBridge() !== null;
}

/** 是否有**任一**桌面宿主（Tauri / Electron）。窗口能力与核心命令都只看这个。 */
export function isHost(): boolean {
    return isTauriHost() || isElectronHost();
}

/**
 * 调一条宿主入口命令，返回原始结果（未做信封校验；信封语义在 `core.bridge`）。
 *
 * 无宿主时抛错——调用方应先看 `isHost()` / `coreAvailable()`。
 */
export async function invokeHostEntry<T>(
    entry: string,
    args: Record<string, unknown> = {},
): Promise<T> {
    const bridge = electronBridge();
    if (bridge) return (await bridge.invoke(entry, args)) as T;
    if (!isTauriHost()) {
        throw new Error('当前不在桌面宿主中');
    }
    const {invoke} = await import('@tauri-apps/api/core');
    return invoke<T>(entry, args);
}

/** 事件日志只留前 600 字符，避免搜索结果 / 队列把日志撑爆。 */
function eventSummary(payload: unknown): unknown {
    if (payload === undefined) return undefined;
    try {
        const text = JSON.stringify(payload);
        return text.length > 600 ? `${text.slice(0, 600)}…` : JSON.parse(text);
    } catch {
        return String(payload).slice(0, 600);
    }
}

/** 高频进度事件：最多每 5 秒记一条，避免把渲染时间线挤出缓冲区。 */
const lastEventLog = new Map<string, number>();
function shouldLogEvent(name: string): boolean {
    if (!/lyrics:update|pet:update|playback:progress/.test(name)) return true;
    const now = Date.now();
    const last = lastEventLog.get(name) ?? 0;
    if (now - last < 5000) return false;
    lastEventLog.set(name, now);
    return true;
}

/** 订阅一条宿主事件（Tauri 的 `listen` / Electron 的广播事件）。 */
export interface HostEvent<T> {
    payload: T;
}

export async function listenHostEvent<T>(
    event: string,
    handler: (message: HostEvent<T>) => void,
): Promise<() => void> {
    const bridge = electronBridge();
    if (bridge) {
        return bridge.onEvent((name, payload) => {
            if (shouldLogEvent(name)) debugLog('event', `← ${name}`, {payload: eventSummary(payload)});
            if (name === event) handler({payload: payload as T});
        });
    }
    if (!isTauriHost()) return () => undefined;
    const {listen} = await import('@tauri-apps/api/event');
    return listen<T>(event, (message) => {
        if (shouldLogEvent(event)) debugLog('event', `← ${event}`, {payload: eventSummary(message.payload)});
        handler({payload: message.payload});
    });
}

/**
 * 发一条宿主事件。语义与 Tauri `emit` 一致：**广播到全部窗口**（含当前窗口）。
 * 无宿主时是安全空操作（与现有调用点的 `.catch(() => undefined)` 一致）。
 */
export async function emitHostEvent(event: string, payload?: unknown): Promise<void> {
    if (shouldLogEvent(event)) debugLog('event', `→ ${event}`, {payload: eventSummary(payload)});
    const bridge = electronBridge();
    if (bridge) {
        await bridge.emit(event, payload);
        return;
    }
    if (!isTauriHost()) return;
    const {emit} = await import('@tauri-apps/api/event');
    await emit(event, payload);
}

/** 用系统默认程序打开外部地址；返回是否真的打开了。 */
export async function hostOpenExternal(url: string): Promise<boolean> {
    const bridge = electronBridge();
    if (bridge) return bridge.openExternal(url);
    if (!isTauriHost()) return false;
    try {
        const {openUrl} = await import('@tauri-apps/plugin-opener');
        await openUrl(url);
        return true;
    } catch (err) {
        console.warn('[host] 打开外部地址失败', err);
        return false;
    }
}

/** 在系统文件管理器中定位文件。 */
export async function hostRevealPath(path: string): Promise<void> {
    const bridge = electronBridge();
    if (bridge) {
        await bridge.revealPath(path);
        return;
    }
    if (!isTauriHost()) return;
    try {
        const {revealItemInDir} = await import('@tauri-apps/plugin-opener');
        await revealItemInDir(path);
    } catch (err) {
        console.warn('[host] 定位文件失败', err);
    }
}
