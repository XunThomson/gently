import type {ReactNode} from 'react';
import type {TFunction} from 'i18next';
import type {ColumnDef, RowAction} from '../components/ui/data-table';
import {ActionsCell, BadgeCell, ProgressCell, TextCell} from '../components/ui/data-table';
import {DownloadMark} from '../components/ui/download-mark';
import type {Track} from '../types';
import {Cover} from '../components/ui/cover';
import {MobileRowActions} from '../components/ui/row-actions';
import styles from './table.config.module.css';

/**
 * 数据表格列定义（配置驱动）。
 *
 * 所有列表视图共享同一份列规格，避免每个视图重复写标题 / 宽度 / 渲染逻辑；
 * 文案通过传入的 `t` 解析，保证国际化。
 *
 * **宽度不再靠「下限合计刚好塞进最小窗口」硬撑（R146）**：
 * 以前把 7 列下限压到 598，窗口一窄就整表横向溢出、操作列换行导致行高错位。
 * 现在每列声明 `priority`，由 `DataTable` 按容器实测宽度裁决：
 * 低优先级列收进行尾竖向 ⋯（值以只读行展示），操作内联放不下也进 ⋯。
 * `priority` 约定：`0` 永不隐藏；数字越大越先被收。
 */

export const indexColumn = <T,>(): ColumnDef<T> => ({
    key: 'index',
    title: '#',
    width: '52px',
    minWidth: 52,
    /* 序号是最没有信息量的一列：窄窗口第一个收走，也不进 ⋯（收走 = 不展示） */
    priority: 4,
    hideInOverflow: true,
    align: 'center',
    render: (_value, _record, index) => <TextCell tone="muted">{index + 1}</TextCell>,
});

export const titleColumn = <T extends Track>(t: TFunction): ColumnDef<T> => ({
    key: 'title',
    title: t('column.title'),
    width: 'minmax(200px, 1.6fr)',
    minWidth: 200,
    /* 标题是「这行是什么」：永不隐藏 */
    priority: 0,
    // 标题左边带封面缩略图：本地曲目的内嵌封面（核心给回环地址）、插件给的封面、没有就退回渐变。
    // 取值优先级与播放条 / 榜单 / 歌词页完全一致（`utils/cover.ts`），列表里不会出现「另一种封面」。
    render: (value, record) => (
        <span className={styles.title}>
            <Cover
                className={styles.cover}
                artwork={record.artwork}
                gradient={record.gradient}
                title={record.title}
                artist={record.artist}
            />
            {/* 文本包一层：`TextCell` 本身是 flex 项，不设 min-width 时会顶开下载标记 */}
            <span className={styles.titleText}>
                <TextCell>
                    <span className={styles.text}>{String(value)}</span>
                </TextCell>
            </span>
            {/* 下载状态带进列表本身：用户不必再去下载页确认「这首下过没有」 */}
            <DownloadMark track={record}/>
        </span>
    ),
});

export const artistColumn = <T extends Track>(t: TFunction): ColumnDef<T> => ({
    key: 'artist',
    title: t('column.artist'),
    width: 'minmax(96px, 1fr)',
    minWidth: 96,
    /* 「点这行会听到谁」比专辑重要：专辑先收 */
    priority: 2,
    render: (value) => <TextCell tone="muted">{String(value)}</TextCell>,
});

export const albumColumn = <T extends Track>(t: TFunction): ColumnDef<T> => ({
    key: 'album',
    title: t('column.album'),
    width: 'minmax(96px, 1fr)',
    minWidth: 96,
    priority: 3,
    render: (value) => <TextCell tone="muted">{String(value)}</TextCell>,
});

export const durationColumn = <T extends Track>(t: TFunction): ColumnDef<T> => ({
    key: 'duration',
    title: t('column.duration'),
    width: '72px',
    minWidth: 72,
    priority: 2,
    align: 'center',
    render: (value) => <TextCell tone="muted">{String(value)}</TextCell>,
});

export const sourceColumn = <T extends Track>(t: TFunction): ColumnDef<T> => ({
    key: 'source',
    title: t('column.source'),
    width: '104px',
    minWidth: 104,
    priority: 3,
    render: (value) => <BadgeCell tone="accent">{String(value)}</BadgeCell>,
});

/**
 * 音源聚合列：聚合展示时同一首歌有多个音源候选，
 * 这里显示候选数量，播放时按顺序自动尝试。
 */
export const sourceCountColumn = <T extends Track>(t: TFunction): ColumnDef<T> => ({
    key: 'sourceCount',
    title: t('column.source'),
    width: '116px',
    minWidth: 116,
    priority: 3,
    render: (value) => <BadgeCell tone="accent">{t('source.count', {count: Number(value ?? 1)})}</BadgeCell>,
});

export const progressColumn = <T,>(t: TFunction): ColumnDef<T> => ({
    key: 'sizeText',
    title: t('column.progress'),
    width: 'minmax(120px, 1.2fr)',
    minWidth: 120,
    priority: 2,
    render: (value, record) => (
        <ProgressCell
            value={(record as {progress?: number}).progress ?? 0}
            label={String(value ?? '')}
        />
    ),
});

