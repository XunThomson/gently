/**
 * @file SegmentedHeader：分区式头部布局组件
 *
 * 演进自 `EditHeader`（原三路 leftNode / mainNode / rightNode 的固定 API），
 * 改为「传入几个节点就渲染几个分区」的通用分段布局：
 *
 * - 传 `segments` 数组：数组长度即分区数；
 * - 或直接用 children：children 的个数即分区数；
 * - 两者都不传：默认渲染 3 个空分区，保留经典「左 / 中 / 右」骨架。
 *
 * 设计约束：
 * - 分区默认等分（flex: 1 1 0），需要不等分时通过 `segmentFlex` 或
 *   `segmentClassName` 覆盖；
 * - 根容器与分区容器的布局职责（display/alignItems/height/gap）由组件内联
 *   给出，业务样式（背景、边框、对齐方式等）由外部 CSS 模块补充，避免组件
 *   过度预设视觉。
 *
 * @example 三栏（默认）
 * <SegmentedHeader>
 *   <Logo />
 *   <Title />
 *   <Actions />
 * </SegmentedHeader>
 *
 * @example 两栏
 * <SegmentedHeader>
 *   <Title />
 *   <Actions />
 * </SegmentedHeader>
 *
 * @example 显式数组 + 中间分区更宽
 * <SegmentedHeader
 *   segments={[<Logo key="l" />, <Title key="t" />, <Actions key="a" />]}
 *   segmentFlex={[1, 2, 1]}
 * />
 *
 * 依赖样式：`segmented-header.module.css` 需至少定义 `.root` 与 `.segment`，
 * 建议内容见文件末尾注释。
 */

import {Children, type CSSProperties, isValidElement, type ReactNode} from 'react';
import styles from './SegmentedHeader.module.css';

export interface SegmentedHeaderProps {
    /**
     * 分区节点数组，数组长度即分区数。
     * 优先级高于 `children`；空数组视为未提供。
     */
    segments?: ReactNode[];

    /**
     * 快捷写法：children 的个数即分区数。
     * 与 `segments` 都不传时，默认渲染 3 个空分区。
     */
    children?: ReactNode;

    /** 根容器附加类名 */
    className?: string;

    /**
     * 分区附加类名。
     * - 传字符串：作用于所有分区；
     * - 传数组：按索引作用于对应分区（长度可少于分区数）。
     */
    segmentClassName?: string | Array<string | undefined>;

    /** 头部高度，数字按 px 处理，默认 46（与既有工具栏高度一致） */
    height?: number | string;

    /** 分区之间的间距，数字按 px 处理，默认 0 */
    gap?: number | string;

    /**
     * 分区 flex-grow 权重。
     * - 传数字：作用于所有分区；
     * - 传数组：按索引指定；
     * - 默认 `1`，配合 `flex-basis: 0` 即等分。
     */
    segmentFlex?: number | number[];
}

/** 未传入任何节点时的默认分区数（保留原三栏结构） */
const DEFAULT_SEGMENT_COUNT = 3;

/** 合并类名，过滤假值，避免 className 出现多余空格 */
function cx(...values: Array<string | undefined | false>): string {
    return values.filter(Boolean).join(' ');
}

/** 数字按 px 处理，字符串原样透传；undefined 保持 undefined 交给浏览器 */
function toCssLength(value: number | string | undefined): string | undefined {
    if (value === undefined) return undefined;
    return typeof value === 'number' ? `${value}px` : value;
}

/** 按索引从「单值 / 数组」中取值；数组越界时返回 undefined */
function pick<T>(value: T | T[] | undefined, index: number): T | undefined {
    if (Array.isArray(value)) return value[index];
    return value;
}

/**
 * 计算最终要渲染的分区列表。
 *
 * 优先级：`segments`（非空）> `children`（归一化后非空）> 默认 3 个空分区。
 * 使用 `Children.toArray` 统一处理单个节点、节点数组、Fragment 等形态，
 * 并丢弃 null / undefined / boolean 占位——"节点"计数以真实渲染项为准。
 */
function resolveSegments(segments: ReactNode[] | undefined, children: ReactNode): ReactNode[] {
    if (segments && segments.length > 0) return segments;

    const normalized = Children.toArray(children);
    if (normalized.length > 0) return normalized;

    return Array.from({length: DEFAULT_SEGMENT_COUNT}, () => null);
}

/**
 * 分区式头部布局。
 *
 * 传入几个节点就渲染几个等宽分区；节点数量为 1 时整个头部就是该分区。
 * 分区之间的对齐（左对齐 / 居中 / 右对齐）交由分区内部内容或
 * `segmentClassName` 控制，组件本身不做方向预设。
 */
export function SegmentedHeader({
                                    segments,
                                    children,
                                    className,
                                    segmentClassName,
                                    height = 46,
                                    gap = 0,
                                    segmentFlex,
                                }: SegmentedHeaderProps) {
    const items = resolveSegments(segments, children);

    const rootStyle: CSSProperties = {
        display: 'flex',
        alignItems: 'center',
        height: toCssLength(height),
        gap: toCssLength(gap),
    };

    return (
        <div
            className={cx(styles.root, className)}
            style={rootStyle}
            data-theme-component="segmentedHeader"
        >
            {items.map((node, index) => {
                const grow = pick(segmentFlex, index) ?? 1;
                // 节点自带 key 时复用到分区容器，避免动态增删分区导致 React 复用错误的状态
                const key =
                    isValidElement(node) && node.key != null ? String(node.key) : `segment-${index}`;
                return (
                    <div
                        key={key}
                        className={cx(styles.segment, pick(segmentClassName, index))}
                        style={{flex: `${grow} 1 0`, minWidth: 0}}
                        data-theme-part="segment"
                    >
                        {node}
                    </div>
                );
            })}
        </div>
    );
}