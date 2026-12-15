/**
 * Electron 主进程：**只做宿主的事**——窗口、IPC、sidecar 进程、系统集成。
 *
 * 与 `src-tauri/src/lib.rs` 的职责一一对应：
 * - `core_invoke` / `pet_invoke` → 转给 `gently-core-daemon`（同一份 Rust 核心）；
 * - 事件 → daemon 输出转发到全部窗口（Tauri 的 `emit` 语义）；
 * - 宿主命令 `app_restart` / `web_login`；
 * - 窗口对象能力（`services/host/window.ts` 的 Electron 适配层）；
 * - 宠物宿主能力（`pet-watch.ts`，对应 `src-tauri/src/pet_watch.rs`）。
 *
 * 业务逻辑一条都不在这里：核心命令/事件已经收口在唯一入口，本层不新增契约。
 */

import {app, BrowserWindow, dialog, ipcMain, net, protocol, shell} from 'electron';
import {existsSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {CoreDaemon, resolveDaemonBinary} from './daemon';
import {PetWatcher, type PetMotion} from './pet-watch';
import {
    APP_SCHEME,
    EVENT_NAME_PATTERN,
    HOST_ENTRIES,
    IPC,
    isWindowAction,
    isWindowLabel,
    type EmitMessage,
    type InvokeMessage,
    type WindowCallMessage,
    type WindowLabel,
} from './protocol';
import {webLogin} from './web-login';
import {WindowManager} from './windows';

/* 生产形态用一个自定义标准协议承载渲染层：`file://` 下 BrowserRouter 的 pushState
   路径语义不完整（刷新深链接会 404）；自定义协议与 Tauri 的 `tauri://localhost` 同义。 */
protocol.registerSchemesAsPrivileged([
    {
        scheme: APP_SCHEME,
        privileges: {standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true},
    },
]);

const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');
const indexFile = path.join(distDir, 'index.html');
const preloadFile = path.join(__dirname, 'preload.cjs');
const devServerUrl = process.env.GENTLY_DEV_SERVER_URL?.trim() || null;
/**
 * 数据目录（R149）：与 Tauri 共用同一套 root 语义。
 *
 * 打包态首次启动时，如果 exe 目录可写、默认位置还没有数据库，就把 **exe 所在目录**
 * 记为安装根（写 `gently-root.json`），用户数据落在 `<exe>/data`；之后两宿主都按
 * root 标记解析。开发态 / 显式 `GENTLY_DATA_DIR` / 已有 appData 数据时不改。
 */
function resolveElectronDataDir(): string {
    const explicit = process.env.GENTLY_DATA_DIR?.trim();
    if (explicit) return explicit;
    const appDataDir = path.join(app.getPath('appData'), 'com.xun.gently');
    if (!app.isPackaged) return appDataDir;

    const exeDir = path.dirname(process.execPath);
    const rootMarker = path.join(exeDir, 'gently-root.json');
    try {
        if (existsSync(rootMarker)) {
            const parsed = JSON.parse(readFileSync(rootMarker, 'utf8')) as {root?: unknown};
            if (typeof parsed.root === 'string' && path.isAbsolute(parsed.root)) {
                return path.join(parsed.root, 'data');
            }
        }
        if (!existsSync(path.join(appDataDir, 'gently.db'))) {
            writeFileSync(rootMarker, JSON.stringify({root: exeDir.replace(/\\/g, '/')}, null, 2), 'utf8');
            return path.join(exeDir, 'data');
        }
    } catch (err) {
        console.warn('[host] 解析安装根目录失败，回退 appData', err);
    }
    return appDataDir;
}

const dataDir = resolveElectronDataDir();

let manager: WindowManager | null = null;
let daemon: CoreDaemon | null = null;
let petWatcher: PetWatcher | null = null;

/** 生产形态的 `gently://app/...` → `dist/` 静态文件（含 BrowserRouter 的深链接回退）。 */
function installAppProtocol(): void {
    protocol.handle(APP_SCHEME, (request) => {
        let pathname: string;
        try {
            pathname = decodeURIComponent(new URL(request.url).pathname);
        } catch {
            return new Response('Bad Request', {status: 400});
        }
        if (pathname === '' || pathname === '/') pathname = '/index.html';
        let target = path.resolve(distDir, `.${pathname}`);
        const relative = path.relative(distDir, target);
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
            return new Response('Forbidden', {status: 403});
        }
        if (!existsSync(target) || !statSync(target).isFile()) {
            /* 形如 /library、/now-playing 的深链接没有对应文件：交给前端路由 */
            target = indexFile;
        }
        return net.fetch(pathToFileURL(target).toString());
    });
}

