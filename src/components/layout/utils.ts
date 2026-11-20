import type React from "react";
import type { AxisSpec } from "./axis";
import type { RegionConfig } from "./types";

/**
 * 默认分隔条尺寸（px），同时也是相邻区域之间的视觉间隔。
 *
 * 之所以设为一个「肉眼可见但又不喧宾夺主」的 6px：
 * - 不小于指针可稳定命中的最小宽度，保证可拖拽；
 * - 又足够窄，不至于在三区域布局里挤占过多可视空间。
 *
 * 可通过 `LayoutConfigBase.gap` 覆盖；`gap = 0` 时不会渲染分隔条。
 */
export const DEFAULT_GAP = 6;

/**
 * 「隐藏区域」的标准配置。
 *
 * 用于在调用侧省略某个可选区域（如 `top` / `bottom` / `left` / `right`）
 * 时，提供一个语义明确的默认值，避免到处写 `{ size: "hidden" }`。
 *
 * 在 `buildRegionStyle` 中，`size === "hidden"` 会优先于任何 override
 * 直接输出 `display: "none"`——也就是说，无论之前是否被拖拽过，
 * 一旦置为 hidden，就不会被残留的像素值「顶」出来。
 */
export const HIDDEN_REGION: RegionConfig = { size: "hidden" };

/**
 * 把 `v` 钳制到闭区间 `[lo, hi]`。
 *
 * 用于拖拽计算：把「起点尺寸 + 位移」得到的候选值收敛到 min / max
 * 约束换算出的合法区间内。之所以在 utils 里单独抽出，而不是内联
 * `Math.max(lo, Math.min(hi, v))`，是为了让拖拽逻辑的意图在调用处
 * 一眼可见，并且保证全项目对「钳制」的语义一致（含端点）。
 *
 * @param v  待钳制的数值
 * @param lo 下界（含）
 * @param hi 上界（含）
 * @returns  落在 `[lo, hi]` 内的值；若 `lo > hi`，以 `lo` 为准
 *           （`Math.max(lo, Math.min(hi, v))` 的自然结果）
 */
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * 判断一个区域是否为「弹性」区域，即其尺寸是否可以被相邻分隔条的拖拽所改变。
 *
 * 语义上的可压缩性：
 * - `ratio`：按权重分配剩余空间，天然可增可减；
 * - `auto`：由内容或 flex 上下文决定，本身也是弹性的；
 * - `fixed`：尺寸由 `value` 明确指定，不应被拖拽改动；
 * - `hidden`：不参与布局，自然也不可拖拽。
 *
 * 因此只有 `ratio` / `auto` 返回 `true`。这个判定被
 * `SplitLayout.canResize` 用作「一对相邻区域之间是否允许拖拽」的必要条件之一：
 * 若两侧都不是弹性区域，拖拽只会产生语义不明的等量互换，直接禁止。
 *
 * @param c 区域配置
 */
export const isFlexible = (c: RegionConfig) => c.size === "ratio" || c.size === "auto";

/**
 * 生成一组区域配置的「结构签名」，用于检测**需要丢弃拖拽残留**的配置变化。
 *
 * 背景：`SplitLayout` 采用「base + override」策略，被拖拽过的区域会在
 * 组件状态里保留一条显式的像素值。当外部配置（尺寸模式、取值、约束）
 * 变化时，这条像素值就失去了语义基础，必须清空，让布局重新回到
 * 配置驱动。相反，若只是 `scroll` / `resizable` / `className` / `style`
 * 之类**不影响尺寸分配**的字段变化，则不必清空 override，避免拖拽结果
 * 被无谓地重置。
 *
 * 因此签名仅包含以下字段，其余一律忽略：
 * - `size`：尺寸模式；
 * - `value`：fixed 的像素值 / ratio 的权重；
 * - `min` / `max`：拖拽的边界约束。
 *
 * 为兼容可选区域（`top` / `bottom` / `left` / `right` 可以为 `undefined`），
 * 传入项允许是 `undefined`，此时用 `"-"` 占位，使不同位置的缺失状态
 * 仍能被签名区分开（例如仅 `bottom` 从有变无，签名也会变化）。
 *
 * 各字段用 `:` 分隔、各项用 `|` 分隔，未定义值统一写成空串，保证
 * 任意配置组合都能映射到稳定且可比较的字符串。
 *
 * @param configs 按主轴顺序排列的区域配置数组（允许含 `undefined`）
 * @returns       可直接用 `===` 比较的结构签名
 *
 * @example
 * configsSignature([{ size: "fixed", value: 100 }, HIDDEN_REGION])
 * // "fixed:100::|-"（简化示意，末尾项即 hidden 的固定签名）
 */
