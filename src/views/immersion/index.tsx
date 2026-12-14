import {Input, Pressable} from '../../design';
import {useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {IconClose, IconNext, IconPause, IconPlay, IconPrev} from '../../components/ui/icon';
import {NowPlayingLyrics} from '../../components/ui/lyrics/NowPlayingLyrics';
import {VinylStage} from '../../components/vinyl/VinylStage';
import type {
    VinylOverlayAction,
    VinylOverlayData,
    VinylOverlayItem,
    VinylSystemData,
    VinylSystemSection,
} from '../../components/vinyl/overlay';
import {SYSTEM_ITEMS_PER_SECTION} from '../../components/vinyl/systemMenu';
import {usePlayRow} from '../../hooks/useTrackActions';
import {catalogService} from '../../services';
import {useActions, useCollectionState, useLibraryState, useSelect} from '../../store';
import type {Track} from '../../types';
import {fmt} from '../../utils/helpers';
import {activeLyricIndex} from '../../utils/lyrics';
import styles from './immersion.module.css';

/**
 * 沉浸页（R147）。
 *
 * 所有可见 UI 都在 3D 里：唱机（实体键）、歌词（Billboard 画布平面）、
 * SAO 系统窗口（左下角白色圆钮触发）。播放控制和原来的右侧侧栏
 * （收藏 / 最近 / 队列 / 歌单 / 本地 / 搜索）全部收进系统窗口——
 * 页面只传数据，不画任何 HTML 叠层。
 *
 * HTML 只在两类场景出现：Tab 可到达的无障碍按钮、WebGL 失败时的可见兜底。
 */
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
    const queue = useSelect((s) => s.player.queue);
    const {toggle, next, prev, ensureLyrics} = useActions().player;
    const collection = useCollectionState();
    const library = useLibraryState();
    const {load: loadCollection} = useActions().collection;
    const {load: loadLibrary} = useActions().library;
    const playRow = usePlayRow();
    const currentId = current?.id ?? null;

    const [stageState, setStageState] = useState<'pending' | 'ready' | 'unavailable'>('pending');
    const [systemOpen, setSystemOpen] = useState(false);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<Track[]>([]);
    const [searching, setSearching] = useState(false);
    const searchRef = useRef<HTMLInputElement | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    /* 歌词：进入沉浸页是用户动作，这时才补一次（启动阶段不联网，AGENTS #16） */
    useEffect(() => {
        ensureLyrics();
    }, [ensureLyrics]);

    /* 系统窗口打开后才按需加载列表（用户动作之前不拿数据） */
    useEffect(() => {
        if (!systemOpen) return;
        void loadCollection();
        void loadLibrary();
    }, [systemOpen, loadCollection, loadLibrary]);

    /* 搜索节点展开时把键盘焦点交给隐藏输入框；收起后中止在途搜索 */
    useEffect(() => {
        if (!systemOpen || expanded !== 'search') {
            abortRef.current?.abort();
            return;
        }
        const timer = window.setTimeout(() => searchRef.current?.focus(), 30);
        return () => window.clearTimeout(timer);
    }, [systemOpen, expanded]);

    /* Esc 收窗口；退出沉浸页是明确动作，不靠 Esc 顺手完成 */
    useEffect(() => {
        if (!systemOpen) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            setSystemOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [systemOpen]);

    const exit = () => navigate('/now-playing');
    const artwork = detail?.artwork ?? current?.artwork ?? '';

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

    /* ---- 系统窗口数据：全部来自 store，窗口只是渲染面 ---- */
    const sections = useMemo<VinylSystemSection[]>(() => {
        const toItem = (track: Track, section: string): VinylOverlayItem => ({
            key: `song:${section}:${track.id}`,
            title: track.title,
            subtitle: [track.artist, track.duration].filter(Boolean).join(' · '),
            active: track.id === currentId,
        });
        const slice = (list: Track[], section: string) => {
            const shown = list.slice(0, SYSTEM_ITEMS_PER_SECTION).map((track) => toItem(track, section));
            const rest = list.length - shown.length;
            return {
                items: shown,
                more: rest > 0 ? t('page.immersion.moreTracks', {count: rest}) : undefined,
            };
        };
        const favoriteSlice = slice(collection.favorites, 'favorites');
        const recentSlice = slice(library.recent, 'recent');
        const queueSlice = slice(queue, 'queue');
        const localSlice = slice(library.local, 'local');
        const searchSlice = slice(results, 'search');
        const playlistShown = collection.playlists
            .slice(0, SYSTEM_ITEMS_PER_SECTION)
            .map((playlist) => ({
                key: `playlist:${playlist.id}`,
                title: playlist.name,
                subtitle: t('page.immersion.trackCount', {count: playlist.tracks.length}),
            }));
        const playlistRest = collection.playlists.length - playlistShown.length;
        return [
            {
                key: 'favorites',
                label: t('page.immersion.favorites'),
                empty: t('page.immersion.emptyList'),
                ...favoriteSlice,
            },
            {
                key: 'recent',
                label: t('page.immersion.recent'),
                empty: t('page.immersion.emptyList'),
                ...recentSlice,
            },
            {
                key: 'queue',
                label: t('page.immersion.queue'),
                empty: t('page.immersion.emptyQueue'),
                ...queueSlice,
            },
            {
                key: 'playlists',
                label: t('page.immersion.playlists'),
                empty: t('page.immersion.emptyPlaylists'),
                items: playlistShown,
                more: playlistRest > 0 ? t('page.immersion.moreItems', {count: playlistRest}) : undefined,
            },
            {
                key: 'local',
                label: t('page.immersion.local'),
                empty: t('page.immersion.emptyList'),
                ...localSlice,
            },
            {
                key: 'search',
                label: t('page.immersion.search'),
                empty: query.trim() ? t('page.immersion.noResults') : t('page.immersion.emptySearch'),
                ...searchSlice,
            },
        ];
    }, [
        collection.favorites,
        collection.playlists,
        library.recent,
        library.local,
        queue,
        results,
        currentId,
        query,
        t,
    ]);

    const system = useMemo<VinylSystemData>(
        () => ({
            title: t('page.immersion.systemTitle'),
            eyebrow: t('page.immersion.systemEyebrow'),
            now: current
                ? {
                      title: current.title,
                      artist: current.artist ?? '',
                      album: current.album ?? '',
                      coverUrl: artwork,
                      elapsed: fmt(elapsed),
                      duration: fmt(duration),
                      progress: duration > 0 ? Math.min(1, elapsed / duration) : 0,
                  }
                : null,
            emptyTrack: t('page.immersion.noTrack'),
            sections,
            expanded,
            search: {placeholder: t('page.immersion.searchPlaceholder'), query, searching},
            playing,
            labels: {
                now: t('page.immersion.nowPlaying'),
                prev: t('common.prev'),
                play: t('common.play'),
                pause: t('common.pause'),
                next: t('common.next'),
                exit: t('page.immersion.exit'),
                close: t('common.close'),
            },
        }),
        [current, artwork, elapsed, duration, sections, expanded, query, searching, playing, t],
    );

    const overlay: VinylOverlayData = useMemo(
        () => ({
            lyrics: lyrics.map((line) => ({text: line.text, translation: line.translation})),
            activeLyric: activeLyricIndex(lyrics, elapsed + lyricsOffset),
            lyricsEmpty: t('desktopLyrics.noLyrics'),
            system,
            systemOpen,
        }),
        [lyrics, elapsed, lyricsOffset, system, systemOpen, t],
    );

    /** 3D 系统窗口命中：树节点 / 歌曲 / 播放控制 / 退出 */
    const onOverlayAction = (action: VinylOverlayAction) => {
        const key = action.key;
        if (key === 'exit') {
            exit();
            return;
        }
        if (key === 'play') {
            toggle();
            return;
        }
        if (key === 'prev') {
            prev();
            return;
        }
        if (key === 'next') {
            next();
            return;
        }
        if (key === 'search:focus') {
            searchRef.current?.focus();
            return;
        }
        if (key.startsWith('section:')) {
            const section = key.slice('section:'.length);
            setExpanded((prev) => (prev === section ? null : section));
            return;
        }
        if (key.startsWith('playlist:')) {
            navigate(`/playlist/${key.slice('playlist:'.length)}`);
            return;
        }
        if (key.startsWith('song:')) {
            const rest = key.slice('song:'.length);
            const at = rest.indexOf(':');
            if (at <= 0) return;
            const section = rest.slice(0, at);
            const id = rest.slice(at + 1);
            const list: Track[] =
                section === 'favorites'
                    ? collection.favorites
                    : section === 'recent'
                      ? library.recent
                      : section === 'queue'
                        ? queue
                        : section === 'local'
                          ? library.local
                          : results;
            const track = list.find((item) => String(item.id) === id);
            if (track) playRow(track, list);
        }
    };

    return (
        <div className={styles.page} data-system={systemOpen ? 'open' : 'closed'}>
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
                    systemOpen={systemOpen}
                    onSystemToggle={() => setSystemOpen((prev) => !prev)}
                    onSystemClose={() => setSystemOpen(false)}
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

            {/* 系统窗口搜索：唯一的 HTML 交互面（键盘输入），输入内容画在 3D 窗口里 */}
            {systemOpen && expanded === 'search' && (
                <Input
                    ref={searchRef}
                    className={styles.hiddenInput}
                    value={query}
                    aria-label={t('page.immersion.searchPlaceholder')}
                    onChange={(event) => {
                        setQuery(event.target.value);
                        if (!event.target.value.trim()) setResults([]);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') void runSearch();
                    }}
                />
            )}

            {/* WebGL 失败时把歌词放回 HTML，避免只剩一块黑屏 */}
            {stageState === 'unavailable' && (
                <section className={styles.fallbackLyrics} aria-label={t('page.immersion.lyricsLabel')}>
                    <NowPlayingLyrics centered/>
                </section>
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
                <Pressable type="button" className={styles.fallbackButton} aria-label={t('common.prev')} onClick={prev}>
                    <IconPrev size={16}/>
                </Pressable>
                <Pressable
                    type="button"
                    className={styles.fallbackButton}
                    aria-label={playing ? t('common.pause') : t('common.play')}
                    onClick={toggle}
                    disabled={!current}
                >
                    {playing ? <IconPause size={16}/> : <IconPlay size={16}/>}
                </Pressable>
                <Pressable type="button" className={styles.fallbackButton} aria-label={t('common.next')} onClick={next}>
                    <IconNext size={16}/>
                </Pressable>
                <Pressable type="button" className={styles.fallbackButton} aria-label={t('page.immersion.exit')} onClick={exit}>
                    <IconClose size={16}/>
                </Pressable>
            </div>
        </div>
    );
}
