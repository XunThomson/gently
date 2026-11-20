import type React from "react";

/**
 * 区域的尺寸模式，决定该区域在主轴上如何获取尺寸。
 *
 * 四种模式按两个维度划分：
 *
 * - **是否参与布局**：`"hidden"` 不渲染，相邻分隔条也随之省略；
 *   `"fixed"` / `"auto"` / `"ratio"` 都会渲染并参与主轴尺寸分配。
 *
 * - **尺寸如何确定**：
 *   - `"fixed"`：像素绝对值（取 `value`），不随容器变化；
 *   - `"auto"`：由内容撑开（等价 `flex: 0 0 auto`）；
 *   - `"ratio"`：按权重参与剩余空间分配（`flex: {value} 1 0%`）。
 *
 * 任何非 `hidden` 模式在最终生效时都会被裁剪到 `[min, max]` 区间
 * （拖拽、flex 分配、内容撑开都遵循此约束，由 `buildRegionStyle` 写入
 * 对应的 `minWidth/height` / `maxWidth/height`）。
 */
export type SizeMode = "hidden" | "fixed" | "auto" | "ratio";

/**
 * 单个区域的完整配置。
 *
 * 同一份 `RegionConfig` 在 TMB / LMR 两种布局下通用：布局方向由
 * 外层包装组件（`TMBLayout` / `LMRLayout`）通过 `AxisSpec` 决定，
 * 区域本身不感知方向。所有与方向相关的字段（`minWidth` vs `minHeight`、
 * `clientWidth` vs `clientHeight` 等）都由 `buildRegionStyle` 依据
 * `AxisSpec` 翻译，配置层保持方向无关。
 */
export interface RegionConfig {
    /** 尺寸模式，决定 `value` 的解释方式与区域是否参与布局 */
    size: SizeMode;

    /**
     * 尺寸数值，仅在 `size` 为 `fixed` 或 `ratio` 时有效：
     * - `fixed`：像素值（如 `200` 表示 200px）；
     * - `ratio`：正整数或正小数权重（如 `2` 表示 `2` 份，多个 ratio
     *   区域按权重瓜分剩余空间）。
     *
     * `auto` / `hidden` 下该字段被忽略；`ratio` 省略时按 `1` 处理，
     * `fixed` 省略时按 `0` 处理。
     */
    value?: number;

    /**
     * 尺寸下限（像素，含端点）。
     * 拖拽、flex 分配、内容撑开的结果都会不小于此值。
     * 省略时视为 `0`（不设下限）。
     */
    min?: number;

    /**
     * 尺寸上限（像素，含端点）。
     * 拖拽、flex 分配、内容撑开的结果都不会超过此值。
     * 省略时视为无穷大（不设上限）。
     *
     * 若与 `size: "fixed"` 的 `value` 冲突（例如 `value: 300, max: 200`），
     * 以 `max` 为准——最终会 clamp 到 200。
     */
    max?: number;

    /**
     * 内容溢出该区域时是否滚动。
     * - `true`（默认）：`overflow: auto`，超出部分出现滚动条；
     * - `false`：`overflow: visible`，超出部分不被裁剪也不出现滚动条。
     *   适合希望子元素溢出到相邻区域（如浮动菜单、tooltip）的场景。
     *
     * 注意：仅控制区域**内部**内容的溢出行为，不影响区域自身的尺寸计算，
     * 也不影响 `<SplitLayout>` 对相邻分隔条的布局。
     */
    scroll?: boolean;

    /**
     * 本区域两侧的相邻分隔条是否可拖拽。
     *
     * 可与全局开关叠加，形成三层判定（从高到低）：
     * 1. `LayoutConfigBase.resizable === false` → 全部禁止，本字段被忽略；
     * 2. 本区域或**对侧区域**任一 `resizable === false` → 该分隔条禁止；
     * 3. 本区域与对侧都不是弹性区域（`isFlexible` 为 false） → 禁止。
     *
     * 也就是：`resizable: false` 表达的是「不希望被拖拽改变尺寸」的意愿，
     * 该意愿会同时作用到本区域左右（上下）两条分隔条。
     *
     * 默认 `true`。`gap = 0` 时因不渲染分隔条而天然禁用拖拽。
     */
    resizable?: boolean;

    /** 追加到区域 DOM 上的 class，便于定制外观（会追加到轴前缀生成的 class 之后） */
    className?: string;

    /**
     * 追加到区域 DOM 上的内联样式，优先级最高：
     * 由 `size` / `override` / `min` / `max` / `scroll` 推导出的样式
     * 会被这里的同名属性覆盖。
     *
     * 适合做背景、边框、padding 之类的视觉定制，**不建议**用它覆盖
     * `flex` / `min*` / `max*` / `display` 等布局字段——那会绕过组件的
     * 尺寸计算与拖拽逻辑，导致行为不一致。
     */
    style?: React.CSSProperties;
}