export function configsSignature(configs: readonly (RegionConfig | undefined)[]): string {
    return configs
        .map((c) => (c ? `${c.size}:${c.value ?? ""}:${c.min ?? ""}:${c.max ?? ""}` : "-"))
        .join("|");
}

/**
 * 根据**轴方向 + 区域配置 + 拖拽覆盖**，产出一个区域的内联 flex 样式。
 *
 * 这是整套布局里唯一把「方向相关字段」和「区域配置」结合在一起翻译成
 * CSS 的地方；`SplitLayout` 渲染区域时直接展开该返回值，再叠加用户的
 * `config.style` 作为最高优先级。
 *
 * ## 优先级（从高到低）
 *
 * 1. **`hidden`**：置为 `display: "none"` 并立刻返回，**即使存在 override**。
 *    这样能避免「先被拖拽、后改为 hidden」时残留的像素值把隐藏区域
 *    重新顶出来。同时 `display: none` 也会让 flex 尺寸相关属性失效。
 * 2. **`override`**：存在时以 `flex: "0 0 {override}px"` 定死为该像素值，
 *    代表用户拖拽的当前结果。
 * 3. **`config.size` 分支**：
 *    - `fixed` → `0 0 {value}px`（不伸不缩，固定像素）；
 *    - `auto`  → `0 0 auto`（由内容决定，不伸不缩）；
 *    - `ratio` → `{value} 1 0%`（按权重分配剩余空间，`value` 缺省为 1）。
 *
 * ## 始终附带的约束与溢出
 *
 * - `min` / `max`：若存在，分别写入 `axis.minProp` / `axis.maxProp`
 *   （即横向写 `minWidth` / `maxWidth`，纵向写 `minHeight` / `maxHeight`）。
 *   在**三种分支下都会附加**，因此即使 override 生效，也不会突破配置的约束。
 * - `overflow`：`scroll === false` 时为 `"visible"`，否则（默认）为 `"auto"`。
 *   即默认内容溢出时滚动，除非显式关闭。
 *
 * ## 为什么 override 用 `flex: "0 0 {n}px"` 而不用 `width/height`？
 *
 * 统一走 flex 的 basis/grow/shrink 三件套，可以避免方向相关的两套尺寸
 * 写法（`width` vs `height`）在组件里分叉；同时在 `flex-direction` 下
 * `flex` 属性对主轴尺寸的语义是稳定的，不受书写模式影响。
 *
 * @param axis     方向描述符，提供 `minProp` / `maxProp` 等方向相关字段名
 * @param config   该区域的配置（尺寸模式、约束、滚动）
 * @param override 拖拽产生的像素覆盖；`undefined` 表示未拖拽过
 * @returns        可直接用于区域 `style` 的样式对象（用户样式需在调用处后置覆盖）
 */
export function buildRegionStyle(
    axis: AxisSpec,
    config: RegionConfig,
    override: number | undefined,
): React.CSSProperties {
    const style: Record<string, unknown> = {
        overflow: config.scroll === false ? "visible" : "auto",
    };
    if (config.min != null) style[axis.minProp] = config.min;
    if (config.max != null) style[axis.maxProp] = config.max;

    // hidden 优先，避免残留 override 把隐藏区域顶出来
    if (config.size === "hidden") {
        style.display = "none";
        return style as React.CSSProperties;
    }
    if (override != null) {
        style.flex = `0 0 ${override}px`;
        return style as React.CSSProperties;
    }

    switch (config.size) {
        case "fixed":
            style.flex = `0 0 ${config.value ?? 0}px`;
            break;
        case "auto":
            style.flex = "0 0 auto";
            break;
        case "ratio":
            style.flex = `${config.value ?? 1} 1 0%`;
            break;
    }
    return style as React.CSSProperties;
}