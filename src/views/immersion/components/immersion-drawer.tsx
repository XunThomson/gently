import {useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {Cover} from '../../../components/ui/cover';
import {Button} from '../../../components/ui/button';
import {IconClose, IconSearch} from '../../../components/ui/icon';
import {usePlayRow} from '../../../hooks/useTrackActions';
import {catalogService} from '../../../services';
import {useActions, useCollectionState, useLibraryState} from '../../../store';
import type {Track} from '../../../types';
import styles from './immersion-drawer.module.css';

/**
 * 沉浸页右上角的收纳抽屉（R146）。
 *
 * 四个数据抽屉 + 一个搜索抽屉：
 * - **收藏 / 最近 / 本地**：直接读 store 里已有的数据（点一行就开始播，队列 = 当前列表）；
 * - **歌单**：点一项跳到歌单页（沉浸页不是「不能离开」的页面，离开是正常动作）；
 * - **搜索**：抽屉里就能搜（聚合视图），不必跳页；搜索一次就中止上一轮，
 *   与搜索页同一套 `catalogService.searchAll`。
 *
 * 抽屉是**覆盖层**（`position: absolute`、独立 z 层）：它盖在唱盘舞台上方，
 * 但不改变舞台尺寸——WebGL 场景不会因为开抽屉而重排/重建，也就不会闪一下。
 */
export type ImmersionDrawerKind = 'favorites' | 'recent' | 'playlists' | 'search' | 'local';

export interface ImmersionDrawerProps {
    kind: ImmersionDrawerKind;
    onClose: () => void;
}

const TITLE_KEY: Record<ImmersionDrawerKind, string> = {
    favorites: 'page.immersion.favorites',
    recent: 'page.immersion.recent',
    playlists: 'page.immersion.playlists',
    search: 'page.immersion.search',
    local: 'page.immersion.local',
};

export function ImmersionDrawer({kind, onClose}: ImmersionDrawerProps) {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const playRow = usePlayRow();
    const collection = useCollectionState();
    const library = useLibraryState();
    const {load: loadCollection} = useActions().collection;
    const {load: loadLibrary} = useActions().library;

    const [query, setQuery] = useState('');
    const [results, setResults] = useState<Track[]>([]);
    const [searching, setSearching] = useState(false);
    const abortRef = useRef<AbortController | null>(null);

    /* 抽屉一打开就按需补数据（store 里可能还没加载过） */
    useEffect(() => {
        if (kind === 'favorites' || kind === 'playlists') void loadCollection();
        if (kind === 'recent' || kind === 'local') void loadLibrary();
    }, [kind, loadCollection, loadLibrary]);

    /* 换抽屉 / 卸载时中止在途搜索 */
    useEffect(() => {
        return () => abortRef.current?.abort();
    }, [kind]);

    const tracks: Track[] = useMemo(() => {
        switch (kind) {
            case 'favorites':
                return collection.favorites;
            case 'recent':
                return library.recent;
            case 'local':
                return library.local;
            case 'search':
                return results;
            default:
                return [];
        }
    }, [kind, collection.favorites, library.recent, library.local, results]);

    const runSearch = async () => {
        const keyword = query.trim();
        if (!keyword) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        setSearching(true);
        try {
            const found = await catalogService.searchAll(keyword, controller.signal);
            if (!controller.signal.aborted) setResults(found as Track[]);
        } catch (err) {
            console.error('[immersion] 搜索失败', err);
            if (!controller.signal.aborted) setResults([]);
        } finally {
            if (!controller.signal.aborted) setSearching(false);
        }
    };

    return (
        <aside className={styles.drawer} aria-label={t(TITLE_KEY[kind])}>
            <header className={styles.header}>
                <h2 className={styles.title}>{t(TITLE_KEY[kind])}</h2>
                <button
                    type="button"
                    className={styles.close}
                    aria-label={t('common.close')}
                    title={t('common.close')}
                    onClick={onClose}
                >
                    <IconClose size={14}/>
                </button>
            </header>

            {kind === 'search' && (
                <div className={styles.searchRow}>
                    <input
                        className={styles.search}
                        type="search"
                        value={query}
                        placeholder={t('page.immersion.searchPlaceholder')}
                        aria-label={t('page.immersion.searchPlaceholder')}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') void runSearch();
                        }}
                    />
                    <Button size="sm" variant="ghost" onClick={() => void runSearch()} disabled={searching}>
                        <IconSearch size={14}/>
                    </Button>
                </div>
            )}

            <div className={styles.body}>
                {kind === 'playlists' ? (
                    collection.playlists.length === 0 ? (
                        <p className={styles.empty}>{t('page.immersion.emptyPlaylists')}</p>
                    ) : (
                        <ul className={styles.list}>
                            {collection.playlists.map((playlist) => (
                                <li key={playlist.id}>
                                    <button
                                        type="button"
                                        className={styles.row}
                                        onClick={() => navigate(`/playlist/${playlist.id}`)}
                                    >
                                        <span className={styles.rowText}>
                                            <span className={styles.rowTitle}>{playlist.name}</span>
                                            <span className={styles.rowMeta}>
                                                {t('page.immersion.trackCount', {count: playlist.tracks.length})}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )
                ) : tracks.length === 0 ? (
                    <p className={styles.empty}>
                        {kind === 'search'
                            ? searching
                                ? t('page.immersion.searching')
                                : t('page.immersion.emptySearch')
                            : t('page.immersion.emptyList')}
                    </p>
                ) : (
                    <ul className={styles.list}>
                        {tracks.map((track) => (
                            <li key={track.id}>
                                <button
                                    type="button"
                                    className={styles.row}
                                    title={track.title}
                                    onClick={() => playRow(track, tracks)}
                                >
                                    <Cover
                                        className={styles.cover}
                                        artwork={track.artwork}
                                        gradient={track.gradient}
                                        title={track.title}
                                        artist={track.artist}
                                    />
                                    <span className={styles.rowText}>
                                        <span className={styles.rowTitle}>{track.title}</span>
                                        <span className={styles.rowMeta}>
                                            {[track.artist, track.album].filter(Boolean).join(' · ')}
                                        </span>
                                    </span>
                                    <span className={styles.rowTime}>{track.duration}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </aside>
    );
}

export default ImmersionDrawer;