/**
 * TMB / LMR 两种布局共享的顶层配置。
 */
export interface LayoutConfigBase {
    /**
     * 分隔条厚度（像素），同时也是相邻区域之间的视觉间隔。
     *
     * - `0`：视觉上无间隔，**且不会渲染可拖拽的分隔条**（等价禁用拖拽）；
     * - 默认由 `DEFAULT_GAP`（6px）提供。
     *
     * 该值既参与布局（作为分隔条的 `flex-basis`），也参与相邻区域之间
     * 拖拽的尺寸守恒（两侧区域尺寸之和不受 `gap` 影响）。
     */
    gap?: number;

    /**
     * 顶层拖拽总开关。
     * - `true`（默认）：由各区域 `resizable` 与「两侧是否有弹性区域」
     *   进一步决定每条分隔条是否可拖拽；
     * - `false`：所有分隔条一律不可拖拽，区域级 `resizable` 被忽略。
     *
     * 适合"预览态"或只读场景使用：可以整体禁用交互，而无需逐个改区域配置。
     */
    resizable?: boolean;
}

/**
 * 纵向三段布局（Top / Main / Bottom，简称 TMB）的配置。
 *
 * 区域在主轴上**自上而下**排列，对应 `VERTICAL_AXIS`：
 * 指针字段为 `clientY`、尺寸字段为 `clientHeight`、约束字段为
 * `minHeight/maxHeight`、分隔条光标为 `row-resize`。
 *
 * `main` 是必填的中段；`top` / `bottom` 可选。**省略某个可选区域等价于
 * 将其设为 `HIDDEN_REGION`**：该区域不渲染，相邻分隔条也随之省略，
 * 布局退化为两段或单段形态。
 *
 * 区域顺序即内部 `SplitLayout.regions` 的顺序：`[top, main, bottom]`
 * （hidden 的仍以占位形式存在，由 `SplitLayout` 内部过滤）。
 *
 * @example
 * // 上方固定 48px、中段自适应、下方 200px 且允许在 100~400 内被拖拽
 * const config: TMBLayoutConfig = {
 *   top:    { size: "fixed", value: 48 },
 *   main:   { size: "auto" },
 *   bottom: { size: "fixed", value: 200, min: 100, max: 400 },
 * };
 */
export interface TMBLayoutConfig extends LayoutConfigBase {
    /** 顶部区域配置；省略等价于 `{ size: "hidden" }`（不渲染） */
    top?: RegionConfig;
    /** 中段区域配置（必填） */
    main: RegionConfig;
    /** 底部区域配置；省略等价于 `{ size: "hidden" }`（不渲染） */
    bottom?: RegionConfig;
}

/**
 * 横向三段布局（Left / Main / Right，简称 LMR）的配置。
 *
 * 区域在主轴上**自左而右**排列，对应 `HORIZONTAL_AXIS`：
 * 指针字段为 `clientX`、尺寸字段为 `clientWidth`、约束字段为
 * `minWidth/maxWidth`、分隔条光标为 `col-resize`。
 *
 * `main` 是必填的中段；`left` / `right` 可选。**省略某个可选区域等价于
 * 将其设为 `HIDDEN_REGION`**：该区域不渲染，相邻分隔条也随之省略，
 * 布局退化为两段或单段形态。
 *
 * 区域顺序即内部 `SplitLayout.regions` 的顺序：`[left, main, right]`
 * （hidden 的仍以占位形式存在，由 `SplitLayout` 内部过滤）。
 *
 * @example
 * // 左栏按权重 1 占位、中段自适应、右栏按权重 2 占位
 * const config: LMRLayoutConfig = {
 *   left:  { size: "ratio", value: 1, min: 160 },
 *   main:  { size: "auto" },
 *   right: { size: "ratio", value: 2, min: 200 },
 * };
 */
export interface LMRLayoutConfig extends LayoutConfigBase {
    /** 左栏配置；省略等价于 `{ size: "hidden" }`（不渲染） */
    left?: RegionConfig;
    /** 中段配置（必填） */
    main: RegionConfig;
    /** 右栏配置；省略等价于 `{ size: "hidden" }`（不渲染） */
    right?: RegionConfig;
}

