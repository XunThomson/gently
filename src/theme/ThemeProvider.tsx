import {skinService} from '../services';
import {useActions, useSelect} from '../store';
import {readPersistedUi} from '../store/persist';
import {applyCssVars, themeConfig} from './tokens';
import {resolveAppearance} from './appearance';
import {useThemePreview} from './preview';
import {applyThemeCss} from './themeCss';
import type {ColorScheme, ThemeConfig, ThemeMode, ThemeSkin} from './types';

import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from 'react';

interface ThemeContextValue {
    /** 当前生效的完整主题配置（已叠加皮肤） */
    config: ThemeConfig;
    /** 用户选择的模式 */
    mode: ThemeMode;
    /** 实际生效的配色方案 */
    scheme: ColorScheme;
    setMode: (mode: ThemeMode) => void;
    /** 明暗一键切换（灯泡按钮） */
    toggleScheme: () => void;
    /** 当前皮肤 id */
    presetId: string;
    setPreset: (id: string) => void;
    /** 内置 + 自定义皮肤 */
    skins: ThemeSkin[];
    /** 用户导入的皮肤 */
    customSkins: ThemeSkin[];
    /** 当前皮肤对象 */
    skin: ThemeSkin;
    installSkin: (skin: ThemeSkin) => void;
    removeSkin: (id: string) => void;
    /** 导出当前皮肤为可分享的 JSON 文本（桌面端用核心落盘的那份原文） */
    exportSkin: () => Promise<string>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const prefersDark = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

export function resolveScheme(mode: ThemeMode): ColorScheme {
    if (mode === 'system') return prefersDark() ? 'dark' : 'light';
    return mode;
}

/**
 * 把「主题配置 + 主题市场预设」解析成 CSS 变量并注入 `<html>`。
 * 主题状态（模式 / 预设）集中在 store 的 ui 切片中，本组件只负责解析与副作用。
 */
export function ThemeProvider({children}: { children: ReactNode }) {
    const mode = useSelect((s) => s.ui.themeMode);
    const presetId = useSelect((s) => s.ui.themePresetId);
    const customSkins = useSelect((s) => s.ui.customSkins);
    const preview = useThemePreview();
    const {setScheme, setThemeMode, setThemePreset, installSkin, removeSkin, loadSkins} =
        useActions().ui;

    /**
     * 桌面端：导入过的皮肤存在本机核心里，进应用时同步一次（浏览器里是空操作）。
     *
     * 首屏用的是 `applyInitialTheme()` 从 localStorage 读到的皮肤（同步、无闪烁）；
     * 这里随后按核心的 `active` 标记纠正——只有在「本地没有记录（换机器/清过缓存）
     * 而核心记得用户选过哪套」时才会看到一次切换。
     */
    useEffect(() => {
        void loadSkins();
    }, [loadSkins]);

    const [systemDark, setSystemDark] = useState(prefersDark);

    /* 跟随系统：仅在 mode === 'system' 时监听 */
    useEffect(() => {
        if (mode !== 'system' || typeof window.matchMedia !== 'function') return;
        const mql = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
        mql.addEventListener('change', onChange);
        return () => mql.removeEventListener('change', onChange);
    }, [mode]);

    const effectivePresetId = preview?.presetId ?? presetId;
    const resolved: ColorScheme =
        preview?.scheme ?? (mode === 'system' ? (systemDark ? 'dark' : 'light') : mode);

    /* 一次解析：皮肤叠加 + 语义引用 + CSS 变量；注入与 context 共用同一份快照。
       预览只替换本次解析的方案/预设，不写 ui.themeMode。 */
    const appearance = useMemo(
        () => resolveAppearance({mode, scheme: resolved, presetId: effectivePresetId, customSkins}),
        [mode, resolved, effectivePresetId, customSkins],
    );

    /* 解析结果回写 store，供业务代码读取（歌词 / 封面配色等） */
    useEffect(() => {
        setScheme(resolved);
    }, [resolved, setScheme]);

    /* 注入 CSS 变量 + 主题 CSS（主题作者只写 CSS，不改组件） */
    useEffect(() => {
        applyCssVars(appearance.vars);
        const root = document.documentElement;
        root.dataset.theme = resolved;
        root.dataset.preset = appearance.presetId;
        // 让原生控件（滚动条、输入框）跟随主题
        root.style.colorScheme = resolved;
        applyThemeCss(appearance.skin.css, {themeId: appearance.skin.id});
    }, [appearance, resolved]);

    const value = useMemo<ThemeContextValue>(() => {
        const {config, skins, skin} = appearance;

        return {
            config,
            mode,
            scheme: resolved,
            setMode: setThemeMode,
            toggleScheme: () => setThemeMode(resolved === 'dark' ? 'light' : 'dark'),
            presetId: appearance.presetId,
            setPreset: setThemePreset,
            skins,
            customSkins,
            skin,
            installSkin,
            removeSkin,
            exportSkin: () => skinService.exportSkin(skin),
        };
    }, [
        appearance,
        mode,
        resolved,
        setThemeMode,
        setThemePreset,
        customSkins,
        installSkin,
        removeSkin,
    ]);

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
    const ctx = useContext(ThemeContext);
    if (!ctx) throw new Error('useTheme 必须在 <ThemeProvider> 内使用');
    return ctx;
}

/**
 * 首次渲染前同步注入主题变量，避免首屏闪烁。
 * 由 `main.tsx` 在挂载 React 之前调用（会读取已持久化的主题与皮肤）。
 */
export function applyInitialTheme(): void {
    const {themeMode, themePresetId, customSkins} = readPersistedUi();
    const mode = themeMode ?? themeConfig.mode;
    const scheme = resolveScheme(mode);
    const appearance = resolveAppearance({
        mode,
        scheme,
        presetId: themePresetId ?? '',
        customSkins: customSkins ?? [],
    });
    applyCssVars(appearance.vars);
    const root = document.documentElement;
    root.dataset.theme = scheme;
    root.dataset.preset = appearance.presetId;
    root.style.colorScheme = scheme;
    /* 首帧前就注入主题 CSS，避免先看到默认样式再被主题覆盖。 */
    applyThemeCss(appearance.skin.css, {themeId: appearance.skin.id});
}
