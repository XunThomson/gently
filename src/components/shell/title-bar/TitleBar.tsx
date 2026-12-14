import {useCallback, useEffect, useState, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {useActions, useSelect} from '../../../store';
import {catalogService, coreAvailable, isHost, windowService} from '../../../services';
import {HOT_SEARCH_WORDS} from '../../../mock/search.mock';
import {useTheme} from '../../../theme';
import {IconBulb, IconGear, IconLyrics, IconPalette, IconPip} from '../../ui/icon';
import {SearchBox, type SearchSuggestion} from '../../ui/search-box';
import {Logo} from './Logo';
import {Toolbar, type ToolbarItem} from './Toolbar';
import styles from './title-bar.module.css';

/**
 * 标题栏的可配置项。
 *
 * 设计目标：**内容可变、默认可用**。
 * - 左侧功能项（主题 / 设置 / PIP / 歌词……）不同窗口可以完全不同，
 *   通过 `items` 整体替换，或用 `startSlot` 交出整块区域；
 * - 右侧 window 控制组在桌面端通常是内置三键，但小窗 / 独立窗口 / 非桌面宿主
 *   可能需要换按钮或改行为，通过 `windowControls` 数组与 `on*Click` 覆盖；
 * - 不传任何配置时保持主窗口的既有形态（默认功能组 + 内置三键）。
 */
export interface TitleBarProps {
    /** 紧凑模式：只收起 Logo 品牌文字并收紧间距 */
    compact?: boolean;

    /**
     * 左侧功能项。
     * 不传时使用内置默认组：灯泡 / 主题市场 / 设置 / PIP / 桌面歌词。
     * 传入后**整体替换**默认组（语义与 `Toolbar` 的 `items` 一致）；
     * 默认组专属的窗口状态订阅（PIP 置顶态、桌面歌词可见性）也会一并停用。
     */
    items?: ToolbarItem[];

    /**
     * 完全自定义功能项区（优先级高于 `items`）。
     * 用于下拉菜单 / 分组等 `items` 无法直接表达的复杂结构。
     */
    startSlot?: ReactNode;

    /**
     * 由槽位提供的额外操作（主窗口是 `shell.titlebar.actions`）。
     * 追加在起始区之后，不影响 `items` / `startSlot` 的接管语义；
     * 贡献组件用公开的 `ToolbarAction` 渲染按钮，避免手写工具栏样式。
     */
    extraActions?: ReactNode;

    /**
     * 右侧 window 控制组：
     * - 不传 / `true`：内置「最小化 / 最大化(还原) / 关闭」；
     * - `false`：整组不渲染；
     * - 数组：完全自定义（换图标、加置顶、改行为都走这里）。
     */
    windowControls?: boolean | ToolbarItem[];

    /**
     * window 相关能力是否可用，默认按宿主（Tauri / Electron）判定。
     * 同时决定内置三键与内置 PIP / 桌面歌词按钮的可用性。
     */
    windowControlsEnabled?: boolean;

    /** 覆盖内置「最小化」的点击行为；不传时走 `windowService`（无宿主则禁用） */
    onMinimizeClick?: () => void;

    /** 覆盖内置「最大化 / 向下还原」的点击行为 */
    onMaximizeClick?: () => void;

    /** 覆盖内置「关闭」的点击行为 */
    onCloseClick?: () => void;
}

/**
 * 标题栏：品牌 + 全局搜索 + 工具栏。
 *
 * 搜索状态集中在 store 的 `ui.searchQuery`；提交后跳转到 `/search?q=...`
 * 展示结果（搜索结果独立成页，URL 可直接分享 / 刷新）。
 *
 * 紧凑模式（`compact`）只收起 Logo 品牌文字并收紧间距；
 * 搜索框与工具按钮全部保留——它们没有其他替代入口。
 *
 * 宿主能力（`isHost()`）只影响 **window 相关能力**（窗口三键 / PIP / 桌面歌词）：
 * 浏览器与 vite dev 下没有原生窗口，这些按钮保持可见但禁用，避免"点了没反应"；
 * 纯前端按钮（灯泡 / 主题 / 设置）任何环境都可用。
 */
export function TitleBar({
                            compact = false,
                            items,
                            startSlot,
                            extraActions,
                            windowControls = true,
                            windowControlsEnabled,
                            onMinimizeClick,
                            onMaximizeClick,
                            onCloseClick,
                        }: TitleBarProps) {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const {setSearchQuery, setThemeMode, setDesktopLyricsOpen} = useActions().ui;
    const searchQuery = useSelect((s) => s.ui.searchQuery);
    const scheme = useSelect((s) => s.ui.scheme);
    const preferredSource = useSelect((s) => s.ui.preferredSource);
    const activeSource = useSelect((s) => s.player.activeSource);
    const currentSource = useSelect((s) => s.player.current?.source ?? null);
    const desktopLyricsOpen = useSelect((s) => s.ui.desktopLyricsOpen);

    /* 环境常量：Tauri / Electron 都算宿主；后续副作用守卫与默认行为共用同一判定 */
    const host = isHost();

    /*
     * 调用方是否接管了左侧功能项。
     * 接管后不再需要默认组专属的窗口状态订阅（PIP 置顶 / 桌面歌词可见性），
     * 否则会在无关窗口里白发一轮 IPC。
     */
    const usesDefaultItems = items === undefined && startSlot === undefined;

    /*
     * 是否使用内置 window 三键。
     * 自定义数组自带图标与文案，不需要最大化状态；整组隐藏时更不需要订阅 resize。
     */
    const usesDefaultWindowControls = windowControls !== false && !Array.isArray(windowControls);

    /* window 相关能力：默认跟宿主走，调用方可以显式覆盖（如测试 / 特殊外壳） */
    const windowEnabled = windowControlsEnabled ?? host;

    /*
     * 联想优先用用户指定 / 正在播的源：桌面端前端注册表为空，只有问核心才有结果；
     * 不在每个按键上打满所有源。
     */
    const fetchSuggestions = useCallback(
        async (keyword: string): Promise<SearchSuggestion[]> => {
            const tracks = await catalogService.suggest(
                keyword,
                preferredSource ?? activeSource ?? currentSource ?? undefined,
            );
            return tracks.map((track) => ({value: track.title, desc: track.artist}));
        },
        [preferredSource, activeSource, currentSource],
    );

    /* PIP（置顶小窗）与最大化均为"以真实窗口为准"的状态，通过订阅窗口事件同步 */
    const [pipActive, setPipActive] = useState(false);
    const [maximized, setMaximized] = useState(false);

    const {config} = useTheme();
    const searchBox = config.components.searchBox;

    /**
     * 最大化状态同步（仅宿主 + 内置三键）：
     * - 挂载时读一次真实状态；
     * - 订阅 resize 事件，按钮、双击拖动区、系统快捷键改变时同步；
     * - 卸载时退订；若订阅返回时组件已卸载，立即退订，避免野监听。
     */
    useEffect(() => {
        if (!host || !usesDefaultWindowControls) return;
        let active = true;
        let unlisten: (() => void) | undefined;

        const syncMaximized = () => {
            void windowService.isMaximized().then((value) => {
                if (active) setMaximized(value);
            });
        };

        syncMaximized();
        void windowService.onResized(syncMaximized).then((off) => {
            unlisten = off;
            /* 订阅回来时组件已经卸载：立刻退订，别留下野监听 */
            if (!active) off();
        });

        return () => {
            active = false;
            unlisten?.();
        };
    }, [host, usesDefaultWindowControls]);

    /**
     * PIP 按下态同步（仅宿主 + 默认功能项）。
     * 用户可能先点画中画、再手动把窗口拖大，标题栏重新挂载时据此恢复按下态。
     */
    useEffect(() => {
        if (!host || !usesDefaultItems) return;
        let active = true;
        void windowService.isAlwaysOnTop().then((value) => {
            if (active) setPipActive(value);
        });
        return () => {
            active = false;
        };
    }, [host, usesDefaultItems]);

    /* 灯泡：明暗背景一键切换（主题市场只负责配色预设，互不重叠） */
    const toggleScheme = useCallback(() => {
        setThemeMode(scheme === 'dark' ? 'light' : 'dark');
    }, [scheme, setThemeMode]);

    /* PIP 开关：先更新本地态驱动 UI，再异步通知宿主窗口切换置顶小窗 */
    const toggleCompact = useCallback(() => {
        setPipActive((prev) => {
            void windowService.setCompact(!prev);
            return !prev;
        });
    }, []);

    /* 桌面歌词：窗口可见性与 store 同步（歌词窗口自己关掉时会推事件回来） */
    const toggleDesktopLyrics = useCallback(async () => {
        const open = await windowService.toggleDesktopLyrics();
        if (open !== null) setDesktopLyricsOpen(open);
    }, [setDesktopLyricsOpen]);

    /* 挂载时同步一次桌面歌词可见性（仅宿主 + 默认功能项） */
    useEffect(() => {
        if (!host || !usesDefaultItems) return;
        let active = true;
        void windowService.desktopLyricsVisible().then((visible) => {
            if (active) setDesktopLyricsOpen(visible);
        });
        return () => {
            active = false;
        };
    }, [host, usesDefaultItems, setDesktopLyricsOpen]);

    const lightOn = scheme === 'light';

    /*
     * 默认功能组：只是「主窗口」这一份预设，调用方传 items / startSlot 即可整体替换。
     * 每一项都走 Toolbar 的通用 `ToolbarItem`，与自定义项共用同一套渲染与响应式收纳。
     */
    const defaultItemList: ToolbarItem[] = usesDefaultItems
        ? [
            {
                key: 'scheme',
                label: lightOn ? t('toolbar.switchToDark') : t('toolbar.switchToLight'),
                icon: <IconBulb size={18}/>,
                onClick: toggleScheme,
                pressed: lightOn,
                tone: lightOn ? 'on' : 'off',
                slot: 'scheme',
            },
            {
                key: 'theme',
                label: t('toolbar.themeMarket'),
                icon: <IconPalette size={18}/>,
                onClick: () => navigate('/theme'),
                slot: 'theme',
            },
            {
                key: 'settings',
                label: t('toolbar.settings'),
                icon: <IconGear size={18}/>,
                onClick: () => navigate('/setting'),
                slot: 'settings',
            },
            /* 默认分组：应用入口与窗口能力之间保留一条分隔符（与旧视觉一致） */
            {
                key: 'pip',
                label: t('toolbar.pip'),
                icon: <IconPip size={18}/>,
                onClick: windowEnabled ? toggleCompact : undefined,
                pressed: pipActive,
                disabled: !windowEnabled,
                dividerBefore: true,
                slot: 'pip',
            },
            {
                key: 'lyrics',
                label: t('toolbar.desktopLyrics'),
                icon: <IconLyrics size={18}/>,
                onClick: windowEnabled ? () => void toggleDesktopLyrics() : undefined,
                pressed: desktopLyricsOpen,
                disabled: !windowEnabled,
                slot: 'lyrics',
            },
        ]
        : [];

    /*
     * 内置三键的行为：调用方可以逐项覆盖；没覆盖时走 windowService。
     * 无宿主（浏览器预览）时保持旧行为：按钮可见但禁用。
     */
    const minimizeClick = onMinimizeClick ?? (windowEnabled ? () => void windowService.minimize() : undefined);
    const maximizeClick = onMaximizeClick ?? (windowEnabled ? () => void windowService.toggleMaximize() : undefined);
    const closeClick = onCloseClick ?? (windowEnabled ? () => void windowService.close() : undefined);

    return (
        /*
         * data-tauri-drag-region="deep"：无边框窗口（decorations: false）的拖动区。
         * Tauri 的注入脚本按 mousedown 的路径判定——按钮 / 输入框等可点击元素会**阻断**拖动，
         * 所以搜索框与工具栏按钮照常可点，空白处与 Logo 才是拖动区。
         * 没有这个属性，无边框窗口就完全拖不动（这是一个真实报上来的 bug）。
         */
        <header
            className={[styles.titleBar, compact ? styles.titleBarCompact : '']
                .filter(Boolean)
                .join(' ')}
            data-compact={compact ? 'true' : 'false'}
            data-tauri-drag-region="deep"
        >
            <Logo compact={compact}/>

            <div className={styles.search}>
                <SearchBox
                    value={searchQuery}
                    suggestions={fetchSuggestions}
                    /* 热搜词是**演示内容**（`src/mock/search.mock.ts`）：桌面上不出现 */
                    hotWords={coreAvailable() ? [] : HOT_SEARCH_WORDS}
                    placeholder={t('search.placeholder')}
                    submitText={t('search.submit')}
                    historyKey={searchBox.historyKey}
                    maxHistory={searchBox.maxHistory}
                    debounce={searchBox.debounce}
                    onChange={setSearchQuery}
                    onSearch={(keyword) => {
                        setSearchQuery(keyword);
                        // 搜索结果独立成页，URL 可直接分享 / 刷新
                        navigate(`/search?q=${encodeURIComponent(keyword)}`);
                    }}
                />
            </div>

            {/*
             * 工具栏：默认功能组与 window 三键都通过通用 API 传下去，
             * 调用方接管后（items / startSlot / windowControls 数组）不再渲染默认项。
             */}
            <Toolbar
                {...(usesDefaultItems ? {items: defaultItemList} : {items, startSlot})}
                extra={extraActions}
                windowControls={windowControls}
                windowControlsEnabled={windowEnabled}
                maximized={maximized}
                onMinimizeClick={minimizeClick}
                onMaximizeClick={maximizeClick}
                onCloseClick={closeClick}
            />
        </header>
    );
}

export default TitleBar;
