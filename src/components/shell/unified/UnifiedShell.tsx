import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Outlet, useLocation} from 'react-router';
import {buildMenuRoutes, appRoutes} from '../../../router/meta';
import {useShellMode} from '../../../hooks/useShellMode';
import {useWindowSize} from '../../../hooks/useWindowSize';
import {RouteError} from '../../ui/route-error';
import {IconList} from '../../ui/icon';
import {PlayerBar} from '../player-bar';
import {Sidebar} from '../sidebar';
import {TitleBar} from '../title-bar';
import styles from './UnifiedShell.module.css';

/**
 * 单外壳响应式布局（实验分支）。
 *
 * 旧架构按 `shellMode` 分叉成 regular / compact / mini / mobile 四套壳，
 * 其中 mini 会整壳替换成 MiniPlayer，导致「同一个程序换了套界面」。
 * 这里改成一个 CSS Grid 壳：标题栏 / 侧栏 / 内容 / 播放条只渲染一次，
 * 宽度变化只改变 grid 的列宽和紧凑标记，不再切换外壳组件。
 *
 * 手机仍保留 MobileShell（抽屉交互是另一套输入语义）；本分支先收桌面端。
 */
export function UnifiedShell() {
    const {t} = useTranslation();
    const location = useLocation();
    const shellMode = useShellMode();
    const {width} = useWindowSize();
    const narrow = width <= 640;
    const [navOpen, setNavOpen] = useState(false);

    useEffect(() => {
        setNavOpen(false);
    }, [location.pathname]);

    const compact = shellMode !== 'regular';

    return (
        <div className={styles.unified}>
            <div
                className={styles.shell}
                data-nav-open={navOpen}
                data-compact={compact}
                data-shell="unified"
            >
            <header className={styles.header}>
                <TitleBar
                    compact={compact}
                    hideLogo={narrow}
                    leading={narrow ? (
                        <button
                            type="button"
                            className={styles.headerMenu}
                            aria-label={t('nav.open')}
                            aria-expanded={navOpen}
                            onClick={() => setNavOpen((value) => !value)}
                        >
                            <IconList size={17}/>
                        </button>
                    ) : undefined}
                />
            </header>

            <aside className={styles.nav} aria-label={t('nav.main')}>
                <Sidebar mainMenu={buildMenuRoutes(appRoutes)} compact={compact}/>
            </aside>

            <main className={styles.main} id="main-content">
                <RouteError key={location.pathname}>
                    <Outlet/>
                </RouteError>
            </main>

            <footer className={styles.player}>
                <PlayerBar compact={compact}/>
            </footer>

            {/* 更窄时侧栏收成抽屉入口：仍然是同一个外壳，不是另一套 MiniPlayer */}

            {navOpen && (
                <div className={styles.navOverlay} onClick={() => setNavOpen(false)}>
                    <div className={styles.navDrawer} onClick={(event) => event.stopPropagation()}>
                        <Sidebar mainMenu={buildMenuRoutes(appRoutes)} compact={false}/>
                    </div>
                </div>
            )}
            </div>
        </div>
    );
}

export default UnifiedShell;
