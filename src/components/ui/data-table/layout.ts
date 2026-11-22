import type {ColumnDef} from './DataTable';

/**
 * 表格「按可用宽度裁决显示什么」的纯函数（R146）。
 *
 * 背景：原来所有列的下限之和是**写死**的（`table.config.tsx` 头部注释里那张账），
 * 只要窗口比它窄，整张表就横向溢出；操作列再用 `flex-wrap` 换行，行高从 46 变成 70+，
 * 文字与按钮的基线就错开了（用户截图里的「错位」）。
 *
 * 现在的规则：
 * 1. **列有优先级**：`priority` 越小越重要；`0` = 永不隐藏（标题 / 操作）。
 *    宽度不够时从优先级最差的列开始收，收掉的列**不丢数据**——它们会进
 *    行尾竖向 ⋯ 的「只读信息」区。
 * 2. **行内操作有预算**：先按「至少留 1 个操作 + ⋯」预留，再在剩余空间里
 *    尽量多放几个；放不下的动作同样进 ⋯。每行渲染**相同数量**的操作，
 *    所以行高一致、不再换行。
 * 3. 宽度测不到（SSR / 首帧 / 冒烟）时**不做任何收纳**：宁可先按全量渲染，
 *    也不要因为「0 宽」把整张表收成只剩标题。
 *
 * 这些函数刻意做成纯函数：裁决逻辑可以被冒烟直接钉住，而不是靠渲染一整页去猜。
 */

/** 列宽表达式里取不到的兜底最小值（px） */
export const DEFAULT_COLUMN_MIN_WIDTH = 96;

/**
 * 列 key → 默认优先级（没有显式声明的列按这里的口径）。
 *
 * 视图自己拼的列（下载页的大小 / 状态、插件页的版本 / 状态）不必每处都写
 * `priority`：这些 key 语义固定，集中在这里维护一份，避免同一列在不同页面
 * 被收走的时机不一致。`0` = 永不隐藏。
 */
export const DEFAULT_COLUMN_PRIORITY: Record<string, number> = {
    title: 0,
    name: 0,
    actions: 0,
    artist: 2,
    duration: 2,
    status: 2,
    enabled: 2,
    sizeText: 2,
    album: 3,
    source: 3,
    sourceCount: 3,
    playedAt: 3,
    version: 3,
    capabilities: 3,
    index: 4,
    playCount: 4,
};

/** 一列的最终优先级：显式声明 > 按 key 的默认口径 > 2 */
export function columnPriority<T>(column: ColumnDef<T>): number {
    if (typeof column.priority === 'number') return column.priority;
    return DEFAULT_COLUMN_PRIORITY[column.key] ?? 2;
}

/**
 * 把主题里的长度值转成 px 数字（估算宽度用）。
 *
 * 主题 token 既可能是数字（`12`），也可能是字符串（`"0.75rem"` / `"12px"`）。
 * 根字号按 **16px** 计（`App.css` 没有覆盖 `html { font-size }`）；估算本身
 * 已经带了 1.06 的余量，这里不需要再为「用户改浏览器字号」做精确换算——
 * 真要精确只能渲染后量 DOM，代价是每张表先闪一帧再收列。
 */
export function parseCssLength(value: number | string, rootFontSize = 16): number {
    if (typeof value === 'number') return value;
    const text = value.trim();
    const px = /^([0-9.]+)px$/.exec(text);
    if (px) return Number(px[1]);
    const rem = /^([0-9.]+)rem$/.exec(text);
    if (rem) return Number(rem[1]) * rootFontSize;
    const em = /^([0-9.]+)em$/.exec(text);
    if (em) return Number(em[1]) * rootFontSize;
    return Number.parseFloat(text) || 0;
}

/**
 * 从列宽表达式里取出「最小轨道宽度」。
 *
 * 只认项目里实际使用的三种写法：`120px`、`minmax(120px, 1fr)`、`minmax(120px, max-content)`。
 * `var(...)` / `calc(...)` / 裸 `1fr` 一律用兜底值——它们本来就没有下限语义。
 */
