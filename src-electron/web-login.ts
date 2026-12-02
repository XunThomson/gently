/**
 * 「在登录窗口里登录，然后自动读取 web 会话」（`web_login` 的 Electron 实现）。
 *
 * 与 `src-tauri/src/web_login.rs` 的分工一致：
 * - 核心（`catalog.loginWeb`）只回答**计划**：登录页、要读的 Cookie 名、写进哪个凭据键；
 * - 宿主负责开窗口、轮询 Cookie、调 `plugin.credentials.set` 落库；
 * - 会话值**不经过主窗口渲染层**：命令只回 `{state, credentialKey}`。
 *
 * Cookie 罐用独立持久分区（`persist:gently-web-login`）：与 Tauri 的「应用自己的 webview
 * 数据目录」同义，但不会把登录站点的 Cookie 混进应用页面自己的会话。
 */

import {BrowserWindow, session, type Session} from 'electron';
import type {CoreDaemon} from './daemon';

const WAIT_TIMEOUT_MS = 300_000;
const POLL_INTERVAL_MS = 700;
const LOGIN_PARTITION = 'persist:gently-web-login';

interface LoginPlan {
    source?: string;
    title?: string;
    url?: string;
    cookieNames?: string[];
    credentialKey?: string;
}

let current: BrowserWindow | null = null;

function envelopeError(message: string): unknown {
    return {
        ok: false,
        error: {code: 'common.internal', message},
        traceId: `electron-${Date.now()}`,
    };
}

/** 从 Cookie 罐里挑出「登录页域名下、名字在清单里」的那些，按清单顺序拼成 `name=value; …`。 */
async function pickSession(cookieSession: Session, url: string, names: string[]): Promise<string> {
    /* 缺一个就整体返回空：半份 Cookie 写进去只会让人以为「已登录」 */
    if (names.length === 0) return '';
    const scoped = await cookieSession.cookies.get({url});
    const all = await cookieSession.cookies.get({});
    const pairs: string[] = [];
    for (const name of names) {
        const hit = scoped.find((cookie) => cookie.name === name) ?? all.find((cookie) => cookie.name === name);
        if (!hit) return '';
        pairs.push(`${name}=${hit.value}`);
    }
    return pairs.join('; ');
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function closeLoginWindow(): boolean {
    const win = current;
    current = null;
    if (!win || win.isDestroyed()) return false;
    win.close();
    return true;
}

/**
 * 打开登录窗口并在登录完成后自动写凭据。
 *
 * 返回契约信封：`{ok:true, data:{state, credentialKey?, source}}`；
 * 核心拒绝写入时把它的错误信封原样交回。
 */
export async function webLogin(daemon: CoreDaemon, source: string): Promise<unknown> {
    let planEnvelope: unknown;
    try {
        planEnvelope = await daemon.request('core_invoke', {
            command: 'catalog.loginWeb',
            params: {source},
        });
    } catch (err) {
        return envelopeError(err instanceof Error ? err.message : String(err));
    }
    const planResult = planEnvelope as {ok?: boolean; data?: LoginPlan};
    if (planResult?.ok !== true || !planResult.data) return planEnvelope;

    const plan = planResult.data;
    const urlText = plan.url ?? '';
    const credentialKey = plan.credentialKey ?? '';
    const title = plan.title ?? '登录';
    const cookieNames = Array.isArray(plan.cookieNames) ? plan.cookieNames : [];

    let url: URL;
    try {
        url = new URL(urlText);
    } catch {
        return envelopeError('登录页地址不合法');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return envelopeError('登录页地址必须是 http(s)');
    }

    /* 重复调用先关旧窗，避免叠窗 */
    closeLoginWindow();
    const win = new BrowserWindow({
        title: `登录 · ${title}`,
        width: 1040,
        height: 780,
        center: true,
        autoHideMenuBar: true,
        webPreferences: {
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            partition: LOGIN_PARTITION,
        },
    });
    current = win;
    win.on('closed', () => {
        if (current === win) current = null;
    });
    void win.loadURL(url.toString()).catch((err) => {
        console.warn('[web-login] 登录页加载失败', err);
    });

    /* 轮询 Cookie 罐：等「要求的名字」都出现；用户关窗 = 放弃 */
    const cookieSession = session.fromPartition(LOGIN_PARTITION);
    const started = Date.now();
    let picked = '';
    while (Date.now() - started < WAIT_TIMEOUT_MS) {
        if (!current || current.isDestroyed()) break;
        picked = await pickSession(cookieSession, url.toString(), cookieNames);
        if (picked) break;
        await delay(POLL_INTERVAL_MS);
    }

    /* 窗口还在 = 超时；窗口已不在 = 用户自己关掉了 */
    const wasOpen = closeLoginWindow();
    if (!picked) {
        /* 没拿到会话：**什么都不写**（宁可失败，也不留一份假凭据） */
        return {
            ok: true,
            data: {
                source,
                state: 'canceled',
                canceled: !wasOpen,
                credentialKey,
            },
            traceId: `electron-${Date.now()}`,
        };
    }

    /* 落库（走核心的凭据命令：它自己会校验「这个键是插件声明过的」） */
    try {
        const setResult = await daemon.request('core_invoke', {
            command: 'plugin.credentials.set',
            params: {id: source, key: credentialKey, value: picked},
        });
        const envelope = setResult as {ok?: boolean};
        if (envelope?.ok === true) {
            return {
                ok: true,
                data: {source, state: 'confirmed', credentialKey},
                traceId: `electron-${Date.now()}`,
            };
        }
        return setResult;
    } catch (err) {
        return envelopeError(err instanceof Error ? err.message : String(err));
    }
}
