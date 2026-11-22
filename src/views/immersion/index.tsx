import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {IconClock, IconClose, IconFolder, IconHeart, IconList, IconNext, IconPause, IconPlay, IconPrev, IconSearch} from '../../components/ui/icon';
import {NowPlayingLyrics} from '../../components/ui/lyrics/NowPlayingLyrics';
import {VinylStage} from '../../components/vinyl/VinylStage';
import {useActions, useSelect} from '../../store';
import {fmt} from '../../utils/helpers';
import {ImmersionDrawer, type ImmersionDrawerKind} from './components/immersion-drawer';
import styles from './immersion.module.css';

/**
 * 沉浸页（R146）。
 *
 * 入口：歌词页右上角；出口：本页右上角（竖向图标栏最上面）。**独占整个窗口**。
 *
 * 布局是**一体式**的（不是左右两栏拼起来）：
 * - 整页就是一块 Three.js 舞台（`VinylStage` 铺满 `inset: 0`，取景 `composition="right"`
 *   把唱盘与唱片盒推到画面右侧）；
 * - 歌词、曲目信息、传输控件、右侧图标栏都是**叠在舞台上的浮层**：
 *   左侧用一层渐隐压暗保证歌词可读，而不是切一条硬边框；
 * - 右上角功能项是**竖向摆放的图标按钮**（类 IDE 活动栏）：收藏 / 最近 / 歌单 / 搜索 / 本地，
 *   最上面是退出；
 * - 抽屉从竖向栏左侧滑出，**只盖住舞台的一部分**，不改变舞台尺寸（WebGL 不重排）；
 * - 不要图片背景：舞台不传背板，`chrome=false` 去掉演示文案。
 *
 * 沉浸页是**暗色舞台**：叠层文字 / 遮罩 / 竖向栏的颜色来自沉浸页自己的 token，
 * 不随明暗主题翻转——否则浅色主题下浅色歌词会消失在暗房里。
 */
const RAIL_ITEMS: {kind: ImmersionDrawerKind; labelKey: string}[] = [
    {kind: 'favorites', labelKey: 'page.immersion.favorites'},
    {kind: 'recent', labelKey: 'page.immersion.recent'},
    {kind: 'playlists', labelKey: 'page.immersion.playlists'},
    {kind: 'search', labelKey: 'page.immersion.search'},
    {kind: 'local', labelKey: 'page.immersion.local'},
];

function railIcon(kind: ImmersionDrawerKind) {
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
                />
            </div>

            {/* 压暗：左侧给歌词、底部给传输控件，渐变过渡（不是硬边框） */}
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
            </header>

            <section className={styles.lyricsPane} aria-label={t('page.immersion.lyricsLabel')}>
                {/* 歌词是一块**斜插进舞台**的平面：透视 + 轻微绕 Y 内倾 + 上下渐隐，
                    让它看起来贴着左侧的暗房空间，而不是盖在画面上的一个 HTML 层 */}
                <div className={styles.lyricsScroll}>
                    <div className={styles.lyricsPlane}>
                        <NowPlayingLyrics centered/>
                    </div>
                </div>

                {/* 沉浸页没有播放条：最少要有上/下一首与播放暂停，否则用户被困在「只能看」 */}
                <footer className={styles.transport}>
                    <div className={styles.transportButtons}>
                        <button
                            type="button"
                            className={styles.transportButton}
                            aria-label={t('common.prev')}
                            title={t('common.prev')}
                            onClick={prev}
                        >
                            <IconPrev size={16}/>
                        </button>
                        <button
                            type="button"
                            className={styles.transportMain}
                            aria-label={playing ? t('common.pause') : t('common.play')}
                            title={playing ? t('common.pause') : t('common.play')}
                            onClick={toggle}
                            disabled={!current}
                        >
                            {playing ? <IconPause size={16}/> : <IconPlay size={16}/>}
                        </button>
                        <button
                            type="button"
                            className={styles.transportButton}
                            aria-label={t('common.next')}
                            title={t('common.next')}
                            onClick={next}
                        >
                            <IconNext size={16}/>
                        </button>
                    </div>
                    <div className={styles.timeRow}>
                        <span className={styles.time}>{fmt(elapsed)}</span>
                        <span className={styles.timeDivider} aria-hidden="true">/</span>
                        <span className={styles.time}>{fmt(duration)}</span>
                    </div>
                </footer>
            </section>

            {/* 右侧竖向图标栏（类 IDE 活动栏）：退出在最上面，其后是 5 个收纳入口 */}
            <nav className={styles.rail} aria-label={t('page.immersion.railLabel')}>
                <button
                    type="button"
                    className={styles.railButton}
                    aria-label={t('page.immersion.exit')}
                    title={t('page.immersion.exit')}
                    onClick={exit}
                >
                    <IconClose size={17}/>
                </button>

                <span className={styles.railDivider} aria-hidden="true"/>

                {RAIL_ITEMS.map((item) => (
                    <button
                        key={item.kind}
                        type="button"
                        className={styles.railButton}
                        data-active={drawer === item.kind}
                        aria-expanded={drawer === item.kind}
                        aria-label={t(item.labelKey)}
                        title={t(item.labelKey)}
                        onClick={() => setDrawer((prev) => (prev === item.kind ? null : item.kind))}
                    >
                        {railIcon(item.kind)}
                    </button>
                ))}
            </nav>

            {drawer && <ImmersionDrawer kind={drawer} onClose={() => setDrawer(null)}/>}
        </div>
    );
}
