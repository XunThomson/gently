import {appConfig} from '../config/app.config';
import type {LayerOverrides, LayerTokens, ThemeLayers} from './types';

/**
 * 层级（layer）解析：主题默认 → 皮肤覆盖 → 用户覆盖，最后再按外壳形态处理
 * 手机/迷你播放器的可读性约束。纯函数，便于测试。
 *
 * 当前层：
 * - canvas：应用底色（层级表保留，运行时不做表面混合）
 * - chrome：标题栏/侧栏/播放条等外壳
 * - content：卡片与页面内容表面
 * - overlay：菜单/浮层
 * - modal：Elevated 表面（宠物面板、计时浮层等）
 */

export interface LayerRuntimeOptions {
    mobile: boolean;
    mini: boolean;
    /** 主题配置文件里的默认层；用于判断“手机默认 35%”是否应生效 */
    defaults: ThemeLayers;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function clampOpacity(value: unknown): number | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    return Math.min(1, Math.max(0, value));
}

function clampBlur(value: unknown): number | undefined {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    return Math.min(appConfig.background.maxBlurPx, Math.max(0, value));
}

/** 归一化用户持久化的层级覆盖；坏数据直接丢弃（不伪造 0）。 */
export function normalizeLayerOverrides(input: unknown): LayerOverrides {
    if (!isRecord(input)) return {};
    const out: LayerOverrides = {};
    for (const [layer, value] of Object.entries(input)) {
        if (!isRecord(value)) continue;
        const patch: Partial<LayerTokens> = {};
        const opacity = clampOpacity(value.opacity);
        const blurPx = clampBlur(value.blurPx);
        if (opacity !== undefined) patch.opacity = opacity;
        if (blurPx !== undefined) patch.blurPx = blurPx;
        if (Object.keys(patch).length > 0) out[layer] = patch;
    }
    return out;
}

/** 合并覆盖到层集合上；不认识的层不会被凭空造出来。 */
export function mergeLayers(
    base: ThemeLayers,
    override?: LayerOverrides,
): ThemeLayers {
    if (!override) return base;
    const out: ThemeLayers = {};
    for (const [layer, tokens] of Object.entries(base)) {
        out[layer] = {...tokens, ...(override[layer] ?? {})};
    }
    return out;
}

/**
 * 运行时层级：把用户覆盖合到当前主题层上，并应用手机/迷你约束。
 *
 * 旧行为被保留：
 * - 手机默认把 chrome/content 内容表面压到 35%，显式调整后才在 50% 内使用；
 * - 迷你外壳所有表面至少 92% 不透明；
 * - 手机/迷你外壳不做毛玻璃（滚动时省 GPU，也避免字压色块）。
 */
export function resolveLayers(
    layers: ThemeLayers,
    overrides: LayerOverrides | undefined,
    options: LayerRuntimeOptions,
): ThemeLayers {
    const merged = mergeLayers(layers, overrides);
    const out: ThemeLayers = {};
    for (const [layer, tokens] of Object.entries(merged)) {
        let opacity = tokens.opacity;
        let blurPx = tokens.blurPx;
        if (options.mobile || options.mini) blurPx = 0;
        if (layer !== 'canvas') {
            if (options.mini) {
                opacity = Math.max(opacity, 0.92);
            } else if (options.mobile && (layer === 'chrome' || layer === 'content')) {
                const base = options.defaults[layer]?.opacity ?? tokens.opacity;
                const explicit =
                    overrides?.[layer]?.opacity !== undefined ||
                    tokens.opacity !== base;
                opacity = explicit ? Math.min(opacity, 0.5) : 0.35;
            }
        }
        out[layer] = {opacity, blurPx};
    }
    return out;
}

/** 带安全默认值的读取；缺层时回退到完全不透明、不虚化。 */
export function layerTokens(layers: ThemeLayers, layer: string): LayerTokens {
    return layers[layer] ?? {opacity: 1, blurPx: 0};
}
