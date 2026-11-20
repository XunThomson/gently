import React from "react";
import type {AxisSpec} from "./axis";
import type {RegionConfig} from "./types";
import {
    buildRegionStyle,
    clamp,
    configsSignature,
    DEFAULT_GAP,
    isFlexible,
} from "./utils";

// ============================== 类型 ==============================

/**
 * 一个区域（panel）的完整描述。
 *
 * 与 {@link RegionConfig} 的分工：
 * - `config`：可序列化的**行为 / 尺寸**元信息，用于 `configsSignature`
 *   做结构比较，判断「外部配置是否变化」；
 * - `content`：运行时的 React 节点。
 *
 * 两者拆开的好处是：内容因 state 变化而重建时（`content` 引用变化），
 * 不会干扰「配置是否变化」的判定，从而避免无谓地清空拖拽残留。
 */
export interface SplitRegion {
    /** 稳定标识，用于 React key / 回调键名 */
    key: string;
    config: RegionConfig;
    content: React.ReactNode;
}

/**
 * `SplitLayout` 的 props。
 *
 * 组件本身**不感知具体布局形态**（TMB / LMR）：所有与方向相关的差异
 * （排列方向、指针字段、尺寸字段、约束字段、光标、aria 朝向、class 前缀）
 * 都通过 `axis: AxisSpec` 注入。`regions` 的数组顺序即主轴顺序，
 * 例如 `VERTICAL_AXIS` 下为 top → main → bottom。
 */
export interface SplitLayoutProps {
    /** 方向描述符，决定排列方向、指针 / 尺寸字段、光标、aria 朝向等 */
    axis: AxisSpec;
    /**
     * 恰好三个区域，顺序即主轴顺序。
     *
     * 之所以用定长元组而非数组：既保证调用方总提供三段（缺失可用
     * `size: "hidden"` 占位），也让内部 `Idx = 0 | 1 | 2` 的下标访问
     * 在类型层面不会越界。
     */
    regions: [SplitRegion, SplitRegion, SplitRegion];
    /**
     * 分隔条厚度（px），同时也是相邻区域之间的视觉间隔。
     * - `0`：不渲染可拖拽分隔条（相当于禁用拖拽）；
     * - 省略时取 {@link DEFAULT_GAP}。
     */
    gap?: number;
    /**
     * 全局拖拽总开关；设为 `false` 时所有分隔条一律不可拖拽，
     * 区域级 {@link RegionConfig.resizable} 被忽略。
     * @default true
     */
    resizable?: boolean;
    /** 追加到顶层容器上的 class（与 `axis.layoutClass` 并列） */
    className?: string;
    /** 合并到顶层容器内联样式的额外样式，可覆盖默认的宽高 / flex 属性 */
    style?: React.CSSProperties;
    /**
     * 尺寸变化回调，按区域 `key` 返回三段尺寸（按 `axis.measure` 取整）。
     *
     * 触发时机：
     * - 容器或任一区域被 `ResizeObserver` 观测到尺寸变化；
     * - 拖拽导致 override 生效并引发重排后。
     *
     * 内部用 `requestAnimationFrame` 合并同一帧内的多次触发，并对
     * 最终尺寸串做去重，因此拿到的总是稳定后的值；内容 / 布局未变
     * 时不会重复回调。
     */
    onSizeChange?: (sizes: Record<string, number>) => void;
}

// ============================== 内部 ==============================

/**
 * 区域索引，固定为 `0 | 1 | 2`。
 *
 * 用元组下标类型而非裸 `number`，可在 `override`、`regionRefs`、
 * `measure()` 等处把越界访问挡在类型层。
 */
type Idx = 0 | 1 | 2;

/**
 * 一次拖拽会话的快照。
 *
 * 拖拽开始（pointerdown）时记录起点指针坐标和两侧区域的**实测尺寸**；
 * 之后每次 pointermove 都**基于快照**重算目标尺寸，而不是在上一次结果
 * 上累加——这样即使指针抖动也不会累积误差，且拖回起点能精确复原。
 */