/**
 * `TMBLayout` 组件的 props。
 *
 * ## 职责分层
 *
 * - `config` 承载**行为与尺寸**（`TMBLayoutConfig`），可序列化，
 *   也便于外部对 `config` 做签名比较以决定是否重置布局；
 * - `top` / `main` / `bottom` 承载**内容**（`ReactNode`）。
 *
 * 两者在字段名上一一对应：`config.top` ↔ `top`、`config.main` ↔ `main`、
 * `config.bottom` ↔ `bottom`，约定成对提供。`config.top` 省略（等价 hidden）
 * 时，即使传了 `top` 内容也会被忽略；反之 `top` 省略时对应区域会空着
 * （若 `config.top` 仍参与布局，则保留其占用的尺寸空间）。
 *
 * ## 内部适配
 *
 * `TMBLayout` 会把这组内容 + 配置翻译为 `SplitLayout` 的 `regions`
 * （按 `[top, main, bottom]` 顺序，缺失的以 `HIDDEN_REGION` 占位），
 * 并注入 `VERTICAL_AXIS`、`gap`、`resizable`，最后把 `onHeightChange`
 * 适配为 `SplitLayout` 的 `onSizeChange`。
 */
export interface TMBLayoutProps {
    /** 布局与尺寸配置；`main` 必填 */
    config: TMBLayoutConfig;

    /** 顶部区域内容（与 `config.top` 配对；`config.top` 为 hidden 时忽略） */
    top?: React.ReactNode;
    /** 中段内容（必填，与 `config.main` 配对） */
    main: React.ReactNode;
    /** 底部区域内容（与 `config.bottom` 配对；`config.bottom` 为 hidden 时忽略） */
    bottom?: React.ReactNode;

    /** 追加到顶层容器上的 class（与 `VERTICAL_AXIS.layoutClass` 并列） */
    className?: string;
    /** 追加到顶层容器的内联样式，可覆盖默认的宽高与 flex 相关样式 */
    style?: React.CSSProperties;

    /**
     * 三区域高度变化回调（单位：像素，已取整）。
     *
     * 与 `SplitLayout.onSizeChange` 的差异：
     * - `onSizeChange` 返回 `Record<string, number>`，键为区域 `key`，
     *   形状随 regions 变化；
     * - 本回调返回**语义化**的固定形状 `{ top, main, bottom }`，调用方
     *   无需关心内部 key 命名。
     *
     * 返回对象**始终包含全部三个键**；被配置为 `hidden`（未渲染）的区域
     * 对应值为 `0`。触发时机与 `onSizeChange` 一致——由 `ResizeObserver`
     * 驱动，内部已做 rAF 合帧与尺寸串去重，因此拿到的总是稳定后的值。
     */
    onHeightChange?: (heights: { top: number; main: number; bottom: number }) => void;
}

/**
 * `LMRLayout` 组件的 props。
 *
 * 职责分层、成对约定、内部适配与 {@link TMBLayoutProps} 完全对称，
 * 差异仅在于：
 * - 配置类型为 `LMRLayoutConfig`（`left` / `main` / `right`）；
 * - 注入的轴为 `HORIZONTAL_AXIS`（`direction: "row"`、`clientX`、
 *   `clientWidth`、`minWidth/maxWidth`、`col-resize`）；
 * - 尺寸回调为 `onWidthChange`（单位：宽度）。
 *
 * 字段对应关系：`config.left` ↔ `left`、`config.main` ↔ `main`、
 * `config.right` ↔ `right`，约定成对提供。`config.left` / `config.right`
 * 省略时，对应区域按 `HIDDEN_REGION` 处理。
 */
export interface LMRLayoutProps {
    /** 布局与尺寸配置；`main` 必填 */
    config: LMRLayoutConfig;

    /** 左栏内容（与 `config.left` 配对；`config.left` 为 hidden 时忽略） */
    left?: React.ReactNode;
    /** 中段内容（必填，与 `config.main` 配对） */
    main: React.ReactNode;
    /** 右栏内容（与 `config.right` 配对；`config.right` 为 hidden 时忽略） */
    right?: React.ReactNode;

    /** 追加到顶层容器上的 class（与 `HORIZONTAL_AXIS.layoutClass` 并列） */
    className?: string;
    /** 追加到顶层容器的内联样式，可覆盖默认的宽高与 flex 相关样式 */
    style?: React.CSSProperties;

    /**
     * 三区域宽度变化回调（单位：像素，已取整）。
     *
     * 行为与 {@link TMBLayoutProps.onHeightChange} 对称：返回固定的
     * `{ left, main, right }` 形状，**始终包含全部三个键**；被配置为
     * `hidden`（未渲染）的区域对应值为 `0`。触发时机由 `ResizeObserver`
     * 驱动，内部已完成 rAF 合帧与去重。
     */
    onWidthChange?: (widths: { left: number; main: number; right: number }) => void;
}