/**
 * Electron 主进程 ↔ 预加载 ↔ 渲染层之间的 IPC 协议常量。
 *
 * 与 Tauri 侧逐项对应（见 `src/services/host/**`）：
 * - `invoke` ↔ `invoke('core_invoke' | 'pet_invoke' | 宿主命令)`
 * - `emit` / `event` ↔ Tauri 应用级事件（广播到全部窗口）
 * - `windowCall` ↔ Tauri 窗口对象方法
 *
 * 事件名必须遵守与 Tauri 相同的字符集：Tauri 只接受字母数字与 `- / : _`，
 * 这里沿用同一约束，避免「同一份前端代码在两边行为不同」。
 */

/** 生产形态的自定义标准协议：`gently://app/` 映射到 `dist/`。 */
export const APP_SCHEME = 'gently';
export const APP_ORIGIN = `${APP_SCHEME}://app`;

export const IPC = {
    invoke: 'gently:invoke',
    emit: 'gently:emit',
    windowCall: 'gently:window-call',
    openExternal: 'gently:open-external',
    revealPath: 'gently:reveal-path',
    /** 主 → 渲染：应用级事件广播 */
    event: 'gently:event',
    /** 主 → 渲染：当前窗口的窗口事件（resized / close-requested） */
    windowEvent: 'gently:window-event',
} as const;

export const EVENT_NAME_PATTERN = /^[A-Za-z0-9\-/:_]+$/;

export const WINDOW_LABELS = ['main', 'desktop-lyrics', 'pet', 'pet-panel'] as const;
export type WindowLabel = (typeof WINDOW_LABELS)[number];

/** 渲染层可以调的「宿主入口命令」白名单（其余一律拒绝）。 */
export const HOST_ENTRIES = [
    'core_invoke',
    'pet_invoke',
    'app_restart',
    'web_login',
    'pick_directory',
] as const;

export interface InvokeMessage {
    entry: string;
    args?: Record<string, unknown>;
}

export interface EmitMessage {
    event: string;
    payload?: unknown;
}

export interface WindowCallMessage {
    label: string;
    action: string;
    args?: Record<string, unknown>;
}

/** 渲染层可调的窗口动作白名单（与 `services/host/window.ts` 一一对应）。 */
export const WINDOW_ACTIONS = [
    'exists',
    'availableMonitors',
    'minimize',
    'toggleMaximize',
    'close',
    'isMaximized',
    'isMinimized',
    'isAlwaysOnTop',
    'setAlwaysOnTop',
    'setSize',
    'center',
    'show',
    'hide',
    'isVisible',
    'unminimize',
    'setFocus',
    'setIgnoreCursorEvents',
    'innerSize',
    'outerSize',
    'outerPosition',
    'setPosition',
] as const;

export type WindowAction = (typeof WINDOW_ACTIONS)[number];

export function isWindowLabel(value: string): value is WindowLabel {
    return (WINDOW_LABELS as readonly string[]).includes(value);
}

export function isWindowAction(value: string): value is WindowAction {
    return (WINDOW_ACTIONS as readonly string[]).includes(value);
}