interface DragState {
    /** 分隔条前一个区域（沿主轴顺序）的索引 */
    before: Idx;
    /** 分隔条后一个区域的索引 */
    after: Idx;
    /** pointerdown 时的指针坐标（沿主轴方向，即 `clientX` 或 `clientY`） */
    startPos: number;
    /** pointerdown 时 before 区域的尺寸 */
    startBefore: number;
    /** pointerdown 时 after 区域的尺寸 */
    startAfter: number;
}

/**
 * `SplitLayout` 的组件状态。
 *
 * 尺寸采用「base + override」策略：正常情况区域尺寸完全由 {@link RegionConfig}
 * （`flex` / `size`）和内容决定，只有被拖拽过的区域才会在 `override` 中
 * 存在一条显式像素值。当外部 `config` 的**结构签名**变化时
 * （见 {@link SplitLayout.componentDidUpdate}）会清空 `override`，
 * 让布局重新回到配置驱动。
 */
interface State {
    /** 用户拖拽产生的尺寸覆盖（按区域索引，仅记录被拖拽过的区域） */
    override: Partial<Record<Idx, number>>;
    /** 当前拖拽会话；为 `null` 表示未在拖拽 */
    dragging: DragState | null;
    /** 当前鼠标悬停的分隔条（以「后一个区域的索引」标识） */
    hovering: Idx | null;
}

// ============================== 组件 ==============================

/**
 * 通用的三区域分割布局组件。
 *
 * 设计要点：
 *
 * - **方向无关**：所有与方向相关的差异都被收拢到 `axis: AxisSpec`，
 *   组件本身通过 `VERTICAL_AXIS` / `HORIZONTAL_AXIS` 之类的描述符复用，
 *   不存在 `if (direction === "column")` 之类的分支。
 *
 * - **三区域固定，支持退化**：布局严格为
 *   「区域 - 分隔条 - 区域 - 分隔条 - 区域」。
 *   某个区域可配置为 `size: "hidden"`，此时该区域**不渲染**，与其相邻的
 *   分隔条也一并跳过，从而在视觉上退化为两段或单段布局。
 *
 * - **拖拽基于快照**：见 {@link DragState}；每次 move 都是「起点 + 位移」
 *   重算而非累加，保证指针回到起点时尺寸精确复原。
 *
 * - **尺寸上报去抖**：`onSizeChange` 由 `ResizeObserver` 触发，但会经
 *   rAF 合帧 + 尺寸串去重后才真正回调，避免布局抖动期间的密集调用。
 *
 * @example
 * // 纵向三段（Top / Middle / Bottom）
 * <SplitLayout
 *   axis={VERTICAL_AXIS}
 *   regions={[
 *     {key: "top",    config: {size: "fixed", value: 48}, content: <Header />},
 *     {key: "middle", config: {size: "auto"},             content: <Editor />},
 *     {key: "bottom", config: {size: "fixed", value: 200}, content: <Console />},
 *   ]}
 *   onSizeChange={(sizes) => console.log(sizes)}
 * />
 */
class SplitLayout extends React.Component<SplitLayoutProps, State> {
    state: State = {override: {}, dragging: null, hovering: null};

    /** 顶层 flex 容器，既作为 ResizeObserver 的观测目标，也用于 class 挂载 */
    private containerRef = React.createRef<HTMLDivElement>();

    /**
     * 三个区域 DOM 的 ref，按索引对齐 `props.regions`。
     * 保持定长元组以配合 `Idx` 做越界保护。
     */
    private regionRefs: [
        React.RefObject<HTMLDivElement | null>,
        React.RefObject<HTMLDivElement | null>,
        React.RefObject<HTMLDivElement | null>,
    ] = [React.createRef(), React.createRef(), React.createRef()];

    /** 观察容器与各区域尺寸变化；仅在设置了 `onSizeChange` 时才会创建 */
    private ro: ResizeObserver | null = null;

    /** 挂起中的 rAF 句柄，用于把同一帧内多次 ResizeObserver 回调合并为一次 emit */
    private rafId: number | null = null;

    /** 上一次 emit 出去的尺寸串，用于去重：内容 / 布局未变时避免重复回调 */
    private lastKey = "";

    // ---------- 生命周期 ----------

