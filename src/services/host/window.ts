/**
 * 窗口能力抽象：把 Tauri 的窗口对象与 Electron 的 BrowserWindow 收敛成同一组方法。
 *
 * 坐标约定：Tauri 用**物理像素**，Electron 全程用 **DIP/CSS 像素**。
 * Electron 适配层因此把 `scaleFactor()` 固定回报 1，并让窗口位置/尺寸/监视器全部
 * 走 DIP——调用方的「CSS 像素 × scaleFactor」数学在两边都成立，不需要分支。
 */

import {electronBridge, isTauriHost} from './index';
import {debugLog} from '../../utils/debugLog';

export interface HostSize {
    width: number;
    height: number;
}

export interface HostPoint {
    x: number;
    y: number;
}

export interface HostMonitor {
    name?: string | null;
    position: HostPoint;
    size: HostSize;
    scaleFactor: number;
}

/** 与 Tauri 的同名类保持形状一致；Electron 侧直接按 `{width,height}` 传输。 */
export class LogicalSize {
    constructor(
        public width: number,
        public height: number,
    ) {}
}

export class PhysicalPosition {
    constructor(
        public x: number,
        public y: number,
    ) {}
}

export interface HostWindow {
    readonly label: string;
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
    isMinimized(): Promise<boolean>;
    unminimize(): Promise<void>;
    setFocus(): Promise<void>;
    isAlwaysOnTop(): Promise<boolean>;
    onResized(listener: () => void): Promise<() => void>;
    onMoved(listener: () => void): Promise<() => void>;
    setAlwaysOnTop(value: boolean): Promise<void>;
    setSize(size: HostSize): Promise<void>;
    center(): Promise<void>;
    show(): Promise<void>;
    hide(): Promise<void>;
    isVisible(): Promise<boolean>;
    setIgnoreCursorEvents(ignore: boolean): Promise<void>;
    scaleFactor(): Promise<number>;
    innerSize(): Promise<HostSize>;
    outerSize(): Promise<HostSize>;
    outerPosition(): Promise<HostPoint>;
    setPosition(position: HostPoint): Promise<void>;
    onCloseRequested(listener: () => void): Promise<() => void>;
}

/** Tauri 窗口对象（只声明本层用到的部分，避免引入它的完整类型）。 */
type RawTauriWindow = any;

function tauriWindow(raw: RawTauriWindow): HostWindow {
    return {
        label: String(raw.label ?? ''),
        minimize: () => raw.minimize(),
        toggleMaximize: () => raw.toggleMaximize(),
        close: () => raw.close(),
        isMaximized: () => raw.isMaximized(),
        isMinimized: () => raw.isMinimized(),
        unminimize: () => raw.unminimize(),
        setFocus: () => raw.setFocus(),
        isAlwaysOnTop: () => raw.isAlwaysOnTop(),
        onResized: async (listener) => raw.onResized(() => listener()),
        onMoved: async (listener) => raw.onMoved(() => listener()),
        setAlwaysOnTop: (value) => raw.setAlwaysOnTop(value),
        setSize: async (size) => {
            const {LogicalSize: TauriLogicalSize} = await import('@tauri-apps/api/window');
            await raw.setSize(new TauriLogicalSize(size.width, size.height));
        },
        center: () => raw.center(),
        show: () => raw.show(),
        hide: () => raw.hide(),
        isVisible: () => raw.isVisible(),
        setIgnoreCursorEvents: (ignore) => raw.setIgnoreCursorEvents(ignore),
        scaleFactor: () => raw.scaleFactor(),
        innerSize: () => raw.innerSize(),
        outerSize: () => raw.outerSize(),
        outerPosition: () => raw.outerPosition(),
        setPosition: async (position) => {
            const {PhysicalPosition: TauriPosition} = await import('@tauri-apps/api/window');
            await raw.setPosition(new TauriPosition(Math.round(position.x), Math.round(position.y)));
        },
        onCloseRequested: async (listener) => raw.onCloseRequested(() => listener()),
    };
}

