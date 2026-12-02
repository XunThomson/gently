/**
 * 本机核心的 sidecar 客户端：`gently-core-daemon` 走 stdio 的 JSON-Lines 协议。
 *
 * 为什么是独立进程而不是把核心编进 Electron：
 * - 核心是**同步**的 SQLite/文件/QuickJS 操作，放进主进程会把 UI 卡住；
 * - 进程边界让核心与宿主解耦（Tauri 宿主用的是同一个 crate，不产生第二份实现）；
 * - 崩了只影响核心能力，Electron 主进程可以重启它。
 *
 * 协议（与 `daemon/src/main.rs` 一致）：
 * ```text
 * → {"id":1,"entry":"core_invoke","args":{"command":"system.status","params":{}}}
 * ← {"id":1,"ok":true,"value":{"ok":true,"data":{…},"traceId":"…"}}
 * ← {"type":"event","event":"download:progress","payload":{…}}
 * ```
 * stdout **只走协议**；日志由 daemon 写 stderr，这里原样转到宿主控制台。
 */

import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

interface Pending {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
}

interface DaemonResponse {
    id: number;
    ok: boolean;
    value?: unknown;
    error?: {message?: string};
}

interface DaemonEvent {
    type: 'event';
    event: string;
    payload?: unknown;
}

export interface CoreDaemonOptions {
    binary: string;
    dataDir: string;
    onEvent: (event: string, payload: unknown) => void;
    log?: (line: string) => void;
}

/** 依次找：显式环境变量 → 打包资源目录 → 开发构建目录（debug 优先）。 */
export function resolveDaemonBinary(repoRoot: string, resourcesPath: string, packaged: boolean): string | null {
    const name = process.platform === 'win32' ? 'gently-core-daemon.exe' : 'gently-core-daemon';
    const candidates: string[] = [];
    if (process.env.GENTLY_DAEMON) candidates.push(process.env.GENTLY_DAEMON);
    if (packaged) candidates.push(path.join(resourcesPath, name));
    candidates.push(path.join(repoRoot, 'src-tauri', 'target', 'debug', name));
    candidates.push(path.join(repoRoot, 'src-tauri', 'target', 'release', name));
    return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export class CoreDaemon {
    private proc: ChildProcessWithoutNullStreams | null = null;
    private readonly pending = new Map<number, Pending>();
    private nextId = 1;
    private closing = false;
    /** 二进制本身起不来（ENOENT 等）：自动重启只会刷日志，置位后不再重试 */
    private spawnFailed = false;
    private restartTimer: NodeJS.Timeout | null = null;

    constructor(private readonly options: CoreDaemonOptions) {}

    start(): void {
        if (this.proc || this.closing || this.spawnFailed) return;
        const log = this.options.log ?? ((line: string) => console.error(line));
        log(`[core-daemon] 启动 ${this.options.binary}`);
        const child = spawn(this.options.binary, ['--default-data-dir', this.options.dataDir], {
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
            env: {...process.env},
        });
        this.proc = child;

        child.on('error', (err) => {
            log(`[core-daemon] 启动失败：${err.message}`);
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') this.spawnFailed = true;
            if (this.proc === child) this.proc = null;
            this.failPending(new Error(`本机核心启动失败：${err.message}`));
        });
        /* 子进程退出后其 stdin 会被销毁，写入会异步报 EPIPE；不接住会冒成未捕获异常 */
        child.stdin.on('error', () => undefined);

        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk: string) => {
            for (const line of chunk.split(/\r?\n/)) {
                if (line.trim()) log(`[core-daemon] ${line}`);
            }
        });

        const lines = readline.createInterface({input: child.stdout});
        lines.on('line', (line) => this.handleLine(line));

        child.on('exit', (code, signal) => {
            log(`[core-daemon] 已退出（code=${code ?? '-'} signal=${signal ?? '-'}）`);
            if (this.proc === child) this.proc = null;
            this.failPending(new Error('本机核心进程已退出'));
            if (!this.closing && !this.spawnFailed) {
                this.restartTimer = setTimeout(() => {
                    this.restartTimer = null;
                    this.start();
                }, 1000);
            }
        });
    }

    private handleLine(line: string): void {
        const text = line.trim();
        if (!text) return;
        let message: DaemonResponse | DaemonEvent;
        try {
            message = JSON.parse(text) as DaemonResponse | DaemonEvent;
        } catch {
            (this.options.log ?? console.error)(`[core-daemon] 无法解析的输出：${text.slice(0, 200)}`);
            return;
        }
        if ('type' in message && message.type === 'event') {
            this.options.onEvent(message.event, message.payload);
            return;
        }
        const response = message as DaemonResponse;
        const pending = this.pending.get(response.id);
        if (!pending) return;
        this.pending.delete(response.id);
        if (response.ok) {
            pending.resolve(response.value);
        } else {
            pending.reject(new Error(response.error?.message ?? '本机核心返回了未知错误'));
        }
    }

    private failPending(error: Error): void {
        for (const pending of this.pending.values()) pending.reject(error);
        this.pending.clear();
    }

    request(entry: string, args: Record<string, unknown> = {}): Promise<unknown> {
        if (this.closing) return Promise.reject(new Error('本机核心正在关闭'));
        this.start();
        const child = this.proc;
        if (!child || child.stdin.destroyed) {
            return Promise.reject(new Error('本机核心不可用（守护进程未启动）'));
        }
        const id = this.nextId++;
        return new Promise<unknown>((resolve, reject) => {
            this.pending.set(id, {resolve, reject});
            try {
                child.stdin.write(`${JSON.stringify({id, entry, args})}\n`);
            } catch (err) {
                this.pending.delete(id);
                reject(err instanceof Error ? err : new Error(String(err)));
            }
        });
    }

    /** 优雅收尾：先请求 `shutdown`（daemon 会把宠物资料写回），超时再杀。 */
    async stop(): Promise<void> {
        this.closing = true;
        if (this.restartTimer) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
        const child = this.proc;
        if (!child) return;
        this.proc = null;
        await new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
                child.kill();
                resolve();
            }, 1500);
            child.once('exit', () => {
                clearTimeout(timer);
                resolve();
            });
            try {
                child.stdin.write(`${JSON.stringify({id: this.nextId++, entry: 'shutdown'})}\n`);
            } catch {
                child.kill();
            }
        });
    }
}