export function parseColumnMinWidth(width: string | undefined, fallback = DEFAULT_COLUMN_MIN_WIDTH): number {
    if (!width) return fallback;
    const value = width.trim();
    const minmax = /^minmax\(\s*([0-9.]+)px\b/.exec(value);
    if (minmax) return Number(minmax[1]);
    const fixed = /^([0-9.]+)px$/.exec(value);
    if (fixed) return Number(fixed[1]);
    return fallback;
}

/** 列的最终下限：显式 `minWidth` 优先，其次从 `width` 解析 */
export function columnMinWidth<T>(column: ColumnDef<T>): number {
    return column.minWidth ?? parseColumnMinWidth(column.width);
}

/**
 * 估算一段文本的渲染宽度（px）。
 *
 * 用字符类别而不是真实字体度量：文本来自 i18n（中 / 英），字体由主题注入，
 * 拿不到稳定的度量对象。系数**偏保守**（宁可少放一个按钮，也不要裁掉半个字）：
 * CJK / 全角 = 1 字宽、拉丁字母数字 = 0.58、空格 = 0.32，再乘 1.06 的字体回退余量。
 */
export function estimateTextWidth(text: string, fontSize: number): number {
    if (!text) return 0;
    let units = 0;
    for (const char of text) {
        const code = char.codePointAt(0) ?? 0;
        if (code === 32) units += 0.32;
        else if (code < 0x80) units += 0.58;
        else if (code >= 0x1100) units += 1;
        else units += 0.9;
    }
    return Math.ceil(units * fontSize * 1.06);
}

export interface TableLayoutOptions {
    /** 容器可用宽度；`<= 0` 表示还没测到 */
    width: number;
    /** 每行操作按钮的宽度（已含左右内边距），顺序与行内渲染顺序一致 */
    actionWidths: number[][];
    /** 操作文字字号（`--font-size-xs`） */
    actionFontSize: number;
    /** 操作按钮左右内边距（单侧） */
    actionPaddingX: number;
    /** 操作按钮之间的间距 */
    actionGap: number;
    /** 行尾 ⋯ 触发器需要的宽度（图标 + 与按钮的间距） */
    triggerWidth: number;
    /** 每行最多内联几个操作（超出进 ⋯） */
    inlineLimit?: number;
}

export interface TableLayout<T> {
    visible: ColumnDef<T>[];
    hidden: ColumnDef<T>[];
    /** 每行内联渲染的操作数量（所有行一致，保证行高与基线对齐） */
    inlineActions: number;
    /** 操作列实际需要的宽度（px） */
    actionsWidth: number;
    /** 是否一定需要 ⋯（有隐藏列或有收起的动作） */
    overflow: boolean;
}

/**
 * 计算「哪些列可见、每行内联几个操作」。
 *
 * 两段式裁决，避免「操作列宽度 ↔ 可见列」互相依赖的死循环：
 * 1. 先判断「全量渲染会不会放不下」；会放不下才预留「⋯ + 至少 1 个操作」，
 *    并从低优先级列开始收；
 * 2. 可见列定下来后，用剩余空间尽量多放几个操作。
 */
export function resolveTableLayout<T>(
    columns: ColumnDef<T>[],
    options: TableLayoutOptions,
): TableLayout<T> {
    const {width, actionWidths, actionPaddingX, actionGap, triggerWidth} = options;
    const inlineLimit = options.inlineLimit ?? 3;

    const actionsColumn = columns.find((column) => column.key === 'actions');
    const otherColumns = columns.filter((column) => column.key !== 'actions');
    const maxActions = actionWidths.reduce((max, widths) => Math.max(max, widths.length), 0);

    /* 宽度未知：全量渲染（不做收纳）。服务端渲染 / 冒烟 / 首帧都走这一支 */
    if (!Number.isFinite(width) || width <= 0) {
        return {
            visible: columns,
            hidden: [],
            inlineActions: Math.min(maxActions, inlineLimit),
            actionsWidth: 0,
            overflow: false,
        };
    }

    /** 一行里前 k 个操作需要的最大宽度（取所有行里最宽的那条） */
    const rowActionsWidth = (k: number): number => {
        let widest = 0;
        for (const widths of actionWidths) {
            const count = Math.min(k, widths.length);
            if (count <= 0) continue;
            let sum = 0;
            for (let i = 0; i < count; i += 1) sum += widths[i];
            sum += actionGap * (count - 1);
            widest = Math.max(widest, sum);
        }
        void actionPaddingX;
        return widest;
    };

    const sumMin = (list: ColumnDef<T>[]): number =>
        list.reduce((sum, column) => sum + columnMinWidth(column), 0);

    const fullActions = rowActionsWidth(Math.min(maxActions, inlineLimit));
    const fitsFully = sumMin(otherColumns) + fullActions <= width;

    if (fitsFully) {
        const inline = Math.min(maxActions, inlineLimit);
        const overflow = maxActions > inline;
        return {
            visible: columns,
            hidden: [],
            inlineActions: inline,
            actionsWidth: fullActions + (overflow ? triggerWidth : 0),
            overflow,
        };
    }

    /* ---------- 第一段：预留「⋯ + 1 个操作」，从低优先级列开始收 ---------- */

    const minimalActions = rowActionsWidth(Math.min(1, maxActions)) + triggerWidth;

    const visible = [...otherColumns];
    const hidden: ColumnDef<T>[] = [];

    while (visible.length > 0 && sumMin(visible) + minimalActions > width) {
        /* 最不重要的列先收：priority 大的先走；同优先级时收最靠右的（保留左→右阅读顺序） */
        let dropIndex = -1;
        let worstPriority = 0;
        for (let i = visible.length - 1; i >= 0; i -= 1) {
            const priority = columnPriority(visible[i]);
            if (priority <= 0) continue;
            if (priority > worstPriority) {
                worstPriority = priority;
                dropIndex = i;
            }
        }
        if (dropIndex < 0) break;
        const [dropped] = visible.splice(dropIndex, 1);
        hidden.push(dropped);
    }

    /* 收掉的列按**原始列序**排列：⋯ 里的信息顺序与表头一致，不随收列顺序跳动 */
    hidden.sort((a, b) => otherColumns.indexOf(a) - otherColumns.indexOf(b));

    /* ---------- 第二段：可见列定了，用剩余空间尽量多放操作 ---------- */

    const budget = width - sumMin(visible);
    let inlineActions = 0;
    for (let k = Math.min(maxActions, inlineLimit); k >= 0; k -= 1) {
        const needed = rowActionsWidth(k) + (maxActions > k || hidden.length > 0 ? triggerWidth : 0);
        if (needed <= budget) {
            inlineActions = k;
            break;
        }
    }

    const overflow = hidden.length > 0 || inlineActions < maxActions;
    const actionsWidth = actionsColumn
        ? Math.max(rowActionsWidth(inlineActions) + (overflow ? triggerWidth : 0), triggerWidth)
        : 0;

    const visibleWithActions = reinsertActions(columns, visible, actionsColumn);

    return {visible: visibleWithActions, hidden, inlineActions, actionsWidth, overflow};
}

/** 把操作列放回它原本的位置（其余列的相对顺序不变） */
function reinsertActions<T>(
    all: ColumnDef<T>[],
    visible: ColumnDef<T>[],
    actionsColumn: ColumnDef<T> | undefined,
): ColumnDef<T>[] {
    if (!actionsColumn) return visible;
    const out: ColumnDef<T>[] = [];
    for (const column of all) {
        if (column.key === 'actions') out.push(actionsColumn);
        else if (visible.includes(column)) out.push(column);
    }
    return out;
}
