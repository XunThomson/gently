import {useSyncExternalStore} from 'react';
import {appConfig} from '../config/app.config';
import {detectPlatform} from '../utils/platform';
import {resolveStableShellMode, type ShellMode} from '../utils/shellMode';
import {debugLog} from '../utils/debugLog';
import {subscribeWindowSize} from './useWindowSize';

/**
 * 当前外壳形态（平台 + 窗口尺寸驱动）。
 *
 * **只返回形态字符串**，不返回宽高：快照是稳定字符串时，`useSyncExternalStore`
 * 只在跨过断点时才通知 App 重渲染；返回宽高会让每次 `resize` 事件都重渲染外壳
 * （窗口拖动 2 秒可达上百次，而形态通常只变 0–2 次）。
 *
 * 平台是同步判定的常量（见 `utils/platform.ts`），所以手机上第一帧就是 `mobile`，
 * 不会先闪一下桌面三栏再跳过去。
 *
 * **尺寸不可用（0×0）时不回退 `regular`**（R149）：窗口从遮挡/最小化恢复、
 * WebView 刚重挂、或者首帧还没量到尺寸时，`innerWidth/innerHeight` 可能是 0。
 * 以前这里按 `regular` 处理，等真实尺寸（例如 mini）到位后再切换，等于**整棵外壳
 * 多渲染并重建一次**；那一次重建会和 WebView 的合成层恢复撞在一起，表现为黑屏。
 * 现在：0×0 一律沿用**上一次稳定形态**（sessionStorage 记一份，重载后也能接上），
 * 只有拿到正尺寸才更新。
 */
const STORAGE_KEY = 'gently:shell-mode:v1';
const SHELL_MODES: readonly ShellMode[] = ['regular', 'mini', 'mobile', 'immersion'];

function storedMode(): ShellMode | null {
    if (typeof sessionStorage === 'undefined') return null;
    try {
        const value = sessionStorage.getItem(STORAGE_KEY) as ShellMode | null;
        return value && SHELL_MODES.includes(value) ? value : null;
    } catch {
        return null;
    }
}

/** 最近一次**真实量到**的形态；初值优先用同会话上一轮的形态。 */
let lastStableMode: ShellMode = storedMode() ?? 'regular';

function remember(mode: ShellMode): void {
    lastStableMode = mode;
    if (typeof sessionStorage === 'undefined') return;
    try {
        sessionStorage.setItem(STORAGE_KEY, mode);
    } catch {
        /* 存不下不影响本次；只是重载后要重新量一次 */
    }
}

let lastLoggedSize = '';

function readShellMode(): ShellMode {
    if (typeof window === 'undefined') return lastStableMode;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const sizeKey = `${width}x${height}`;
    if (width <= 0 || height <= 0) {
        if (lastLoggedSize !== sizeKey) {
            lastLoggedSize = sizeKey;
            debugLog('shell', '尺寸不可用，沿用上一形态', {size: sizeKey, previous: lastStableMode});
        }
        return lastStableMode;
    }
    /* 0×0 / NaN 是「还没量到」，不是「窗口很小」：保持上一形态，避免多一次整树重建。 */
    const next = resolveStableShellMode(
        lastStableMode,
        width,
        height,
        appConfig.window.breakpoints,
        detectPlatform(),
    );
    if (next !== lastStableMode) {
        debugLog('shell', '形态切换', {from: lastStableMode, to: next, size: sizeKey});
        remember(next);
    }
    if (lastLoggedSize !== sizeKey) lastLoggedSize = sizeKey;
    return next;
}

export function useShellMode(): ShellMode {
    return useSyncExternalStore(
        subscribeWindowSize,
        readShellMode,
        () => lastStableMode,
    );
}