function registerIpc(): void {
    const senders = (sender: Electron.WebContents): WindowLabel => {
        const label = manager?.labelOf(sender) ?? null;
        if (!label) throw new Error('未知的调用窗口');
        return label;
    };

    ipcMain.handle(IPC.invoke, async (event, message: InvokeMessage) => {
        senders(event.sender);
        const entry = String(message?.entry ?? '');
        if (!(HOST_ENTRIES as readonly string[]).includes(entry)) {
            throw new Error(`不允许的宿主入口：${entry}`);
        }
        const args = message?.args ?? {};

        if (entry === 'app_restart') {
            await daemon?.stop();
            app.relaunch();
            app.exit(0);
            return null;
        }
        if (entry === 'web_login') {
            if (!daemon) throw new Error('本机核心不可用');
            const source = String((args as {source?: unknown}).source ?? '');
            if (!source) throw new Error('web_login 缺少 source');
            return webLogin(daemon, source);
        }
        if (entry === 'pick_directory') {
            const multiple = Boolean((args as {multiple?: unknown}).multiple);
            const owner = BrowserWindow.fromWebContents(event.sender);
            const options: Electron.OpenDialogOptions = {
                title: '选择文件夹',
                properties: ['openDirectory', ...(multiple ? (['multiSelections'] as const) : [])],
            };
            const result = owner
                ? await dialog.showOpenDialog(owner, options)
                : await dialog.showOpenDialog(options);
            return result.canceled ? [] : result.filePaths;
        }
        if (!daemon) throw new Error('本机核心不可用');
        const value = await daemon.request(entry, args);

        /* 走动门控（R139）：与 Tauri 版一样读 `pet.tick` 的 motion，不新增契约 */
        if (entry === 'pet_invoke' && (args as {command?: unknown}).command === 'pet.tick') {
            const envelope = value as {ok?: boolean; data?: {frame?: {motion?: unknown}}};
            if (envelope?.ok === true) {
                const motion = envelope.data?.frame?.motion;
                petWatcher?.noteMotion(
                    motion === 'walk' || motion === 'crawl' || motion === 'none'
                        ? (motion as PetMotion)
                        : null,
                );
            }
        }
        return value;
    });

    ipcMain.handle(IPC.emit, (event, message: EmitMessage) => {
        senders(event.sender);
        const name = String(message?.event ?? '');
        if (!EVENT_NAME_PATTERN.test(name)) {
            throw new Error(`事件名不合法：${name}`);
        }
        /* 宠物窗口状态事件先给宿主侧消费（对应 Tauri 的 app.listen），再照常广播 */
        petWatcher?.handleEvent(name, message?.payload);
        manager?.broadcast(name, message?.payload);
        return null;
    });

    ipcMain.handle(IPC.windowCall, async (event, message: WindowCallMessage) => {
        senders(event.sender);
        const label = String(message?.label ?? '');
        const action = String(message?.action ?? '');
        if (!isWindowLabel(label)) throw new Error(`未知的窗口：${label}`);
        if (!isWindowAction(action)) throw new Error(`未知的窗口动作：${action}`);
        if (!manager) throw new Error('窗口管理器尚未就绪');
        return manager.call(label, action, message?.args ?? {});
    });

    ipcMain.handle(IPC.openExternal, async (event, payload: {url?: unknown}) => {
        senders(event.sender);
        const url = String(payload?.url ?? '');
        if (!url.startsWith('https://') && !url.startsWith('http://')) return false;
        try {
            await shell.openExternal(url);
            return true;
        } catch (err) {
            console.warn('[host] 打开外部地址失败', err);
            return false;
        }
    });

    ipcMain.handle(IPC.revealPath, (event, payload: {path?: unknown}) => {
        senders(event.sender);
        const target = String(payload?.path ?? '');
        if (!target || target.includes('\0')) return null;
        shell.showItemInFolder(target);
        return null;
    });
}

function startCore(): void {
    const binary = resolveDaemonBinary(repoRoot, process.resourcesPath, app.isPackaged);
    if (!binary) {
        console.error(
            '[core-daemon] 找不到 gently-core-daemon。先构建：' +
                'cargo build -p gently-daemon（或设置 GENTLY_DAEMON）',
        );
        return;
    }
    daemon = new CoreDaemon({
        binary,
        dataDir,
        onEvent: (event, payload) => manager?.broadcast(event, payload),
    });
    daemon.start();
}

function main(): void {
    app.setAppUserModelId('com.xun.gently');

    app.on('second-instance', () => {
        const win = manager?.get('main');
        if (win) {
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
        }
    });

    app.whenReady().then(() => {
        installAppProtocol();
        /* Pet 2.0 是开发态功能；生产 Vite 构建不产生宠物入口，Electron 宿主也不预建宠物窗口。 */
        const includePetWindows = devServerUrl !== null;
        manager = new WindowManager({
            preload: preloadFile,
            devServerUrl,
            includePetWindows,
            /* 主窗口关掉 = 退出应用：歌词/宠物是独立窗口，不能让进程变成退不掉的幽灵 */
            onMainClosed: () => app.quit(),
        });
        petWatcher = new PetWatcher(manager);
        /* IPC 必须先于窗口创建注册：预加载脚本可能在第一帧就已发起调用 */
        registerIpc();
        manager.createAll();
        startCore();
        if (includePetWindows) petWatcher.start();
    });

    app.on('window-all-closed', () => app.quit());

    app.on('before-quit', () => {
        petWatcher?.stop();
        void daemon?.stop();
    });
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    main();
}