    componentDidMount() {
        // 监听 window 而非元素：拖拽过程中指针可能离开分隔条甚至离开组件，
        // 挂在 window 上才能持续收到 move / up，避免「松手后仍在拖拽」。
        window.addEventListener("pointermove", this.handlePointerMove);
        window.addEventListener("pointerup", this.handlePointerUp);
        window.addEventListener("pointercancel", this.handlePointerUp);
        this.attachObservers();
    }

    componentDidUpdate(prev: SplitLayoutProps) {
        // 新挂载的区域 / 容器需要重新 observe；observe 对同一元素幂等，可放心重入
        this.attachObservers();

        // 外部配置的**结构签名**变化（size / value / min / max）时，
        // 用户此前拖出的 override 已失去语义基础，清空它让布局回归配置驱动。
        // 仅比较 config 的签名而忽略 content，避免内容重渲导致误清空。
        const before = configsSignature(prev.regions.map((r) => r.config));
        const after = configsSignature(this.props.regions.map((r) => r.config));
        if (before !== after && Object.keys(this.state.override).length > 0) {
            this.setState({override: {}, dragging: null});
        }
    }

    componentWillUnmount() {
        window.removeEventListener("pointermove", this.handlePointerMove);
        window.removeEventListener("pointerup", this.handlePointerUp);
        window.removeEventListener("pointercancel", this.handlePointerUp);
        this.ro?.disconnect();
        this.ro = null;
        if (this.rafId != null) cancelAnimationFrame(this.rafId);
        // 卸载时若正处于拖拽，必须还原 body 光标 / user-select，否则会残留
        this.releaseDragUI();
    }

    // ---------- 尺寸观测 ----------

    /**
     * 把 `containerRef` 与三个 `regionRefs` 挂到 `ResizeObserver` 上。
     *
     * 之所以同时观察容器和区域：
     * - 容器尺寸变化 → 通常是父容器缩放（如窗口 resize），区域按 flex 重新分配；
     * - 区域尺寸变化 → 拖拽或内容导致的自身尺寸变化。
     *
     * `ResizeObserver.observe` 对同一元素幂等，因此可以每次
     * `componentDidUpdate` 都调用，无需额外维护「已观察集合」。
     */
    private attachObservers() {
        if (!this.props.onSizeChange || typeof ResizeObserver === "undefined") return;
        if (!this.ro) this.ro = new ResizeObserver(this.scheduleEmit);

        const els: (HTMLElement | null)[] = [
            this.containerRef.current,
            ...this.regionRefs.map((r) => r.current),
        ];
        // observe 对同一元素幂等
        els.forEach((el) => el && this.ro!.observe(el));
    }

    /**
     * 把 ResizeObserver 回调合并到下一帧。
     *
     * ResizeObserver 在一次布局中可能对多个元素连续回调，直接 emit 会
     * 造成多次重复计算与用户回调；用 rAF 合并后，每帧最多 emit 一次。
     */
    private scheduleEmit = () => {
        if (this.rafId != null) return;
        this.rafId = requestAnimationFrame(() => {
            this.rafId = null;
            this.emit();
        });
    };

    /**
     * 读取当前三区域尺寸，按 `key` 映射后回调 `onSizeChange`。
     *
     * 通过 `lastKey` 做「尺寸串」级去重：与上次完全相同则跳过，
     * 避免同一尺寸因 rAF 时序差异被重复上报。
     */
    private emit() {
        const sizes = this.measure();
        const key = sizes.join("|");
        if (key === this.lastKey) return;
        this.lastKey = key;

        const cb = this.props.onSizeChange;
        if (!cb) return;
        const map: Record<string, number> = {};
        this.props.regions.forEach((r, i) => {
            map[r.key] = sizes[i];
        });
        cb(map);
    }

    /**
     * 直接读取 DOM 的实际尺寸（字段由 `axis.measure` 决定）。
     *
     * `Math.round` 统一取整：`clientWidth/clientHeight` 理论上是整数，但
     * flex 在部分缩放比下可能读出小数，取整可避免抖动时的反复 change。
     * 未挂载的区域（`current` 为 null）读作 `0`，这样在 hidden 场景下
     * 上报的尺寸也保持稳定。
     */
    private measure(): [number, number, number] {
        const prop = this.props.axis.measure;
        const get = (i: Idx) => Math.round(this.regionRefs[i].current?.[prop] ?? 0);
        return [get(0), get(1), get(2)];
    }

