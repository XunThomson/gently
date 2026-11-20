/**
 * 描述「一条分割轴」上所有与方向相关的差异。
 *
 * 基类只依赖这份描述符，而不关心具体的布局形态（TMB 或 LMR），
 * 从而把「方向相关」的逻辑全部收敛到一个配置对象里，避免在基类中
 * 散落 `if (direction === "column")` 之类的分支。
 *
 * 一条分割轴由以下两个维度共同确定：
 * - **主轴方向**：区域是纵向排列（`column`）还是横向排列（`row`）；
 * - **指针 / 测量 / 约束 / 样式**：随主轴方向联动变化的那些字段。
 *
 * 约定：`direction` 表示区域的排列方向，而 `ariaOrientation` 表示
 * 分隔条自身的朝向，二者恰好相反（纵向排列的区域之间是一条横向分隔条）。
 *
 * @example
 * // 纵向排列（Top / Middle / Bottom）：沿 Y 轴分割
 * const axis = VERTICAL_AXIS;
 * const y = event[axis.pointer];         // clientY
 * const size = el[axis.measure];         // clientHeight
 *
 * @example
 * // 横向排列（Left / Middle / Right）：沿 X 轴分割
 * const axis = HORIZONTAL_AXIS;
 * const x = event[axis.pointer];         // clientX
 * const size = el[axis.measure];         // clientWidth
 */
export interface AxisSpec {
    /**
     * 主轴方向，即区域的排列方向。
     * - `"column"`：区域自上而下堆叠，分割轴沿 Y 轴；
     * - `"row"`：区域自左而右排列，分割轴沿 X 轴。
     */
    direction: "column" | "row";

    /**
     * 从 `PointerEvent` 上读取坐标的字段名。
     * 纵向排列时取 `clientY`，横向排列时取 `clientX`。
     */
    pointer: "clientX" | "clientY";

    /**
     * 从 `HTMLDivElement` 上读取尺寸的字段名。
     * 纵向排列时取 `clientHeight`，横向排列时取 `clientWidth`。
     * 用于在拖拽开始 / 过程中获取区域的实时尺寸作为基准。
     */
    measure: "clientWidth" | "clientHeight";

    /**
     * 区域内联样式里的最小尺寸约束属性名。
     * 纵向排列时写 `minHeight`，横向排列时写 `minWidth`。
     */
    minProp: "minWidth" | "minHeight";

    /**
     * 区域内联样式里的最大尺寸约束属性名。
     * 纵向排列时写 `maxHeight`，横向排列时写 `maxWidth`。
     */
    maxProp: "maxWidth" | "maxHeight";

    /**
     * 拖拽过程中挂到 `document.body` 上的光标样式。
     * 纵向排列时为 `row-resize`，横向排列时为 `col-resize`。
     * 目的是在指针离开分隔条后仍能保持一致的拖拽视觉反馈。
     */
    cursor: "col-resize" | "row-resize";

    /**
     * 分隔条上的 `aria-orientation` 取值，用于无障碍辅助。
     * 注意它与区域排列方向**相反**：
     * - 区域纵向排列（`column`）→ 分隔条为 `horizontal`；
     * - 区域横向排列（`row`）→ 分隔条为 `vertical`。
     */
    ariaOrientation: "vertical" | "horizontal";

    /**
     * 顶层容器的 class 名。
     * 用于区分不同布局形态（如 `tmb-layout` / `lmr-layout`），
     * 主要服务于样式隔离与调试定位。
     */
    layoutClass: string;

    /**
     * 区域与分隔条的 class 前缀。
     * 实际的 class 由此前缀拼接具体区域名得到，例如
     * `tmb-layout__top`、`tmb-layout__splitter`。
     */
    regionClassPrefix: string;
}

/**
 * 纵向排列布局（Top / Middle / Bottom，简称 TMB）的轴描述符。
 *
 * 区域自上而下堆叠，分割轴为**水平方向**：
 * - 指针坐标取自 `clientY`；
 * - 尺寸取自 `clientHeight`；
 * - 约束作用于 `minHeight` / `maxHeight`；
 * - 拖拽光标为 `row-resize`（上下箭头）；
 * - 分隔条 `aria-orientation="horizontal"`。
 */
export const VERTICAL_AXIS: AxisSpec = {
    direction: "column",
    pointer: "clientY",
    measure: "clientHeight",
    minProp: "minHeight",
    maxProp: "maxHeight",
    cursor: "row-resize",
    ariaOrientation: "horizontal",
    layoutClass: "tmb-layout",
    regionClassPrefix: "tmb-layout__",
};

/**
 * 横向排列布局（Left / Middle / Right，简称 LMR）的轴描述符。
 *
 * 区域自左而右排列，分割轴为**垂直方向**：
 * - 指针坐标取自 `clientX`；
 * - 尺寸取自 `clientWidth`；
 * - 约束作用于 `minWidth` / `maxWidth`；
 * - 拖拽光标为 `col-resize`（左右箭头）；
 * - 分隔条 `aria-orientation="vertical"`。
 */
export const HORIZONTAL_AXIS: AxisSpec = {
    direction: "row",
    pointer: "clientX",
    measure: "clientWidth",
    minProp: "minWidth",
    maxProp: "maxWidth",
    cursor: "col-resize",
    ariaOrientation: "vertical",
    layoutClass: "lmr-layout",
    regionClassPrefix: "lmr-layout__",
};