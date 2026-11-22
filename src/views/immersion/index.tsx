import {useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {IconClock, IconClose, IconFolder, IconHeart, IconList, IconNext, IconPause, IconPlay, IconPrev, IconSearch} from '../../components/ui/icon';
import {NowPlayingLyrics} from '../../components/ui/lyrics/NowPlayingLyrics';
import {VinylStage, type VinylRailKey} from '../../components/vinyl/VinylStage';
import type {VinylOverlayData, VinylOverlayItem} from '../../components/vinyl/overlay';
import {usePlayRow} from '../../hooks/useTrackActions';
import {catalogService} from '../../services';
import {useActions, useCollectionState, useLibraryState, useSelect} from '../../store';
import type {Track} from '../../types';
import {fmt} from '../../utils/helpers';
import {activeLyricIndex} from '../../utils/lyrics';
import styles from './immersion.module.css';

/**
 * 沉浸页（R146）。
 *
 * 所有可见 UI 都在 3D 里：唱机（实体开关 / 唱片）、歌词（Billboard 画布平面）、
 * 侧栏（Billboard 玻璃面板）、功能栏（Billboard 竖向图标条）。
 * 页面只传**数据**（歌词行、面板条目、功能栏高亮），不画 HTML 叠层。
 *
 * 交互：
 * - 点唱机启动键 / 两个旋钮 → 播放暂停 / 上一首 / 下一首（raycast + 放大 hitbox）；
 * - 点右侧 3D 功能栏 → 打开对应面板；再点一次关闭；退出键离场；
 * - 点 3D 面板里的行 → 播放 / 跳歌单（命中用 raycast + uv）；
 * - 搜索面板：键盘输入的字符显示在 3D 面板的提示里（唯一的 HTML 是隐藏输入框）。
 * - HTML 只在两类场景出现：Tab 可到达的无障碍按钮、WebGL 失败时的可见兜底。
 */
const RAIL_ITEMS: {kind: Exclude<VinylRailKey, 'exit'>; labelKey: string}[] = [
    {kind: 'favorites', labelKey: 'page.immersion.favorites'},
    {kind: 'recent', labelKey: 'page.immersion.recent'},
    {kind: 'playlists', labelKey: 'page.immersion.playlists'},
    {kind: 'search', labelKey: 'page.immersion.search'},
    {kind: 'local', labelKey: 'page.immersion.local'},
];

function railIcon(kind: VinylRailKey) {
    switch (kind) {
        case 'favorites':
            return <IconHeart size={17}/>;
        case 'recent':
            return <IconClock size={17}/>;
        case 'playlists':
            return <IconList size={17}/>;
        case 'search':
            return <IconSearch size={17}/>;
        case 'local':
            return <IconFolder size={17}/>;
        case 'exit':
            return <IconClose size={17}/>;
    }
}

type DrawerKind = Exclude<VinylRailKey, 'exit'>;

/** 一页最多几条（3D 面板放不下时用「更多 / 返回」分页） */
const PAGE_SIZE = 8;

export default function ImmersionView() {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const current = useSelect((s) => s.player.current);
    const detail = useSelect((s) => s.player.detail);
    const playing = useSelect((s) => s.player.playing);
    const elapsed = useSelect((s) => s.player.elapsed);
    const duration = useSelect((s) => s.player.duration);
    const lyrics = useSelect((s) => s.player.lyrics);
    const lyricsOffset = useSelect((s) => s.player.lyricsOffset);
    const {toggle, next, prev, ensureLyrics} = useActions().player;
    const collection = useCollectionState();
    const library = useLibraryState();
    const {load: loadCollection} = useActions().collection;
    const {load: loadLibrary} = useActions().library;
    const playRow = usePlayRow();
    const currentId = current?.id ?? null;

    const [drawer, setDrawer] = useState<DrawerKind | null>(null);
    const [stageState, setStageState] = useState<'pending' | 'ready' | 'unavailable'>('pending');
    const [query, setQuery] = useState('');
    const [pageIndex, setPageIndex] = useState(0);
    const [results, setResults] = useState<Track[]>([]);
    const searchRef = useRef<HTMLInputElement | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    /* 歌词：进入沉浸页是用户动作，这时才补一次（启动阶段不联网，AGENTS #16） */
    useEffect(() => {
        ensureLyrics();
    }, [ensureLyrics]);

    /* 换面板 / 换搜索词时回到第一页 */
    useEffect(() => {
        setPageIndex(0);
    }, [drawer, query]);

    /* 面板数据按需加载（store 里可能还没加载过） */
    useEffect(() => {
        if (drawer === 'favorites' || drawer === 'playlists') void loadCollection();
        if (drawer === 'recent' || drawer === 'local') void loadLibrary();
    }, [drawer, loadCollection, loadLibrary]);

    /* 搜索面板打开时把键盘焦点交给隐藏输入框；关闭时中止在途搜索 */
    useEffect(() => {
        if (drawer !== 'search') {
            abortRef.current?.abort();
            return;
        }
        const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
        return () => window.clearTimeout(timer);
    }, [drawer]);

    /* Esc 先收面板；退出是明确动作，不靠 Esc 顺手完成 */
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            if (drawer) {
                event.preventDefault();
                setDrawer(null);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [drawer]);

    const exit = () => navigate('/now-playing');
    const artwork = detail?.artwork ?? current?.artwork ?? '';

    const onRailKey = (key: VinylRailKey) => {
        if (key === 'exit') {
            exit();
            return;
        }
        setDrawer((prev) => (prev === key ? null : key));
    };

    const runSearch = async () => {
        const keyword = query.trim();
        if (!keyword) return;
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;
        try {
            const found = await catalogService.searchAll(keyword, controller.signal);
            if (!controller.signal.aborted) setResults(found as Track[]);
        } catch (err) {
            console.error('[immersion] 搜索失败', err);
            if (!controller.signal.aborted) setResults([]);
        }
    };

    /* ---- 面板条目：只有数据，绘制在 3D 覆盖层里 ---- */
    const panel = useMemo(() => {
        if (!drawer) return null;
        const tracksFor = (): Track[] => {
            switch (drawer) {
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
        };
        const toItem = (track: Track): VinylOverlayItem => ({
            key: `track:${track.id}`,
            title: track.title,
            subtitle: [track.artist, track.duration].filter(Boolean).join(' · '),
            active: track.id === currentId,
        });
        const title = t(`page.immersion.${drawer}`);
        const allItems =
            drawer === 'playlists'
                ? collection.playlists.map((playlist) => ({
                      key: `playlist:${playlist.id}`,
                      title: playlist.name,
                      subtitle: t('page.immersion.trackCount', {count: playlist.tracks.length}),
                  }))
                : tracksFor().map(toItem);
        /* 放不下就分页（多级 card）：第一级是列表页，页脚「更多 ▸ / ◂ 返回」 */
        return {
            title,
            items: allItems.slice(pageIndex * PAGE_SIZE, (pageIndex + 1) * PAGE_SIZE),
            empty:
                drawer === 'playlists'
                    ? t('page.immersion.emptyPlaylists')
                    : drawer === 'search'
                      ? t('page.immersion.emptySearch')
                      : t('page.immersion.emptyList'),
            hint: drawer === 'search' ? (query ? `「${query}」` : t('page.immersion.searchPlaceholder')) : undefined,
            more: (pageIndex + 1) * PAGE_SIZE < allItems.length,
            back: pageIndex > 0,
        };
    }, [drawer, pageIndex, collection.favorites, collection.playlists, library.recent, library.local, results, currentId, query, t]);

    const overlay: VinylOverlayData = useMemo(
        () => ({
            lyrics: lyrics.map((line) => ({text: line.text, translation: line.translation})),
            activeLyric: activeLyricIndex(lyrics, elapsed + lyricsOffset),
            panel,
            rail: [
                ...RAIL_ITEMS.map((item) => ({
                    key: item.kind,
                    label: t(item.labelKey),
                    active: drawer === item.kind,
                })),
                {key: 'exit', label: t('page.immersion.exit'), active: false},
            ],
        }),
        [lyrics, elapsed, lyricsOffset, panel, drawer, t],
    );

    /** 3D 覆盖层命中：功能栏 / 面板行 / 分页 */
    const onOverlayAction = (action: {kind: 'panel' | 'rail'; key: string}) => {
        if (action.kind === 'rail') {
            onRailKey(action.key as VinylRailKey);
            return;
        }
        if (action.key === '__more__') {
            setPageIndex((prev) => prev + 1);
            return;
        }
        if (action.key === '__back__') {
            setPageIndex((prev) => Math.max(0, prev - 1));
            return;
        }
        if (action.key.startsWith('playlist:')) {
            navigate(`/playlist/${action.key.slice('playlist:'.length)}`);
            return;
        }
        const list: Track[] =
            drawer === 'favorites'
                ? collection.favorites
                : drawer === 'recent'
                  ? library.recent
                  : drawer === 'local'
                    ? library.local
                    : results;
        const track = list.find((item) => `track:${item.id}` === action.key);
        if (track) playRow(track, list);
    };

    return (
        <div className={styles.page} data-drawer={drawer ? 'open' : 'closed'}>
            <div className={styles.stageLayer} role="img" aria-label={t('page.immersion.stageLabel')}>
                <VinylStage
                    coverUrl={artwork}
                    playing={playing}
                    chrome={false}
                    backdrop={false}
                    composition="right"
                    onStageState={setStageState}
                    onTogglePlay={toggle}
                    onPrev={prev}
                    onNext={next}
                    overlay={overlay}
                    onOverlayAction={onOverlayAction}
                />
            </div>

            <div className={styles.scrim} aria-hidden="true"/>

            <header className={styles.meta}>
                <p className={styles.eyebrow}>{t('page.immersion.eyebrow')}</p>
                <h1 className={styles.title}>{current?.title ?? t('page.immersion.noTrack')}</h1>
                {current && (
                    <p className={styles.metaLine}>
                        {current.artist}
                        {current.album ? ` · ${current.album}` : ''}
                    </p>
                )}
                {current && (
                    <p className={styles.metaTime}>
                        {fmt(elapsed)}
                        <span className={styles.timeDivider} aria-hidden="true"> / </span>
                        {fmt(duration)}
                    </p>
                )}
            </header>

            {/* 搜索面板的键盘输入：唯一的 HTML 交互面，输入内容画在 3D 面板提示里 */}
            {drawer === 'search' && (
                <input
                    ref={searchRef}
                    className={styles.hiddenInput}
                    value={query}
                    aria-label={t('page.immersion.searchPlaceholder')}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') void runSearch();
                    }}
                />
            )}

            {/* WebGL 失败时把歌词与面板放回 HTML，避免只剩一块黑屏 */}
            {stageState === 'unavailable' && (
                <>
                    <section className={styles.fallbackLyrics} aria-label={t('page.immersion.lyricsLabel')}>
                        <NowPlayingLyrics centered/>
                    </section>
                    <FallbackPanel panel={panel} onClose={() => setDrawer(null)}/>
                </>
            )}

            {/*
               * 无障碍 / 降级入口：正常情况下不可见、不挡事件；
               * Tab 聚焦时显形；WebGL 失败或窄屏时直接常显。
               */}
            <div
                className={styles.fallbackTransport}
                data-fallback={stageState === 'unavailable' ? 'true' : 'false'}
                role="group"
                aria-label={t('page.immersion.transportLabel')}
            >
                <button type="button" className={styles.fallbackButton} aria-label={t('common.prev')} onClick={prev}>
                    <IconPrev size={16}/>
                </button>
                <button
                    type="button"
                    className={styles.fallbackButton}
                    aria-label={playing ? t('common.pause') : t('common.play')}
                    onClick={toggle}
                    disabled={!current}
                >
                    {playing ? <IconPause size={16}/> : <IconPlay size={16}/>}
                </button>
                <button type="button" className={styles.fallbackButton} aria-label={t('common.next')} onClick={next}>
                    <IconNext size={16}/>
                </button>
            </div>

            <nav
                className={styles.fallbackRail}
                data-fallback={stageState === 'unavailable' ? 'true' : 'false'}
                aria-label={t('page.immersion.railLabel')}
            >
                <button type="button" className={styles.fallbackRailButton} aria-label={t('page.immersion.exit')} onClick={exit}>
                    {railIcon('exit')}
                </button>
                {RAIL_ITEMS.map((item) => (
                    <button
                        key={item.kind}
                        type="button"
                        className={styles.fallbackRailButton}
                        data-active={drawer === item.kind}
                        aria-expanded={drawer === item.kind}
                        aria-label={t(item.labelKey)}
                        onClick={() => onRailKey(item.kind)}
                    >
                        {railIcon(item.kind)}
                    </button>
                ))}
            </nav>
        </div>
    );
}

/** WebGL 失败时的 HTML 面板（与 3D 面板同一份数据） */
function FallbackPanel({
    panel,
    onClose,
}: {
    panel: {title: string; items: VinylOverlayItem[]; empty?: string; hint?: string} | null;
    onClose: () => void;
}) {
    if (!panel) return null;
    return (
        <aside className={styles.fallbackPanel} aria-label={panel.title}>
            <header className={styles.fallbackPanelHead}>
                <span>{panel.title}</span>
                <button type="button" className={styles.fallbackButton} aria-label="close" onClick={onClose}>
                    <IconClose size={14}/>
                </button>
            </header>
            {panel.items.length === 0 ? (
                <p className={styles.fallbackEmpty}>{panel.empty}</p>
            ) : (
                <ul className={styles.fallbackList}>
                    {panel.items.map((item) => (
                        <li key={item.key}>
                            <span>{item.title}</span>
                            {item.subtitle && <small>{item.subtitle}</small>}
                        </li>
                    ))}
                </ul>
            )}
        </aside>
    );
}