    // ---------- 拖拽 ----------

    /**
     * 判断一对相邻区域之间的分隔条是否可拖拽。
     *
     * 满足以下**全部**条件才可拖拽：
     * 1. 全局 `resizable !== false`；
     * 2. 两侧区域的 `resizable !== false`；
     * 3. 两侧中至少一侧是弹性区域（{@link isFlexible}，即 `ratio` / `auto`）。
     *
     * 第 3 条的意义：若两侧都是固定尺寸（`fixed` / `hidden`），拖拽只会
     * 产生「加一减一」但总量固定、语义不明确的变化，因此直接禁止。
     */
    private canResize(before: Idx, after: Idx): boolean {
        if (this.props.resizable === false) return false;
        const a = this.props.regions[before].config;
        const b = this.props.regions[after].config;
        if (a.resizable === false || b.resizable === false) return false;
        return isFlexible(a) || isFlexible(b);
    }

    /**
     * 开始一次拖拽会话。
     *
     * 关键动作：
     * - `preventDefault`：阻止文本选中 / 原生拖拽；
     * - 快照当前指针坐标与两侧区域的**实测尺寸**，作为后续 move 计算基准；
     * - 挂上全局拖拽光标（见 {@link applyDragUI}）。
     */
    private startDrag = (e: React.PointerEvent, before: Idx, after: Idx) => {
        e.preventDefault();
        const sizes = this.measure();
        this.setState({
            dragging: {
                before,
                after,
                startPos: e[this.props.axis.pointer],
                startBefore: sizes[before],
                startAfter: sizes[after],
            },
        });
        this.applyDragUI();
    };

    /**
     * 拖拽中的指针移动处理。
     *
     * 计算思路：
     * 1. `total = startBefore + startAfter`：这一对区域的总尺寸在拖拽期间守恒；
     * 2. `lo / hi`：把两侧的 min / max 约束换算成 `before` 区域的目标区间：
     *    - 下限：`before` 自身的最小值，且 `after` 不能超过自身最大值；
     *    - 上限：`before` 自身的最大值，且 `after` 不能低于自身最小值；
     * 3. `next = clamp(startBefore + delta, lo, hi)`：**基于快照而非上次结果**，
     *    因此指针回到起点时能精确复原；
     * 4. `after` 尺寸由 `total - next` 反推，保证两侧之和严格守恒
     *    （避免小数误差累积）。
     *
     * 若 `lo > hi`（例如两侧 min 之和已超过 total），`clamp` 会以 `lo` 为准，
     * 布局在下一帧由 `ResizeObserver` 触发一次真实尺寸上报，调用方可据此感知。
     */
    private handlePointerMove = (e: PointerEvent) => {
        const {dragging, override} = this.state;
        if (!dragging) return;

        const {axis, regions} = this.props;
        const {before, after, startPos, startBefore, startAfter} = dragging;
        const total = startBefore + startAfter;

        const cb = regions[before].config;
        const ca = regions[after].config;

        const lo = Math.max(cb.min ?? 0, total - (ca.max ?? Number.POSITIVE_INFINITY));
        const hi = Math.min(cb.max ?? Number.POSITIVE_INFINITY, total - (ca.min ?? 0));

        const delta = (e[axis.pointer] as number) - startPos;
        const next = clamp(startBefore + delta, lo, hi);

        this.setState({
            override: {...override, [before]: next, [after]: total - next},
        });
    };

    /**
     * 结束拖拽（`pointerup` / `pointercancel` 共用）。
     *
     * 注意：**保留 `override`**——拖拽结果是「用户意图」，需要在后续渲染
     * 中持续生效；这里仅清理拖拽会话本身与全局 UI 副作用。
     * 只有外部配置结构变化时，`componentDidUpdate` 才会清空 override。
     */
    private handlePointerUp = () => {
        if (!this.state.dragging) return;
        this.releaseDragUI();
        this.setState({dragging: null});
    };

    /**
     * 拖拽开始时挂上全局副作用：
     * - 在 `body` 上设置光标，保证指针移出分隔条后视觉仍是拖拽态；
     * - 禁用文本选中，避免拖拽过程中的意外选词。
     */
    private applyDragUI() {
        document.body.style.cursor = this.props.axis.cursor;
        document.body.style.userSelect = "none";
    }

