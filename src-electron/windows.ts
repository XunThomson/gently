/**
 * Electron 窗口注册表：与 `src-tauri/tauri.conf.json` 的四个窗口一一对应。
 *
 * 坐标约定：Electron 全程用 **DIP/CSS 像素**；`services/host/window.ts` 的 Electron
 * 适配层把 `scaleFactor()` 固定回报 1，因此前端「CSS 像素 × scaleFactor」的数学
 * 在 Electron 下是恒等变换，不需要第二套分支。
 */

import {app, BrowserWindow, screen, shell, type WebContents} from 'electron';
import {
    APP_ORIGIN,
    IPC,
    WINDOW_LABELS,
    type WindowAction,
    type WindowLabel,
} from './protocol';

interface WindowSpec {
    title: string;
    width: number;
    height: number;
    minWidth?: number;
    minHeight?: number;
    resizable: boolean;
    alwaysOnTop: boolean;
    transparent: boolean;
    center: boolean;
}

const SPECS: Record<WindowLabel, WindowSpec> = {
    main: {
        title: 'gently',
        width: 1280,
        height: 800,
        minWidth: 360,
        minHeight: 260,
        resizable: true,
        alwaysOnTop: false,
        transparent: false,
        center: false,
    },
    'desktop-lyrics': {
        title: 'gently 桌面歌词',
        width: 760,
        height: 160,
        minWidth: 420,
        minHeight: 120,
        resizable: true,
        alwaysOnTop: true,
        transparent: true,
        center: true,
    },
    pet: {
        title: 'gently 宠物',
        width: 200,
        height: 160,
        resizable: false,
        alwaysOnTop: true,
        transparent: true,
        center: false,
    },
    'pet-panel': {
        title: 'gently 宠物面板',
        width: 360,
        height: 520,
        minWidth: 320,
        minHeight: 360,
        resizable: true,
        alwaysOnTop: true,
        transparent: true,
        center: true,
    },
};

export interface WindowManagerOptions {
    preload: string;
    /** `null` = 生产形态，加载 `gently://app/`（自定义协议） */
    devServerUrl: string | null;
    onMainClosed: () => void;
}

export class WindowManager {
    private readonly windows = new Map<WindowLabel, BrowserWindow>();

    constructor(private readonly options: WindowManagerOptions) {}

