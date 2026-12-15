import {allSkins, getThemeSkin, resolveTheme} from './presets';
import {buildCssVars, themeConfig} from './tokens';
import type {
    ColorScheme,
    CssVarMap,
    ThemeConfig,
    ThemeMode,
    ThemeSkin,
} from './types';

/**
 * 一次主题解析的完整结果。
 *
 * 设置页、主题市场、首屏注入和跨窗口主题都使用这一个 resolver：
 * `mode` 只是明暗修饰，`presetId` 选择一套皮肤，最终同时得到解析后的配置、
 * 当前皮肤、可见目录与 CSS 变量。调用方不再各自拼 `resolveTheme` + `buildCssVars`。
 */
export interface AppearanceInput {
    mode: ThemeMode;
    scheme: ColorScheme;
    presetId: string;
    customSkins: readonly ThemeSkin[];
}

export interface AppearanceSnapshot {
    mode: ThemeMode;
    scheme: ColorScheme;
    /** 实际解析出的皮肤 id（未知 id 会回落到默认预设） */
    presetId: string;
    skins: ThemeSkin[];
    skin: ThemeSkin;
    config: ThemeConfig;
    vars: CssVarMap;
}

export function resolveAppearance(
    input: AppearanceInput,
    base: ThemeConfig = themeConfig,
): AppearanceSnapshot {
    const skins = allSkins(input.customSkins);
    const skin = getThemeSkin(input.presetId, input.customSkins);
    const config = resolveTheme(base, input.presetId, input.customSkins);
    return {
        mode: input.mode,
        scheme: input.scheme,
        presetId: skin.id,
        skins,
        skin,
        config,
        vars: buildCssVars(config, input.scheme),
    };
}
