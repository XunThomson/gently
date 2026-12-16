import React, {useCallback, useMemo} from 'react';
import {useShellMode} from '../../../hooks/useShellMode';
import {useElementWidth} from '../../../hooks/useElementWidth';
import {themeConfig} from '../../../theme/tokens';
import type {ShellMode} from '../../../utils/shellMode';
import {ActionsCell, type RowAction} from './cells';
import {OverflowMenu, type OverflowMenuAction, type OverflowMenuMeta} from '../overflow-menu';
import {estimateTextWidth, parseCssLength, resolveTableLayout} from './layout';
import styles from './DataTable.module.css';

export interface ColumnDef<T> {
    key: string;
    title: string;
    /** 支持 '50px' / '1fr' / 'minmax(250px, 1.5fr)' */
    width?: string;
    align?: 'left' | 'center' | 'right';
    render?: (value: unknown, record: T, index: number) => React.ReactNode;
    /**
     * 空间不足时保谁（R146）。
     *
     * - `0` = **永不隐藏**（标题、操作列）；
     * - 数字越大越先被收进行尾 ⋯；缺省 2。
     *
     * 收掉的列不是消失：它的值会以「标题：值」的只读行出现在 ⋯ 菜单里。
     */
    priority?: number;
    /** 参与「放不放得下」计算的最小宽度（px）。缺省从 `width` 解析。 */
    minWidth?: number;
    /** 被收进 ⋯ 时**不要**展示（序号这类没有信息量的列） */
    hideInOverflow?: boolean;
    /** 行操作的数据源：给了它，DataTable 就能按宽度决定内联几个、其余进 ⋯ */
    actions?: (record: T) => RowAction[];
}

/**
 * 表格实际用哪一份列定义。
 *
 * 手机形态**且**调用方给了手机列 → 用手机列；其余一律用桌面列。
 * 抽成纯函数是为了让冒烟能直接钉住「手机换列、桌面不换」这条裁决，
 * 而不是靠渲染一整页去凑（渲染环境里拿不到真实的手机形态）。
 */
export function resolveColumns<T>(
    shell: ShellMode,
    columns: ColumnDef<T>[],
    mobileColumns?: ColumnDef<T>[],
): ColumnDef<T>[] {
    return shell === 'mobile' && mobileColumns ? mobileColumns : columns;
}

export interface DataTableProps<T> {
    columns: ColumnDef<T>[];
    /**
     * 手机上的列定义（两行式，见 `config/table.config.tsx`）。
     *
     * 传了就用它——**由外壳形态决定，视图里不写 `@media`**：
     * 桌面 7 列在 360px 宽下会被裁掉（P1-5 真机复现），所以手机换一份而不是压窄。
     */
    mobileColumns?: ColumnDef<T>[];
    dataSource: T[];
    rowKey: keyof T | ((record: T) => string | number);
    onRowClick?: (record: T) => void;
    /** 骨架 / 加载态文案，缺省不显示加载行 */
    loadingText?: string;
    emptyText?: string;
    loading?: boolean;
    /** 当前高亮的行（如正在播放） */
    activeRowKey?: string | number;
    /** ⋯ 菜单的标题（「这行是谁」）；缺省取 record.title */
    rowTitle?: (record: T) => string;
    /** 桌面 / 平板上最多内联几个行操作（其余进 ⋯），缺省 3 */
    inlineActionLimit?: number;
}

/**
 * 通用数据表格：纯展示组件。
 * 列定义、数据与文案全部由调用方注入（配置驱动 + i18n），组件本身不含业务数据。
 *
 * **空间不足的兜底**（R146）：按容器实测宽度裁决
 *  - 列：低优先级列收进 ⋯（只读信息行）；
 *  - 操作：内联放不下的收进 ⋯（动作行）；
 *  - 每行内联操作数一致 → 行高一致、基线对齐（不再 `flex-wrap` 换行）。
 */
