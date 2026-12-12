import {Fragment, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import type {ColorScheme} from '../../../theme';
import {
    IconBulb,
    IconClose,
    IconLyrics,
    IconMaximize,
    IconMinimize,
    IconPalette,
    IconPip,
    IconGear,
    IconRestore,
} from '../../ui/icon';
import styles from './title-bar.module.css';

/**
 * 通用工具栏按钮项。
 * 新调用方推荐直接用 `items` 传入，避免为每个按钮新增 props。
 */
export interface ToolbarItem {
    /** 唯一 key，用于列表渲染 */
    key: string;
    /** 无障碍标签 / tooltip 文案（**已翻译**的字符串，组件不再走 i18n） */
    label: string;
    /** 图标节点 */
    icon: ReactNode;
    /**
     * 点击回调。
     * 不传时按钮默认禁用——避免出现"看起来能用、点了没反应"的状态。
     * 确实想"显示但禁用"时，显式传 `disabled: true`；
     * 确实想"显示且可点击但没有 onClick"（罕见）时，显式传 `disabled: false`。
     */
    onClick?: () => void;
    /** 是否处于激活态（aria-pressed + 高亮样式） */
    pressed?: boolean;
    /** 是否禁用；不传时按 `onClick === undefined` 推导 */
    disabled?: boolean;
    /** 额外类名，用于自定义配色（如灯泡高亮 `bulbOn` / `bulbOff`） */
    className?: string;
    /** 响应式收纳标记，窄窗口优先隐藏 */
    slot?: string;
    /**
     * 在该项之前画一条分隔符（仅 `items` 模式生效），用于把按钮分组。
     * 不传时不画；旧 API 模式的分隔符位置固定，与此字段无关。
     */
    dividerBefore?: boolean;
}

export interface ToolbarProps {
    // ============================================================
    // 兼容旧 API
    // ------------------------------------------------------------
    // 保持原字段与默认值不变，调用方无需改动。
    // 若同时传了 items 或 startSlot，则以下旧字段的按钮不再渲染。
    // ============================================================

    /** 当前配色方案（灯泡亮/暗状态） */
    scheme?: ColorScheme;
    /** 明暗背景一键切换 */
    onSchemeToggle?: () => void;
    /** 打开主题市场 */
    onThemeMarketClick?: () => void;
    onSettingsClick?: () => void;
    /** 悬浮小窗（置顶小尺寸）开关 */
    onCompactClick?: () => void;
    compact?: boolean;
    /** 桌面歌词窗口（独立置顶窗口）开关 */
    onDesktopLyricsClick?: () => void;
    desktopLyricsOpen?: boolean;

    // ============================================================
    // 通用 API
    // ============================================================

    /**
     * 自定义起始区按钮数组。
     * 传入后**替代**旧 API 的灯泡 / 主题 / 设置 / PIP / 歌词按钮。
     * 与 `startSlot` 同时提供时，`startSlot` 优先。
     */
    items?: ToolbarItem[];

    /**
     * 完全自定义起始区（优先级最高）。
     * 用于需要嵌套、分组、下拉菜单等 `items` 无法直接表达的复杂结构。
     */
    startSlot?: ReactNode;

    /**
     * 中间自由区，位于起始区与 window 控制区之间。
     * 传入后自动占据剩余空间并居中内容；不传时用一个 spacer 把 window 控制推到最右。
     */
    centerSlot?: ReactNode;

    /**
     * 是否渲染「起始区与尾部之间的分隔符」。
     * - 旧 API 模式：默认 `true`（保持原视觉）；
     * - `items` / `startSlot` 模式：默认 `false`（结构由调用方掌控）。
     */
    showDivider?: boolean;

    // ============================================================
    // Window 控制（固定尾部）
    // ------------------------------------------------------------
    // 这组按钮独立于 items / startSlot，始终位于工具栏最右侧。
    // ============================================================

    /**
     * Window 控制组，始终位于工具栏最右侧。
     * - `true`（默认）：内置「最小化 / 最大化(还原) / 关闭」，行为与禁用态
     *   由 `onMinimizeClick` / `onMaximizeClick` / `onCloseClick` / `windowControlsEnabled` / `maximized` 决定；
     * - `false`：整组不渲染；
     * - `ToolbarItem[]`：完全自定义（文案、图标、点击、禁用态都由调用方给），
     *   此时 `windowControlsEnabled` 与 `maximized` 不再生效。
     */
    windowControls?: boolean | ToolbarItem[];

    /**
     * 内置 window 三键是否可用。
     * 浏览器 / vite dev 下没有 Tauri 宿主，应为 `false`，
     * 否则会出现「点了没反应」的 UI 与效果不一致。
     * 自定义 `windowControls` 数组时忽略本字段（由数组项自己的 `disabled` 决定）。
     */
    windowControlsEnabled?: boolean;

    /** 窗口当前是否最大化（决定最后一个按钮是「最大化」还是「向下还原」） */
    maximized?: boolean;
    onMinimizeClick?: () => void;
    onMaximizeClick?: () => void;
    onCloseClick?: () => void;
}

/** 合并类名，过滤假值，避免出现多余空格 */
function cx(...values: Array<string | undefined | false>): string {
    return values.filter(Boolean).join(' ');
}

/**
 * 内部统一的工具栏按钮。
 * 抽出为独立组件，使「旧 API 模式」与「items 模式」共享同一套渲染逻辑，
 * 避免两条路径样式漂移。
 */
function ToolbarButton({
                           label,
                           icon,
                           onClick,
                           pressed,
                           disabled,
                           className,
                           slot,
                       }: {
    label: string;
    icon: ReactNode;
    onClick?: () => void;
    pressed?: boolean;
    disabled?: boolean;
    className?: string;
    slot?: string;
}) {
    return (
        <button
            type="button"
            className={cx(styles.toolbarButton, className)}
            data-slot={slot}
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            // 默认：未提供 onClick 视为不可用，避免"点了没反应"。
            // 显式传 disabled: false 可覆盖此推导。
            disabled={disabled ?? onClick === undefined}
            onClick={onClick}
        >
            {icon}
        </button>
    );
}

/**
 * 顶部工具栏。
 *
 * 三个应用级入口职责互不重叠（兼容旧 API 时）：
 * - 灯泡  → 明暗背景切换
 * - 调色板 → 主题市场（预设主题）
 * - 齿轮  → 设置
 *
 * 右侧为原生窗口控制，**独立于起始区**，不受 items / startSlot 影响；
 * 默认是内置三键，传 `windowControls` 数组可以整组替换（自定义小窗 / 宿主）。
 *
 * 推荐新调用方直接使用 `items`：
 *
 * ```tsx
 * <Toolbar
 *   items={[
 *     {key: 'theme', label: t('toolbar.themeMarket'), icon: <IconPalette size={18} />, onClick: openMarket},
 *     {key: 'settings', label: t('toolbar.settings'), icon: <IconGear size={18} />, onClick: openSettings, dividerBefore: true},
 *   ]}
 *   windowControls
 *   windowControlsEnabled={isTauri}
 * />
 * ```
 */
export function Toolbar({
                            // 兼容旧 API
                            scheme = 'light',
                            onSchemeToggle,
                            onThemeMarketClick,
                            onSettingsClick,
                            onCompactClick,
                            compact = false,
                            onDesktopLyricsClick,
                            desktopLyricsOpen = false,
                            // 通用 API
                            items,
                            startSlot,
                            centerSlot,
                            showDivider,
                            // Window 控制
                            windowControls = true,
                            windowControlsEnabled = false,
                            maximized = false,
                            onMinimizeClick,
                            onMaximizeClick,
                            onCloseClick,
                        }: ToolbarProps) {
    const {t} = useTranslation();
    const lightOn = scheme === 'light';

    /**
     * Window 控制组：无论 items / startSlot 是否提供，都固定渲染在尾部。
     * - `false`：整组不渲染；
     * - 数组：调用方完全接管（自定义按钮）；
     * - `true`（默认）：内置最小化 / 最大化(还原) / 关闭。
     */
    let windowGroup: ReactNode = null;
    if (Array.isArray(windowControls)) {
        windowGroup = windowControls.map((item) => (
            <ToolbarButton
                key={item.key}
                label={item.label}
                icon={item.icon}
                onClick={item.onClick}
                pressed={item.pressed}
                disabled={item.disabled}
                className={item.className}
                slot={item.slot}
            />
        ));
    } else if (windowControls) {
        windowGroup = (
            <>
                <ToolbarButton
                    label={t('toolbar.minimize')}
                    icon={<IconMinimize size={18}/>}
                    onClick={onMinimizeClick}
                    disabled={!windowControlsEnabled}
                />
                {/* 最大化 / 向下还原：图标 + 文案都要区分，否则用户看不出当前状态 */}
                <ToolbarButton
                    label={maximized ? t('toolbar.restore') : t('toolbar.maximize')}
                    icon={maximized ? <IconRestore size={18}/> : <IconMaximize size={18}/>}
                    onClick={onMaximizeClick}
                    disabled={!windowControlsEnabled}
                />
                <ToolbarButton
                    label={t('toolbar.close')}
                    icon={<IconClose size={18}/>}
                    onClick={onCloseClick}
                    disabled={!windowControlsEnabled}
                />
            </>
        );
    }

    // ============================================================
    // 通用模式：startSlot 或 items 任一提供，即走自定义路径
    // ============================================================
    const customStart = startSlot !== undefined || items !== undefined;
    if (customStart) {
        // startSlot 优先级最高；否则用 items 映射
        const startContent =
            startSlot !== undefined
                ? startSlot
                : items!.map((item) => (
                    <Fragment key={item.key}>
                        {item.dividerBefore && (
                            <div className={styles.toolbarDivider} aria-hidden="true"/>
                        )}
                        <ToolbarButton
                            label={item.label}
                            icon={item.icon}
                            onClick={item.onClick}
                            pressed={item.pressed}
                            disabled={item.disabled}
                            className={item.className}
                            slot={item.slot}
                        />
                    </Fragment>
                ));

        // 自定义模式下默认不显示分隔符，由调用方通过 showDivider 显式开启
        const dividerVisible = showDivider === true;

        return (
            <div className={styles.toolbar}>
                {startContent}
                {dividerVisible && <div className={styles.toolbarDivider} aria-hidden="true"/>}
                {centerSlot ? (
                    <div className={styles.toolbarCenter}>{centerSlot}</div>
                ) : (
                    <div className={styles.toolbarSpacer} aria-hidden="true"/>
                )}
                {windowGroup}
            </div>
        );
    }

    // ============================================================
    // 兼容旧模式：结构、样式、按钮顺序均保持与旧版本一致
    // 唯一行为差异：未提供 onClick 的按钮会禁用（而非仅"点了没反应"）
    // ============================================================
    return (
        <div className={styles.toolbar}>
            <ToolbarButton
                label={lightOn ? t('toolbar.switchToDark') : t('toolbar.switchToLight')}
                icon={<IconBulb size={18}/>}
                onClick={onSchemeToggle}
                pressed={lightOn}
                className={lightOn ? styles.bulbOn : styles.bulbOff}
                slot="scheme"
                disabled={onSchemeToggle === undefined}
            />
            <ToolbarButton
                label={t('toolbar.themeMarket')}
                icon={<IconPalette size={18}/>}
                onClick={onThemeMarketClick}
                slot="theme"
                disabled={onThemeMarketClick === undefined}
            />
            <ToolbarButton
                label={t('toolbar.settings')}
                icon={<IconGear size={18}/>}
                onClick={onSettingsClick}
                slot="settings"
                disabled={onSettingsClick === undefined}
            />
            {/* 旧视觉：三入口与 pip/歌词之间固定一条分隔符 */}
            <div className={styles.toolbarDivider} aria-hidden="true"/>
            {/* PIP / 歌词属于独立窗口能力，禁用条件沿用旧逻辑（按 Tauri 宿主可用性） */}
            <ToolbarButton
                label={t('toolbar.pip')}
                icon={<IconPip size={18}/>}
                onClick={onCompactClick}
                pressed={compact}
                disabled={!windowControlsEnabled}
                slot="pip"
            />
            <ToolbarButton
                label={t('toolbar.desktopLyrics')}
                icon={<IconLyrics size={18}/>}
                onClick={onDesktopLyricsClick}
                pressed={desktopLyricsOpen}
                disabled={!windowControlsEnabled}
                slot="lyrics"
            />
            {windowGroup}
        </div>
    );
}

export default Toolbar;
