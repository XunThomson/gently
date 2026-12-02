/**
 * Electron 预加载：把主进程能力收敛成 `window.gentlyHost`（形状见 `src/services/host/types.ts`）。
 *
 * 安全边界：`contextIsolation: true` + `sandbox: true`，页面拿到的只有下面这组白名单方法，
 * 没有 `require`、没有任意 IPC 通道、也没有 Node API。
 */

import {contextBridge, ipcRenderer, type IpcRendererEvent} from 'electron';
import {IPC} from './protocol';

function currentLabel(): string {
    const prefix = '--gently-window=';
    const arg = process.argv.find((value) => value.startsWith(prefix));
    return arg ? arg.slice(prefix.length) : 'main';
}

const label = currentLabel();

/* CSS 拖动区要按宿主分支：Tauri 的 `data-tauri-drag-region` 在 Electron 里不生效，
   由 `-webkit-app-region` 替代（见 assets/css/global.css）。 */
function markHost(): void {
    if (document?.documentElement) {
        document.documentElement.dataset.host = 'electron';
        return;
    }
    window.addEventListener(
        'DOMContentLoaded',
        () => {
            document.documentElement.dataset.host = 'electron';
        },
        {once: true},
    );
}

const bridge = {
    kind: 'electron' as const,
    windowLabel: label,
    invoke: (entry: string, args: Record<string, unknown> = {}) =>
        ipcRenderer.invoke(IPC.invoke, {entry, args}),
    emit: async (event: string, payload?: unknown) => {
        await ipcRenderer.invoke(IPC.emit, {event, payload});
    },
    onEvent: (listener: (event: string, payload: unknown) => void) => {
        const handler = (_event: IpcRendererEvent, message: {event: string; payload: unknown}) => {
            listener(message.event, message.payload);
        };
        ipcRenderer.on(IPC.event, handler);
        return () => {
            ipcRenderer.removeListener(IPC.event, handler);
        };
    },
    windowCall: (target: string, action: string, args: Record<string, unknown> = {}) =>
        ipcRenderer.invoke(IPC.windowCall, {label: target, action, args}),
    onWindowEvent: (listener: (event: string) => void) => {
        const handler = (_event: IpcRendererEvent, name: string) => listener(name);
        ipcRenderer.on(IPC.windowEvent, handler);
        return () => {
            ipcRenderer.removeListener(IPC.windowEvent, handler);
        };
    },
    openExternal: (url: string) => ipcRenderer.invoke(IPC.openExternal, {url}),
    revealPath: (target: string) => ipcRenderer.invoke(IPC.revealPath, {path: target}),
};

markHost();
contextBridge.exposeInMainWorld('gentlyHost', bridge);
