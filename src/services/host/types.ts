/**
 * Electron 预加载脚本暴露的宿主桥（`window.gentlyHost`）。
 *
 * 形状刻意与 Tauri 的 IPC 语义对齐：
 * - `invoke(entry, args)` 对应 `invoke('core_invoke' | 'pet_invoke' | 宿主命令, args)`；
 * - `emit` / `onEvent` 对应 Tauri 的应用级事件（广播到全部窗口）；
 * - `windowCall` 对应 Tauri 的窗口对象能力（最小化、置顶、穿透……）。
 *
 * 渲染层不直接使用这个接口：统一经 `services/host/**`，与 Tauri 实现二选一。
 */
export interface HostBridge {
    kind: 'electron';
    /** 当前窗口的 label（`main` / `desktop-lyrics` / `pet`） */
    windowLabel: string;
    invoke(entry: string, args: Record<string, unknown>): Promise<unknown>;
    emit(event: string, payload?: unknown): Promise<void>;
    /** 订阅宿主广播事件；返回退订函数 */
    onEvent(listener: (event: string, payload: unknown) => void): () => void;
    /** 调一个窗口动作；`label` 为目标窗口（传当前窗口 label 也可） */
    windowCall(label: string, action: string, args?: Record<string, unknown>): Promise<unknown>;
    /** 订阅**当前窗口**的窗口事件（`resized` / `close-requested`） */
    onWindowEvent(listener: (event: string) => void): () => void;
    openExternal(url: string): Promise<boolean>;
    revealPath(path: string): Promise<void>;
}

declare global {
    interface Window {
        gentlyHost?: HostBridge;
    }
}
