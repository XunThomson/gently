/**
 * Electron 开发模式：Vite（渲染层 HMR）+ esbuild watch（主进程/预加载）+ sidecar 守护进程。
 *
 * 启动顺序：
 * 1. `cargo build -p gently-daemon --bin gently-core-daemon`（sidecar 必须先存在）；
 * 2. Vite 开发服务器（固定 1420，与 Tauri 共用同一份 `vite.config.ts`）；
 * 3. 首次打包 `src-electron/**` → `dist-electron/`；
 * 4. 启动 electron；主进程/预加载改动 → 重新打包并重启 electron。
 *
 * 关闭应用窗口 = 结束整个开发脚本（与 Tauri 的行为一致）。
 */

import {spawn} from 'node:child_process';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {context} from 'esbuild';
import {createServer} from 'vite';
import {electronBuildOptions} from './electron-build.mjs';

const require = createRequire(import.meta.url);
const electronPath = require('electron');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const daemonName = process.platform === 'win32' ? 'gently-core-daemon.exe' : 'gently-core-daemon';
const daemonBinary = path.join(root, 'src-tauri', 'target', 'debug', daemonName);

let electronChild = null;
let restarting = false;
let stopping = false;
let restartTimer = null;
let viteServer = null;
let contexts = [];

function run(command, args) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {cwd: root, stdio: 'inherit'});
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} 退出码 ${code}`))));
        child.on('error', reject);
    });
}

async function buildDaemon() {
    console.log('[electron-dev] 构建 sidecar 守护进程…');
    await run('cargo', ['build', '-p', 'gently-daemon', '--bin', 'gently-core-daemon']);
}

function startElectron(devServerUrl) {
    if (electronChild || stopping) return;
    console.log('[electron-dev] 启动 Electron…');
    electronChild = spawn(electronPath, ['.'], {
        cwd: root,
        stdio: 'inherit',
        env: {
            ...process.env,
            GENTLY_DEV_SERVER_URL: devServerUrl,
            GENTLY_DAEMON: daemonBinary,
        },
    });
    electronChild.on('exit', (code) => {
        electronChild = null;
        if (stopping) return;
        if (restarting) {
            restarting = false;
            setTimeout(() => startElectron(devServerUrl), 300);
            return;
        }
        /* 用户关掉应用窗口：整个开发脚本收工 */
        void shutdown(code ?? 0);
    });
}

function restartElectron(devServerUrl) {
    if (stopping) return;
    if (!electronChild) {
        startElectron(devServerUrl);
        return;
    }
    restarting = true;
    electronChild.kill();
}

async function shutdown(code) {
    if (stopping) return;
    stopping = true;
    if (restartTimer) clearTimeout(restartTimer);
    for (const ctx of contexts) await ctx.dispose().catch(() => undefined);
    contexts = [];
    if (viteServer) await viteServer.close().catch(() => undefined);
    viteServer = null;
    if (electronChild) electronChild.kill();
    process.exit(code);
}

async function main() {
    await buildDaemon();
    const server = await createServer({
        root,
        configFile: path.join(root, 'vite.config.ts'),
        server: {port: 1420, strictPort: true},
    });
    await server.listen();
    viteServer = server;
    const devServerUrl = server.resolvedUrls?.local?.[0] ?? 'http://localhost:1420/';

    /* 首次构建 + 监听：主进程/预加载改动都必须重启 Electron（预加载只在建窗时读取）。
       两个入口各会触发一次初始 onEnd，用 pendingInitial 吃掉，避免启动时白重启一次；
       等两份产物都落盘后再启动 Electron（全新检出时 dist-electron 还不存在）。 */
    let pendingInitial = 2;
    let resolveInitial;
    const initialBuilt = new Promise((resolve) => {
        resolveInitial = resolve;
    });
    const entries = [
        {entryPoints: [path.join(root, 'src-electron', 'main.ts')], outfile: path.join(root, 'dist-electron', 'main.cjs')},
        {
            entryPoints: [path.join(root, 'src-electron', 'preload.ts')],
            outfile: path.join(root, 'dist-electron', 'preload.cjs'),
        },
    ];
    const restartPlugin = {
        name: 'restart-electron',
        setup(build) {
            build.onEnd((result) => {
                const initial = pendingInitial > 0;
                if (initial) {
                    pendingInitial -= 1;
                    if (pendingInitial === 0) resolveInitial();
                }
                if (result.errors.length > 0) return;
                /* 初始构建不重启（此时 Electron 还没起来）；之后的每次改动才重启 */
                if (initial) return;
                if (restartTimer) clearTimeout(restartTimer);
                restartTimer = setTimeout(() => restartElectron(devServerUrl), 200);
            });
        },
    };
    contexts = await Promise.all(
        entries.map((entry) =>
            context({...electronBuildOptions, ...entry, plugins: [restartPlugin], logLevel: 'warning'}),
        ),
    );
    await Promise.all(contexts.map((ctx) => ctx.watch()));
    await initialBuilt;

    startElectron(devServerUrl);

    process.on('SIGINT', () => void shutdown(0));
    process.on('SIGTERM', () => void shutdown(0));
}

main().catch((err) => {
    console.error('[electron-dev] 启动失败', err);
    process.exit(1);
});
