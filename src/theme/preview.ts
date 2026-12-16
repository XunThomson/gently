import {useSyncExternalStore} from 'react';
import type {ColorScheme} from './types';

/**
 * 主题预览：临时覆盖当前主题的配色方案，不写入 `ui.themeMode`。
 *
 * 系统主题模式（浅/深/跟随系统）是设置页里的持久设置；主题市场/自定义页的
 * 浅色/深色预览只是一次性观察，不应污染设置。这个模块因此独立于 store，
 * 关闭页面/离开主题页时恢复。
 */
export interface ThemePreview {
    /** 只改预览方案；不改变系统主题模式 */
    scheme?: ColorScheme;
    /** 可选的临时预设（预留给主题市场后续的未应用主题预览） */
    presetId?: string;
}

let current: ThemePreview | null = null;
const listeners = new Set<() => void>();

function samePreview(a: ThemePreview | null, b: ThemePreview | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return a.scheme === b.scheme && a.presetId === b.presetId;
}

export function getThemePreview(): ThemePreview | null {
    return current;
}

export function setThemePreview(next: ThemePreview | null): void {
    if (samePreview(current, next)) return;
    current = next;
    for (const listener of listeners) listener();
}

export function subscribeThemePreview(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** 当前临时预览；null = 使用系统主题模式。 */
export function useThemePreview(): ThemePreview | null {
    return useSyncExternalStore(subscribeThemePreview, getThemePreview, getThemePreview);
}
