import {buildCssVars} from './tokens';
import type {ColorScheme, ThemeConfig} from './types';

/**
 * 桌面歌词窗口当前用到的 CSS 变量。
 *
 * 它是独立 WebView：主窗口改主题时不能靠它自己的 store 更新，所以桥接事件只推
 * 这份短名单（连同背景/逐字设置），而不是每秒把整份主题变量表塞进 IPC。
 * 新增歌词窗口样式变量时，把它加进这里；`desktopLyricsThemeVars` 会负责取值。
 */
const DESKTOP_LYRICS_VAR_KEYS: readonly string[] = [
    '--bg-app',
    '--bg-surface',
    '--bg-hover',
    '--border-default',
    '--text-primary',
    '--text-secondary',
    '--text-tertiary',
    '--lyrics-inactive-color',
    '--radius-md',
    '--radius-xl',
    '--space-1',
    '--space-2',
    '--space-3',
    '--space-4',
    '--space-5',
    '--motion-fast',
    '--motion-base',
    '--font-size-xs',
    '--font-size-sm',
    '--font-size-base',
    '--font-size-3xl',
    '--line-height-tight',
    '--font-weight-normal',
    '--font-weight-semibold',
    '--desktop-lyrics-line-font-size',
    '--desktop-lyrics-translation-font-size',
    '--desktop-lyrics-next-font-size',
    '--desktop-lyrics-hint-font-size',
    '--desktop-lyrics-meta-font-size',
    '--desktop-lyrics-inactive-opacity',
    '--desktop-lyrics-controls-opacity',
    '--desktop-lyrics-control-min-width',
    '--desktop-lyrics-control-height',
    '--desktop-lyrics-next-max-width',
    '--desktop-lyrics-source-max-width',
];

export function desktopLyricsThemeVars(
    config: ThemeConfig,
    scheme: ColorScheme,
): Record<string, string> {
    const all = buildCssVars(config, scheme);
    const vars: Record<string, string> = {};
    for (const key of DESKTOP_LYRICS_VAR_KEYS) {
        const value = all[key];
        if (value !== undefined) vars[key] = value;
    }
    return vars;
}