    /** 恢复 {@link applyDragUI} 设置的全局副作用 */
    private releaseDragUI() {
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
    }

    // ---------- 渲染 ----------

    render() {
        const {axis, regions, gap = DEFAULT_GAP, className, style} = this.props;
        const {dragging, hovering, override} = this.state;

        // 先过滤出可见区域，再在其间插入分隔条：
        // - hidden 区域不渲染；
        // - 与其相邻的分隔条也自然被「跳过」（因为它依赖两个相邻可见区域）。
        const visible = ([0, 1, 2] as Idx[]).filter(
            (i) => regions[i].config.size !== "hidden",
        );

        const children: React.ReactNode[] = [];

        visible.forEach((idx, order) => {
            // 每个「非首个可见区域」前面插入一条分隔条，
            // 对应 (上一可见区域, 当前可见区域) 这一对。
            if (order > 0) {
                const beforeIdx = visible[order - 1];
                const afterIdx = idx;
                // 用「后一个区域的 key」作为分隔条标识：
                // 区域可见性可能变化，但「哪个区域的前置分隔条」是稳定的。
                const dividerKey = regions[afterIdx].key;

                const resizable = gap > 0 && this.canResize(beforeIdx, afterIdx);
                // 拖拽中 / 悬停时用 afterIdx 命中同一条分隔条
                const active = dragging?.after === afterIdx || hovering === afterIdx;

                children.push(
                    <div
                        key={`divider-${dividerKey}`}
                        role="separator"
                        aria-orientation={axis.ariaOrientation}
                        className={`${axis.regionClassPrefix}divider ${axis.regionClassPrefix}divider--${dividerKey}`}
                        style={{
                            // 用 flex-basis 固定厚度，不参与伸缩
                            flex: `0 0 ${gap}px`,
                            cursor: resizable ? axis.cursor : "default",
                            // 不可拖拽时透明——既是视觉提示，也让命中区仍然存在，
                            // 但配合 pointer 事件的下发条件可避免误交互
                            backgroundColor: resizable ? (active ? "#999" : "#e0e0e0") : "transparent",
                            transition: "background-color 0.15s",
                            userSelect: "none",
                            // 阻止触屏滚动 / 缩放手势抢占拖拽
                            touchAction: "none",
                        }}
                        onPointerDown={
                            resizable ? (e) => this.startDrag(e, beforeIdx, afterIdx) : undefined
                        }
                        onPointerEnter={
                            resizable ? () => this.setState({hovering: afterIdx}) : undefined
                        }
                        // leave 无论是否 resizable 都要清空，防止状态残留
                        onPointerLeave={() => this.setState({hovering: null})}
                    />,
                );
            }

            const region = regions[idx];
            // 区域 class = 前缀 + key（如 tmb-layout__top）+ 用户自定义 className
            const regionClassName =
                `${axis.regionClassPrefix}${region.key}` +
                (region.config.className ? ` ${region.config.className}` : "");

            children.push(
                <div
                    key={region.key}
                    ref={this.regionRefs[idx]}
                    className={regionClassName}
                    style={{
                        // buildRegionStyle 产出「由 config 决定」的基础样式：
                        // flex / size / min / max / overflow 等方向相关字段都由 axis 翻译。
                        // override[idx] 存在时会在其中把 flex 覆盖为拖拽产生的像素值。
                        ...buildRegionStyle(axis, region.config, override[idx]),
                        // 用户自定义 style 优先级最高，允许最终覆盖
                        ...region.config.style,
                    }}
                >
                    {region.content}
                </div>,
            );
        });

        return (
            <div
                ref={this.containerRef}
                className={[axis.layoutClass, className].filter(Boolean).join(" ")}
                style={{
                    // 容器方向完全由 axis 决定；宽高 100% 让组件默认填满父容器
                    display: "flex",
                    flexDirection: axis.direction,
                    width: "100%",
                    height: "100%",
                    // 用户 style 放在最后，允许自定义覆盖
                    ...style,
                }}
            >
                {children}
            </div>
        );
    }
}

export default SplitLayout;