function electronWindow(label: string): HostWindow {
    const bridge = electronBridge();
    if (!bridge) throw new Error('当前不在 Electron 宿主中');
    const current = label === bridge.windowLabel;
    const call = (action: string, args: Record<string, unknown> = {}) =>
        bridge.windowCall(label, action, args);

    return {
        label,
        minimize: async () => {
            await call('minimize');
        },
        toggleMaximize: async () => {
            await call('toggleMaximize');
        },
        close: async () => {
            await call('close');
        },
        isMaximized: async () => Boolean(await call('isMaximized')),
        isMinimized: async () => Boolean(await call('isMinimized')),
        unminimize: async () => {
            await call('unminimize');
        },
        setFocus: async () => {
            await call('setFocus');
        },
        isAlwaysOnTop: async () => Boolean(await call('isAlwaysOnTop')),
        /* 订阅类能力只对**当前窗口**成立：预加载脚本只转发自己窗口的事件 */
        onResized: async (listener) => {
            if (!current) return () => undefined;
            return bridge.onWindowEvent((event) => {
                if (event === 'resized') listener();
            });
        },
        onMoved: async (listener) => {
            if (!current) return () => undefined;
            return bridge.onWindowEvent((event) => {
                if (event === 'moved') listener();
            });
        },
        setAlwaysOnTop: async (value) => {
            await call('setAlwaysOnTop', {value});
        },
        setSize: async (size) => {
            await call('setSize', {width: size.width, height: size.height});
        },
        center: async () => {
            await call('center');
        },
        show: async () => {
            await call('show');
        },
        hide: async () => {
            await call('hide');
        },
        isVisible: async () => Boolean(await call('isVisible')),
        setIgnoreCursorEvents: async (ignore) => {
            await call('setIgnoreCursorEvents', {ignore});
        },
        /* Electron 的坐标本来就是 DIP；回报 1 让调用方的缩放换算成为恒等 */
        scaleFactor: async () => 1,
        innerSize: async () => (await call('innerSize')) as HostSize,
        outerSize: async () => (await call('outerSize')) as HostSize,
        outerPosition: async () => (await call('outerPosition')) as HostPoint,
        setPosition: async (position) => {
            await call('setPosition', {x: Math.round(position.x), y: Math.round(position.y)});
        },
        onCloseRequested: async (listener) => {
            if (!current) return () => undefined;
            return bridge.onWindowEvent((event) => {
                if (event === 'close-requested') listener();
            });
        },
    };
}

/** 当前窗口（与 Tauri `getCurrentWindow()` 同义）。 */
/**
 * 给窗口对象套一层日志代理：所有窗口动作（最小化 / 显示 / 尺寸 / 焦点 / 置顶…）
 * 都记一条，失败连错误一起记。排查「Alt+Tab 后窗口被 restore / 被 setFocus」
 * 时，这一层能直接指出是谁在调用。
 */
function instrumentWindow(window: HostWindow): HostWindow {
    return new Proxy(window, {
        get(target, property, receiver) {
            const value = Reflect.get(target, property, receiver);
            if (typeof value !== 'function' || property === 'label') return value;
            return (...args: unknown[]) => {
                const name = String(property);
                debugLog('window', `${target.label}.${name}`, {args: args.length ? args : undefined});
                try {
                    const result = value.apply(target, args);
                    if (result && typeof result.then === 'function') {
                        return result.then(
                            (out: unknown) => {
                                debugLog('window', `${target.label}.${name} ✓`, {result: out});
                                return out;
                            },
                            (err: unknown) => {
                                debugLog('window', `${target.label}.${name} ✕`, {
                                    error: err instanceof Error ? err.message : String(err),
                                });
                                throw err;
                            },
                        );
                    }
                    return result;
                } catch (err) {
                    debugLog('window', `${target.label}.${name} ✕`, {
                        error: err instanceof Error ? err.message : String(err),
                    });
                    throw err;
                }
            };
        },
    });
}

export async function getCurrentWindow(): Promise<HostWindow> {
    if (electronBridge()) {
        return electronWindow(electronBridge()!.windowLabel);
    }
    if (!isTauriHost()) throw new Error('当前不在桌面宿主中');
    const {getCurrentWindow: tauriCurrent} = await import('@tauri-apps/api/window');
    return instrumentWindow(tauriWindow(tauriCurrent()));
}

/** 按 label 取窗口；不存在时返回 `null`（与 Tauri `WebviewWindow.getByLabel` 同义）。 */
export async function getWindowByLabel(label: string): Promise<HostWindow | null> {
    const bridge = electronBridge();
    if (bridge) {
        if (label === bridge.windowLabel) return instrumentWindow(electronWindow(label));
        try {
            const exists = Boolean(await bridge.windowCall(label, 'exists'));
            return exists ? instrumentWindow(electronWindow(label)) : null;
        } catch {
            return null;
        }
    }
    if (!isTauriHost()) return null;
    try {
        const {WebviewWindow} = await import('@tauri-apps/api/webviewWindow');
        const raw = await WebviewWindow.getByLabel(label);
        return raw ? instrumentWindow(tauriWindow(raw)) : null;
    } catch {
        return null;
    }
}

/** 全部显示器（Electron 主进程用 DIP 回报，`scaleFactor` 固定 1）。 */
export async function availableMonitors(): Promise<HostMonitor[]> {
    const bridge = electronBridge();
    if (bridge) {
        return (await bridge.windowCall(bridge.windowLabel, 'availableMonitors')) as HostMonitor[];
    }
    if (!isTauriHost()) return [];
    const {availableMonitors: tauriMonitors} = await import('@tauri-apps/api/window');
    return tauriMonitors();
}