    createAll(): void {
        /* 开发内容生产隔离（R149）：宠物窗口只在开发构建或显式名单里创建；
           打包后的 Electron 不再创建两个空的隐藏窗口。 */
        const devFeatures = (process.env.GENTLY_DEV_FEATURES ?? '')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean);
        const petAllowed = !app.isPackaged || devFeatures.includes('pet');
        for (const label of WINDOW_LABELS) {
            if ((label === 'pet' || label === 'pet-panel') && !petAllowed) continue;
            this.create(label);
        }
    }

    get(label: WindowLabel): BrowserWindow | null {
        const win = this.windows.get(label);
        return win && !win.isDestroyed() ? win : null;
    }

    /** 由 IPC 消息的发送方反查窗口 label；未知来源一律拒绝。 */
    labelOf(contents: WebContents): WindowLabel | null {
        for (const [label, win] of this.windows) {
            if (!win.isDestroyed() && win.webContents.id === contents.id) return label;
        }
        return null;
    }

    broadcast(event: string, payload?: unknown): void {
        for (const win of this.windows.values()) {
            if (!win.isDestroyed()) win.webContents.send(IPC.event, {event, payload});
        }
    }

    /** 只发给某个窗口（宠物「看向哪边 / 往哪边走」这类定向事件）。 */
    send(label: WindowLabel, event: string, payload?: unknown): void {
        const win = this.get(label);
        if (win) win.webContents.send(IPC.event, {event, payload});
    }

    private sendWindowEvent(label: WindowLabel, event: 'resized' | 'moved' | 'close-requested'): void {
        const win = this.get(label);
        if (win) win.webContents.send(IPC.windowEvent, event);
    }

    private create(label: WindowLabel): BrowserWindow {
        const spec = SPECS[label];
        const isMain = label === 'main';
        const win = new BrowserWindow({
            title: spec.title,
            width: spec.width,
            height: spec.height,
            ...(spec.minWidth ? {minWidth: spec.minWidth} : {}),
            ...(spec.minHeight ? {minHeight: spec.minHeight} : {}),
            show: false,
            frame: false,
            transparent: spec.transparent,
            /* 主窗口在 WebView 合成面还没画出来时也要有底色：默认透明/黑色会让
               「切回窗口」的瞬间看起来是黑屏。 */
            backgroundColor: spec.transparent ? '#00000000' : '#18181b',
            paintWhenInitiallyHidden: true,
            hasShadow: false,
            resizable: spec.resizable,
            alwaysOnTop: spec.alwaysOnTop,
            skipTaskbar: !isMain && label !== 'pet-panel',
            center: spec.center,
            autoHideMenuBar: true,
            fullscreenable: false,
            webPreferences: {
                preload: this.options.preload,
                contextIsolation: true,
                sandbox: true,
                nodeIntegration: false,
                spellcheck: false,
                /* 主窗口也不能被 Chromium 判定「遮挡 → 限流/丢弃」：用户从 IDE
                   切回来时页面重载、状态归零，正是这个策略的副作用。 */
                backgroundThrottling: false,
                additionalArguments: [`--gently-window=${label}`],
            },
        });
        this.windows.set(label, win);

        /* 渲染层的 debugLog 走 console.info；Electron 默认不会把 WebView 控制台
           打到终端。这里转发一份，`pnpm electron:dev` 的终端就能直接看到完整流程。 */
        win.webContents.on('console-message', (_event, level, message, line, sourceId) => {
            const tag = `[renderer:${label}]`;
            const text = `${tag} ${message} (${sourceId}:${line})`;
            if (level >= 3) console.error(text);
            else if (level === 2) console.warn(text);
            else console.log(text);
        });

        win.on('ready-to-show', () => {
            /* 主窗口起来即显示；辅助窗口由界面按开关显示（与 Tauri 的 visible:false 一致） */
            if (isMain) win.show();
        });
        win.on('resize', () => this.sendWindowEvent(label, 'resized'));
        win.on('move', () => this.sendWindowEvent(label, 'moved'));
        win.on('close', () => this.sendWindowEvent(label, 'close-requested'));
        win.on('closed', () => {
            this.windows.delete(label);
            if (isMain) this.options.onMainClosed();
        });

        /* 站外链接一律交给系统浏览器；站内导航只允许应用自己的 origin */
        win.webContents.setWindowOpenHandler(({url}) => {
            if (isExternalUrl(url)) void shell.openExternal(url);
            return {action: 'deny'};
        });
        win.webContents.on('will-navigate', (event, url) => {
            if (!this.isAppUrl(url)) event.preventDefault();
        });

        this.load(win, label);
        return win;
    }

    private isAppUrl(url: string): boolean {
        if (this.options.devServerUrl) return url.startsWith(this.options.devServerUrl);
        return url.startsWith(`${APP_ORIGIN}/`);
    }

    private load(win: BrowserWindow, label: WindowLabel): void {
        const isMain = label === 'main';
        if (this.options.devServerUrl) {
            const url = new URL(this.options.devServerUrl);
            if (!isMain) url.searchParams.set('window', label);
            void win.loadURL(url.toString());
            return;
        }
        /* 不能用 `loadFile`（file:// 下 BrowserRouter 深链接刷新即 404）：
           走 `gently://app/` 与 Tauri 的 `tauri://localhost` 同义。
           路径必须是**根**（`/` → 协议处理器映到 index.html）：写成 `/index.html`
           会让 BrowserRouter 把 `/index.html` 当成路由去匹配，界面直接 404。 */
        const query = isMain ? '' : `?window=${label}`;
        void win.loadURL(`${APP_ORIGIN}/${query}`);
    }

    async call(label: WindowLabel, action: WindowAction, args: Record<string, unknown> = {}): Promise<unknown> {
        if (action === 'exists') return this.get(label) !== null;
        if (action === 'availableMonitors') {
            return screen.getAllDisplays().map((display) => ({
                name: display.label || null,
                position: {x: display.bounds.x, y: display.bounds.y},
                size: {width: display.bounds.width, height: display.bounds.height},
                /* 与渲染层适配层保持同一约定：Electron 侧一切都是 DIP */
                scaleFactor: 1,
            }));
        }

        const win = this.get(label);
        if (!win) throw new Error(`窗口 ${label} 不存在`);

        switch (action) {
            case 'minimize':
                win.minimize();
                return null;
            case 'toggleMaximize':
                if (win.isMaximized()) win.unmaximize();
                else win.maximize();
                return null;
            case 'close':
                win.close();
                return null;
            case 'isMaximized':
                return win.isMaximized();
            case 'isMinimized':
                return win.isMinimized();
            case 'isAlwaysOnTop':
                return win.isAlwaysOnTop();
            case 'setAlwaysOnTop':
                win.setAlwaysOnTop(Boolean(args.value));
                return null;
            case 'setSize': {
                const width = Math.max(1, Math.round(Number(args.width) || 0));
                const height = Math.max(1, Math.round(Number(args.height) || 0));
                win.setContentSize(width, height);
                return null;
            }
            case 'center':
                win.center();
                return null;
            case 'show':
                /* 辅助窗口显示时不抢焦点（对应 Tauri 的 focus:false 形态）；
                   宠物面板是用户主动打开的，必须聚焦才能操作 */
                if (label === 'main' || label === 'pet-panel') win.show();
                else win.showInactive();
                return null;
            case 'hide':
                win.hide();
                return null;
            case 'isVisible':
                return win.isVisible();
            case 'unminimize':
                if (win.isMinimized()) win.restore();
                return null;
            case 'setFocus':
                win.focus();
                return null;
            case 'setIgnoreCursorEvents':
                /* forward: true 让指针移动仍转发给页面（宠物窗口的悬停状态卡要用） */
                win.setIgnoreMouseEvents(Boolean(args.ignore), {forward: true});
                return null;
            case 'innerSize': {
                const [width, height] = win.getContentSize();
                return {width, height};
            }
            case 'outerSize': {
                const [width, height] = win.getSize();
                return {width, height};
            }
            case 'outerPosition': {
                const [x, y] = win.getPosition();
                return {x, y};
            }
            case 'setPosition':
                win.setPosition(Math.round(Number(args.x) || 0), Math.round(Number(args.y) || 0));
                return null;
            default:
                throw new Error(`未知的窗口动作：${action satisfies never}`);
        }
    }
}

function isExternalUrl(url: string): boolean {
    return url.startsWith('https://') || url.startsWith('http://');
}
