import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {IconClock, IconClose, IconFolder, IconHeart, IconList, IconNext, IconPause, IconPlay, IconPrev, IconSearch} from '../../components/ui/icon';
import {NowPlayingLyrics} from '../../components/ui/lyrics/NowPlayingLyrics';
import {VinylStage, type VinylRailKey} from '../../components/vinyl/VinylStage';
import {useActions, useSelect} from '../../store';
import {fmt} from '../../utils/helpers';
import {ImmersionDrawer, type ImmersionDrawerKind} from './components/immersion-drawer';
import styles from './immersion.module.css';

/**
 * 沉浸页（R146）。
 *
 * 入口：歌词页右上角；出口：唱机上的退出键 / 右上角兜底按钮。**独占整个窗口**。
 *
 * 交互分层（按用户给的 A/B 原则）：
 * - **A. 开关就是建模的一部分**：唱机台面上的实体键（启动键 + 两个旋钮 + 六个功能键）
 *   是 Three.js 网格；点击走 raycaster（透明放大 hitbox），不是 HTML 浮层。
 * - **B. 开关驱动建模**：悬停 / 当前面板会让键帽自发光、工作灯亮起，唱机 LED 跟随播放态。
 * - **单一真相在页面**：`drawer` / `playing` 由页面（store）决定，3D 只订阅并做阻尼动画。
 * - HTML 只保留两件事：无障碍（Tab 可到达的隐藏按钮）与 WebGL 失败时的可见兜底。
 *
 * 布局：整页一块舞台（`composition="right"` 把主体推到右侧），左侧歌词浮层带透视，
 * 右侧抽屉是窄幅居中文字列表（无封面、无表格线），不改变舞台尺寸。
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

export default function ImmersionView() {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const current = useSelect((s) => s.player.current);
    const detail = useSelect((s) => s.player.detail);
    const playing = useSelect((s) => s.player.playing);
    const elapsed = useSelect((s) => s.player.elapsed);
    const duration = useSelect((s) => s.player.duration);
    const {toggle, next, prev} = useActions().player;

    const [drawer, setDrawer] = useState<ImmersionDrawerKind | null>(null);
    /** 舞台是否可用：不可用时显示 HTML 兜底（唱机上的实体键点不到） */
    const [stageState, setStageState] = useState<'pending' | 'ready' | 'unavailable'>('pending');

    /* Esc 先收抽屉（退出是明确动作，不靠 Esc 顺手完成） */
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            const target = event.target as HTMLElement | null;
            if (target?.tagName === 'INPUT') return;
            if (drawer) setDrawer(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [drawer]);

    const exit = () => navigate('/now-playing');
    const artwork = detail?.artwork ?? current?.artwork ?? '';

    /** 唱机实体键的回调：退出直接离场，其余按「再点一次收起」切换 */
    const onRailAction = (key: VinylRailKey) => {
        if (key === 'exit') {
            exit();
            return;
        }
        setDrawer((prev) => (prev === key ? null : key));
    };

    const fallbackVisible = stageState === 'unavailable';

    return (
        <div className={styles.page} data-drawer={drawer ? 'open' : 'closed'}>
            {/* 整页舞台：不是一块卡片，是页面的背景层 */}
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
                    onRailAction={onRailAction}
                    railActiveKey={drawer}
                />
            </div>

            {/* 压暗：左侧给歌词、底部给曲目信息，渐变过渡（不是硬边框） */}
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

            <section className={styles.lyricsPane} aria-label={t('page.immersion.lyricsLabel')}>
                {/* 歌词是一块**斜插进舞台**的平面：透视 + 轻微绕 Y 内倾 + 上下渐隐 */}
                <div className={styles.lyricsScroll}>
                    <div className={styles.lyricsPlane}>
                        <NowPlayingLyrics centered/>
                    </div>
                </div>
            </section>

            {/*
               * 无障碍 / 降级入口。
               * 正常情况下它们**不可见也不挡事件**（唱机上的实体键才是主入口），
               * Tab 聚焦时整组显形（键盘用户可以操作）；WebGL 失败时直接常显。
               */}
            <div
                className={styles.fallbackTransport}
                data-fallback={fallbackVisible ? 'true' : 'false'}
                role="group"
                aria-label={t('page.immersion.transportLabel')}
            >
                <button
                    type="button"
                    className={styles.fallbackButton}
                    aria-label={t('common.prev')}
                    title={t('common.prev')}
                    onClick={prev}
                >
                    <IconPrev size={16}/>
                </button>
                <button
                    type="button"
                    className={styles.fallbackButton}
                    aria-label={playing ? t('common.pause') : t('common.play')}
                    title={playing ? t('common.pause') : t('common.play')}
                    onClick={toggle}
                    disabled={!current}
                >
                    {playing ? <IconPause size={16}/> : <IconPlay size={16}/>}
                </button>
                <button
                    type="button"
                    className={styles.fallbackButton}
                    aria-label={t('common.next')}
                    title={t('common.next')}
                    onClick={next}
                >
                    <IconNext size={16}/>
                </button>
            </div>

            <nav
                className={styles.fallbackRail}
                data-fallback={fallbackVisible ? 'true' : 'false'}
                aria-label={t('page.immersion.railLabel')}
            >
                <button
                    type="button"
                    className={styles.fallbackRailButton}
                    aria-label={t('page.immersion.exit')}
                    title={t('page.immersion.exit')}
                    onClick={exit}
                >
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
                        title={t(item.labelKey)}
                        onClick={() => onRailAction(item.kind)}
                    >
                        {railIcon(item.kind)}
                    </button>
                ))}
            </nav>

            {drawer && <ImmersionDrawer kind={drawer} onClose={() => setDrawer(null)}/>}
        </div>
    );
}