export function DataTable<T>({
    columns,
    mobileColumns,
    dataSource,
    rowKey,
    onRowClick,
    loading = false,
    loadingText,
    emptyText,
    activeRowKey,
    rowTitle,
    inlineActionLimit = 3,
}: DataTableProps<T>) {
    const shell = useShellMode();
    const mobile = shell === 'mobile' && !!mobileColumns;
    const activeColumns = resolveColumns(shell, columns, mobileColumns);
    const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>();

    const getRowKey = (record: T, index: number): string | number => {
        if (typeof rowKey === 'function') return rowKey(record);
        const value = (record as Record<string, unknown>)[rowKey as string];
        return typeof value === 'string' || typeof value === 'number' ? value : index;
    };

    const fontSizeXs = parseCssLength(themeConfig.typography.fontSizeXs);
    const components = themeConfig.components;
    const actionPaddingX = components.dataTable.actionPaddingX;
    const actionGap = components.dataTable.actionGap;
    const triggerWidth = components.dataTable.overflowTriggerSize + actionGap;

    /* 每行操作标签的宽度：只依赖列定义（actions 访问器）与数据，不依赖渲染结果 */
    const actionWidths = useMemo(() => {
        const accessor = activeColumns.find((column) => column.key === 'actions')?.actions;
        if (!accessor) return [] as number[][];
        return dataSource.map((record) =>
            (accessor(record) ?? []).map(
                (action) => estimateTextWidth(action.label, fontSizeXs) + actionPaddingX * 2,
            ),
        );
    }, [activeColumns, dataSource, fontSizeXs, actionPaddingX]);

    const layout = useMemo(() => {
        /* 手机列本身就是「溢出策略」：不再叠加桌面这套收纳 */
        if (mobile) return null;
        return resolveTableLayout(activeColumns, {
            width: containerWidth,
            actionWidths,
            actionFontSize: fontSizeXs,
            actionPaddingX,
            actionGap,
            triggerWidth,
            inlineLimit: inlineActionLimit,
        });
    }, [
        mobile,
        activeColumns,
        containerWidth,
        actionWidths,
        fontSizeXs,
        actionPaddingX,
        actionGap,
        triggerWidth,
        inlineActionLimit,
    ]);

    const visibleColumns = layout?.visible ?? activeColumns;
    const hiddenColumns = layout?.hidden ?? [];
    const inlineActions = layout?.inlineActions ?? Number.MAX_SAFE_INTEGER;
    const needsOverflow = !!layout?.overflow;

    /* 没有操作列却仍有隐藏列时，补一列专门放 ⋯（不能让信息无处可去） */
    const needsTrailingOverflow = needsOverflow && !visibleColumns.some((column) => column.key === 'actions');

    const gridTemplate = [
        ...visibleColumns.map((column) =>
            column.key === 'actions' ? 'max-content' : column.width ?? 'minmax(0, 1fr)',
        ),
        ...(needsTrailingOverflow ? [`${triggerWidth}px`] : []),
    ].join(' ');

    const titleOf = useCallback(
        (record: T): string => {
            if (rowTitle) return rowTitle(record);
            const fields = record as Record<string, unknown>;
            const value = fields.title ?? fields.name;
            return typeof value === 'string' ? value : '';
        },
        [rowTitle],
    );

    const buildOverflow = (record: T, index: number): React.ReactNode => {
        if (!needsOverflow) return null;
        const accessor = visibleColumns.find((column) => column.key === 'actions')?.actions;
        const allActions = accessor?.(record) ?? [];
        const actions: OverflowMenuAction[] = allActions.slice(inlineActions).map((action) => ({
            key: action.key,
            label: action.label,
            tone: action.tone,
            disabled: action.disabled,
            onClick: action.onClick,
        }));
        const meta: OverflowMenuMeta[] = hiddenColumns
            .filter((column) => !column.hideInOverflow)
            .map((column) => ({
                key: column.key,
                label: column.title,
                value: column.render
                    ? column.render((record as Record<string, unknown>)[column.key], record, index)
                    : ((record as Record<string, unknown>)[column.key] as React.ReactNode),
            }));
        return (
            <OverflowMenu
                label={titleOf(record) ? `${titleOf(record)} · ${labelSummary(actions)}` : labelSummary(actions)}
                title={titleOf(record) || undefined}
                meta={meta}
                actions={actions}
            />
        );
    };

    return (
        <div
            className={styles.container}
            data-layout={mobile ? 'mobile' : 'desktop'}
            ref={containerRef}
            data-theme-component="dataTable"
        >
            <div
                className={styles.table}
                data-layout={mobile ? 'mobile' : 'desktop'}
                data-theme-part="table"
                style={{'--grid-template': gridTemplate} as React.CSSProperties}
            >
                <div className={styles.headerRow} data-theme-part="header">
                    {visibleColumns.map((col) => (
                        <div
                            key={col.key}
                            className={`${styles.headerCell} ${styles[col.align ?? 'left']}`}
                            data-theme-part="headerCell"
                        >
                            {col.title}
                        </div>
                    ))}
                    {needsTrailingOverflow && <div className={styles.headerCell} aria-hidden="true"/>}
                </div>

                {loading && loadingText ? (
                    <div className={styles.stateRow}>{loadingText}</div>
                ) : dataSource.length === 0 ? (
                    <div className={styles.stateRow}>{emptyText}</div>
                ) : (
                    dataSource.map((record, rowIndex) => {
                        const key = getRowKey(record, rowIndex);
                        const active = activeRowKey !== undefined && String(activeRowKey) === String(key);
                        /* 每行只建一个 ⋯：放在行尾（操作列末尾，或独立尾列） */
                        const overflow = buildOverflow(record, rowIndex);

                        return (
                            <div
                                key={key}
                                className={`${styles.row}${active ? ` ${styles.active}` : ''}`}
                                data-theme-part="row"
                                onClick={() => onRowClick?.(record)}
                            >
                                {visibleColumns.map((col) => {
                                    const isActions = col.key === 'actions';
                                    return (
                                        <div
                                            key={col.key}
                                            className={`${styles.bodyCell} ${styles[col.align ?? 'left']}`}
                                            title={isActions ? undefined : cellTitle(col, record)}
                                            data-theme-part="cell"
                                        >
                                            {isActions && col.actions ? (
                                                <div className={styles.actionsCell}>
                                                    <ActionsCell
                                                        actions={col.actions(record)}
                                                        inlineCount={Math.min(inlineActions, inlineActionLimit)}
                                                    />
                                                    {overflow}
                                                </div>
                                            ) : col.render ? (
                                                col.render(
                                                    (record as Record<string, unknown>)[col.key],
                                                    record,
                                                    rowIndex,
                                                )
                                            ) : (
                                                ((record as Record<string, unknown>)[col.key] as React.ReactNode)
                                            )}
                                        </div>
                                    );
                                })}
                                {needsTrailingOverflow && (
                                    <div className={`${styles.bodyCell} ${styles.right}`}>{overflow}</div>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}

/** 被收纳动作的无障碍摘要（「播放、收藏、下载」） */
function labelSummary(actions: OverflowMenuAction[]): string {
    return actions.map((action) => action.label).join('、');
}

/** 单元格 title：文字被省略号截断时，悬浮仍能看到全文 */
function cellTitle<T>(column: ColumnDef<T>, record: T): string | undefined {
    if (column.key === 'actions' || column.key === 'index') return undefined;
    const value = (record as Record<string, unknown>)[column.key];
    if (typeof value === 'string' && value.trim().length > 0) return value;
    /* 有些列的值是渲染出来的（封面/徽标），给不出纯文本就不设 title */
    return undefined;
}
