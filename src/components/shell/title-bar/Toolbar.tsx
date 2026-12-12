import {Fragment, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {IconClose, IconMaximize, IconMinimize, IconRestore} from '../../ui/icon';
import styles from './title-bar.module.css';

/**
 * 通用工具栏按钮项。
 * 起始区与 window 控制组都用同一种结构描述，渲染与响应式收纳只有一份实现。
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
    /** 在该项之前画一条分隔符，用于把按钮分组 */
    dividerBefore?: boolean;
}

export interface ToolbarProps {
    // ============================================================
    // 起始区
    // ============================================================

    /**
     * 起始区按钮数组。
     * 工具栏不内置任何应用级按钮，内容全部由调用方提供。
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
     * 是否在起始区与尾部之间再画一条分隔符，默认 `false`。
     * 需要分组时优先用 `ToolbarItem.dividerBefore`，它能把分隔符放在任意两项之间。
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
 * 起始区、window 控制组、以及调用方的自定义项共用同一套渲染逻辑，避免样式漂移。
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
 * 顶部工具栏（通用）。
 *
 * 起始区完全由调用方通过 `items` / `startSlot` 提供，组件不再内置应用级按钮；
 * 右侧 window 控制组默认是内置三键，也可以传 `windowControls` 数组整组替换。
 *
 * @example
 * <Toolbar
 *   items={[
 *     {key: 'theme', label: t('toolbar.themeMarket'), icon: <IconPalette size={18} />, onClick: openMarket},
 *     {key: 'settings', label: t('toolbar.settings'), icon: <IconGear size={18} />, onClick: openSettings, dividerBefore: true},
 *   ]}
 *   windowControls
 *   windowControlsEnabled={isTauri}
 *   onMinimizeClick={minimize}
 *   onMaximizeClick={toggleMaximize}
 *   onCloseClick={close}
 * />
 */
export function Toolbar({
                            items,
                            startSlot,
                            centerSlot,
                            showDivider,
                            windowControls = true,
                            windowControlsEnabled = false,
                            maximized = false,
                            onMinimizeClick,
                            onMaximizeClick,
                            onCloseClick,
                        }: ToolbarProps) {
    const {t} = useTranslation();

    /**
     * Window 控制组：无论起始区怎么组织，都固定渲染在尾部。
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

    /* 起始区：startSlot 优先；否则按 items 映射；都不传则为空（只剩 window 控制组） */
    const startContent =
        startSlot !== undefined
            ? startSlot
            : items?.map((item) => (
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
            )) ?? null;

    return (
        <div className={styles.toolbar}>
            {startContent}
            {showDivider === true && <div className={styles.toolbarDivider} aria-hidden="true"/>}
            {centerSlot ? (
                <div className={styles.toolbarCenter}>{centerSlot}</div>
            ) : (
                <div className={styles.toolbarSpacer} aria-hidden="true"/>
            )}
            {windowGroup}
        </div>
    );
}

export default Toolbar;