export const actionsColumn = <T,>(
    t: TFunction,
    build: (record: T) => RowAction[],
): ColumnDef<T> => ({
    key: 'actions',
    title: t('column.actions'),
    /**
     * 操作列**永不隐藏**，宽度跟着内容走（`max-content`）。
     *
     * 内联几个由 `DataTable` 按实测宽度裁决；放不下的动作与同批动作一起进
     * 行尾竖向 ⋯。这里不再写死 138px 的下限：固定下限 + `flex-wrap` 正是
     * 「行高参差、文字与按钮错位」的根源（R146）。
     */
    width: 'max-content',
    priority: 0,
    align: 'right',
    /* 声明动作数据源：DataTable 据此估算每个动作的宽度、决定内联数量 */
    actions: build,
    /* 手机底部面板 / 没有 DataTable 收纳能力的场合仍走原来的行内渲染 */
    render: (_value, record) => <ActionsCell actions={build(record)}/>,
});

/* ============================== 手机列（P1-5） ============================== */

/**
 * 手机列表 = **两行式**，不是把桌面 7 列压窄。
 *
 * 真机竖屏只有约 360 CSS px（`r108-android-search.png` 实测：7 列表在右侧被裁掉），
 * 塞进去的做法只有「每列 50px」这一种，结果是标题和歌手全变省略号。
 * 所以手机上换一份列定义：
 * - 第一列：封面 + 两行（标题 / 歌手·专辑）+ 右侧从属信息（时长）；
 * - 第二列：行尾 ⋯ → 底部操作面板（见 `components/ui/row-actions`），
 *   行内那排小按钮在触屏上一个都不渲染。
 *
 * 视图不写 `@media`：`DataTable` 按 `useShellMode()` 决定用这一份还是桌面那一份。
 */
export interface MobileColumnsOptions<T> {
    /** 主列表头（手机上表头基本看不见，但语义上仍要有） */
    titleLabel: string;
    /** 第一行：主信息（标题） */
    primary: (record: T) => ReactNode;
    /** 第二行：从属信息（歌手 / 版本 / 失败原因…） */
    secondary?: (record: T) => ReactNode;
    /** 左侧封面 */
    cover?: (record: T) => ReactNode;
    /** 第一行行尾的标记（下载状态等） */
    marks?: (record: T) => ReactNode;
    /** 右侧从属列（时长 / 大小 / 状态），宽度取 `--mobile-list-trailing-width` */
    trailing?: (record: T) => ReactNode;
    /** 底部面板的标题（说明「这是谁」） */
    sheetTitle: (record: T) => string;
    /** 行操作：与桌面同一批动作，只换承载方式 */
    actions: (record: T) => RowAction[];
}

export function mobileColumns<T>(options: MobileColumnsOptions<T>): ColumnDef<T>[] {
    const columns: ColumnDef<T>[] = [
        {
            key: 'title',
            title: options.titleLabel,
            width: 'minmax(0, 1fr)',
            /* 手机列本身就是「空间不足的另一种排布」：标题与 ⋯ 永不被二次收纳 */
            priority: 0,
            render: (_value, record) => (
                <span className={styles.mobileRow}>
                    {options.cover?.(record)}
                    <span className={styles.mobileLines}>
                        <span className={styles.mobilePrimary}>{options.primary(record)}</span>
                        {options.secondary && (
                            <span className={styles.mobileSecondary}>{options.secondary(record)}</span>
                        )}
                    </span>
                    {options.marks?.(record)}
                </span>
            ),
        },
    ];

    if (options.trailing) {
        columns.push({
            key: 'trailing',
            title: '',
            width: 'var(--mobile-list-trailing-width)',
            minWidth: 56,
            priority: 2,
            align: 'right',
            render: (_value, record) => (
                <TextCell tone="muted">{options.trailing?.(record)}</TextCell>
            ),
        });
    }

    columns.push({
        key: 'actions',
        title: '',
        /**
         * 宽度 = ⋯ 的触控尺寸 + 单元格左右留白（`--space-2`×2）。
         * 只写触控尺寸的话，单元格的内边距会把 44px 的按钮裁掉一截（真机上是「只剩两个点」）。
         */
        width: 'calc(var(--mobile-row-action-size) + var(--space-4))',
        minWidth: 56,
        priority: 0,
        align: 'right',
        render: (_value, record) => (
            <MobileRowActions
                title={options.sheetTitle(record)}
                actions={options.actions(record)}
            />
        ),
    });

    return columns;
}

export interface MobileTrackColumnsOptions<T extends Track> {
    actions: (record: T) => RowAction[];
    /** 第二行除歌手外还想带的（如「3 天前」）；返回空串就不占位 */
    extra?: (record: T) => string | undefined;
}

/** 手机上的**曲目**列表（搜索 / 本地 / 最近 / 收藏 / 歌单 / 专辑详情共用） */
export function mobileTrackColumns<T extends Track>(
    t: TFunction,
    options: MobileTrackColumnsOptions<T>,
): ColumnDef<T>[] {
    return mobileColumns<T>({
        titleLabel: t('column.title'),
        cover: (record) => (
            <Cover
                className={styles.mobileCover}
                artwork={record.artwork}
                gradient={record.gradient}
                title={record.title}
                artist={record.artist}
            />
        ),
        primary: (record) => record.title,
        /* 歌手是「点这一行会听到谁」，比专辑重要；专辑只能二选一时跟着歌手后面用间隔号带上 */
        secondary: (record) =>
            [record.artist, options.extra?.(record), record.album]
                .filter((part) => !!part && String(part).trim().length > 0)
                .join(' · '),
        marks: (record) => <DownloadMark track={record}/>,
        trailing: (record) => record.duration,
        sheetTitle: (record) => record.title,
        actions: options.actions,
    });
}

