import {useCallback, useEffect, useState, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {useActions, useSelect} from '../../../store';
import {catalogService, coreAvailable, isHost, windowService} from '../../../services';
import {HOT_SEARCH_WORDS} from '../../../mock/search.mock';
import {useTheme} from '../../../theme';
import {SearchBox, type SearchSuggestion} from '../../ui/search-box';
import {Logo} from './Logo';
import {Toolbar, type ToolbarItem} from './Toolbar';
import styles from './title-bar.module.css';

/**
 * 标题栏的可配置项。
 *
 * 设计目标：**内容可变、默认可用**。
 * - 主窗口的默认动作（明暗 / 主题市场 / 设置 / PIP / 桌面歌词）来自
 *   `shell.titlebar.actions` 槽位，由 App 通过 `extraActions` 注入；
 * - 调用方仍可用 `items` / `startSlot` 完全替换或交出起始区；
 * - 右侧 window 控制组在桌面端通常是内置三键，但小窗 / 独立窗口 / 非桌面宿主
 *   可能需要换按钮或改行为，通过 `windowControls` 数组与 `on*Click` 覆盖。
 */
export interface TitleBarProps {
    /** 紧凑模式：只收起 Logo 品牌文字并收紧间距 */
    compact?: boolean;

    /**
     * 左侧功能项（调用方显式自定义时使用）。
     * 与 `startSlot` 同时提供时 `startSlot` 优先；主窗口默认动作来自槽位，不在这里。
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
     * 内置 window 三键是否可用，默认按宿主（Tauri / Electron）判定。
     * 只影响内置三键；PIP / 桌面歌词等槽位贡献各自检测宿主。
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
 * 宿主能力（`isHost()`）只影响内置 window 三键；主窗口的 PIP / 桌面歌词动作
 * 在槽位贡献里各自检测宿主：浏览器与 vite dev 下按钮可见但禁用，避免"点了没反应"。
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
    const {setSearchQuery} = useActions().ui;
    const searchQuery = useSelect((s) => s.ui.searchQuery);
    const preferredSource = useSelect((s) => s.ui.preferredSource);
    const activeSource = useSelect((s) => s.player.activeSource);
    const currentSource = useSelect((s) => s.player.current?.source ?? null);

    /* 环境常量：Tauri / Electron 都算宿主；窗口能力与副作用守卫共用同一判定 */
    const host = isHost();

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

    /* 最大化状态：以真实窗口为准，通过订阅窗口事件同步 */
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
            data-theme-region="titleBar"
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
             * 工具栏：起始区由调用方显式提供；主窗口的默认动作由 App 作为
             * `extraActions`（来自 shell.titlebar.actions 槽位）注入。
             */}
            <Toolbar
                items={items}
                startSlot={startSlot}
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
