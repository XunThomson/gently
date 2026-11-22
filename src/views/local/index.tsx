import {useEffect, useMemo} from 'react';
import {useTranslation} from 'react-i18next';
import {Page} from '../../components/ui/page';
import {DataTable, TextCell, type ColumnDef} from '../../components/ui/data-table';
import {SearchBox} from '../../components/ui/search-box';
import {
    actionsColumn,
    albumColumn,
    artistColumn,
    durationColumn,
    indexColumn,
    mobileTrackColumns,
    titleColumn,
} from '../../config/table.config';
import {useCurrentTrackId, usePlayRow, useTrackActions} from '../../hooks/useTrackActions';
import {useConfirm} from '../../hooks/useConfirm';
import {useActions, useLibraryState} from '../../store';
import {fileService, revealInDirAvailable} from '../../services';
import type {LocalTrack} from '../../types';
import {matchesQuery} from '../../utils/helpers';
import {isMobilePlatform} from '../../utils/platform';
import {ScanPanel} from './components/ScanPanel';

export default function LocalView() {
    const {t} = useTranslation();
    const {local, query, loaded} = useLibraryState();
    const {load, setQuery, removeLocal} = useActions().library;
    const confirm = useConfirm();
    const buildActions = useTrackActions();
    const playRow = usePlayRow();
    const currentId = useCurrentTrackId();

    useEffect(() => {
        void load();
    }, [load]);

    const rows = useMemo(
        () => local.filter((track) => matchesQuery(track.title, track.artist, track.album, query)),
        [local, query],
    );

    /** 一行的操作只算一次：桌面放行内，手机放进 ⋯ 底部面板 */
    const actionsOf = (track: LocalTrack) =>
        buildActions(track, {
            queue: rows,
            extra: [
                /* 「在文件夹中显示」是桌面能力：安卓上点了没反应（私有目录外部也看不到），
                   所以手机上干脆不给这一项，而不是给一个假入口（GOTCHAS §46） */
                ...(revealInDirAvailable(isMobilePlatform())
                    ? [
                        {
                            key: 'reveal',
                            label: t('page.local.revealInDir'),
                            onClick: () => void fileService.revealInDir(track.path),
                        },
                    ]
                    : []),
                {
                    key: 'remove',
                    label: t('page.local.remove'),
                    tone: 'danger' as const,
                    onClick: () =>
                        confirm({
                            titleKey: 'confirm.removeLocalTitle',
                            descKey: 'confirm.removeLocalDesc',
                            descParams: {name: track.title},
                            tone: 'danger',
                            onConfirm: () => removeLocal(track.id),
                        }),
                },
            ],
        });

    const columns: ColumnDef<LocalTrack>[] = [
        indexColumn<LocalTrack>(),
        titleColumn<LocalTrack>(t),
        artistColumn<LocalTrack>(t),
        albumColumn<LocalTrack>(t),
        durationColumn<LocalTrack>(t),
        {
            key: 'sizeText',
            title: t('column.size'),
            /* 80px 减去左右内边距 36 只剩 44：「11.4 MB」会被省略成「11.4…」。
               96px 才放得下常见的 MB 文本（R146 截图复核：列宽按内容下限给）。 */
            width: '96px',
            minWidth: 96,
            priority: 2,
            align: 'center',
            render: (value) => <TextCell tone="muted">{String(value)}</TextCell>,
        },
        actionsColumn<LocalTrack>(t, actionsOf),
    ];

    /** 手机：两行式 + ⋯ 面板（文件大小挂到第二行，桌面那 7 列在 360px 下放不下） */
    const compactColumns: ColumnDef<LocalTrack>[] = mobileTrackColumns<LocalTrack>(t, {
        actions: actionsOf,
        extra: (track) => track.sizeText,
    });

    return (
        <Page
            title={t('page.local.title')}
            subtitle={t('page.local.subtitle', {count: local.length})}
            toolbar={
                <SearchBox
                    value={query}
                    onChange={setQuery}
                    onSearch={setQuery}
                    historyKey={null}
                    placeholder={t('search.placeholder')}
                    submitText={t('common.search')}
                />
            }
        >
            {/* 扫描面板常驻：这是**唯一**把音乐加进本地曲库的入口 */}
            <ScanPanel/>

            <DataTable
                columns={columns}
                mobileColumns={compactColumns}
                dataSource={rows}
                rowKey="id"
                loading={!loaded}
                loadingText={t('common.loading')}
                emptyText={loaded ? t('page.local.empty') : t('common.loading')}
                onRowClick={(track) => playRow(track, rows)}
                activeRowKey={currentId ?? undefined}
            />
        </Page>
    );
}
