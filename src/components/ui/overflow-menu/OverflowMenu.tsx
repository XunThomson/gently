import {
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import {createPortal} from 'react-dom';
import {IconMoreVertical} from '../icon';
import styles from './OverflowMenu.module.css';

/**
 * 「空间不足就收纳」的统一入口（R146）。
 *
 * 用户裁决：**视图空间不足时，优先展示高优先级的信息，低优先级收纳到
 * 行尾的竖向三点按钮里**。这条规则不能只落在表格上——工具条、卡片操作行、
 * 设置行都适用——所以先有一个通用浮层，再由各场景决定「哪些东西算低优先级」。
 *
 * 几个刻意为之的决定：
 * - **portal 到 body**：表格单元格是 `overflow: hidden`，浮层留在行里会被裁掉
 *   （与手机底部面板同一类问题，见 `RowActionsProvider` 的注释）；
 * - **`position: fixed` + 视口夹取**：贴着触发器下方，底部不够就翻到上方，
 *   左右不越出视口，窄窗口里不会出现「菜单被屏幕吃掉一半」；
 * - **只做「点外面 / Esc / 滚动 / 尺寸变化」关闭**：没有 hover 展开，
 *   触屏与鼠标一致；关闭时机不抢焦点。
 * - 没有 `actions` 也没有 `meta` 时**不渲染触发器**：宁可没有入口，
 *   也不要一个点了没反应的 ⋯。
 */
export interface OverflowMenuAction {
    key: string;
    label: string;
    tone?: 'default' | 'primary' | 'danger';
    disabled?: boolean;
    onClick: () => void;
}

/** 被收纳的只读信息（表格里被隐藏的列）：label + 已经渲染好的值 */
export interface OverflowMenuMeta {
    key: string;
    label: string;
    value: ReactNode;
}

export interface OverflowMenuProps {
    /** 无障碍名称（「播放、收藏、下载…」这类动作摘要） */
    label: string;
    /** 浮层顶部标题：让用户知道自己在操作哪一行 */
    title?: string;
    /** 只读信息行（被隐藏的列） */
    meta?: OverflowMenuMeta[];
    /** 可执行动作 */
    actions?: OverflowMenuAction[];
    /** 触发器尺寸（缺省用主题 token） */
    iconSize?: number;
    /** `inline`：行内无边框；`bordered`：卡片/工具条里的带边框按钮 */
    variant?: 'inline' | 'bordered';
    className?: string;
    /** 被外部禁用（例如整行不可操作） */
    disabled?: boolean;
}

interface MenuPosition {
    left: number;
    top: number;
    width: number;
    maxHeight: number;
}

/** 视口边缘留白：菜单不贴死屏幕，也不被裁掉 */
const VIEWPORT_MARGIN = 8;

export function OverflowMenu({
    label,
    title,
    meta,
    actions,
    iconSize,
    variant = 'inline',
    className,
    disabled = false,
}: OverflowMenuProps) {
    const menuId = useId();
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<MenuPosition | null>(null);

    const items = actions ?? [];
    const metaRows = meta ?? [];
    const hasContent = items.length > 0 || metaRows.length > 0;

    const close = useCallback(() => {
        setOpen(false);
        setPosition(null);
    }, []);

    /**
     * 定位：先按触发器下方放，空间不够就翻到上方；左右夹取到视口内。
     * 菜单宽度取主题 token（窄视口再夹到 `100vw - 2 * margin`）。
     */
    const place = useCallback(() => {
        const trigger = triggerRef.current;
        const menu = menuRef.current;
        if (!trigger || !menu) return;

        const triggerRect = trigger.getBoundingClientRect();
        const rect = menu.getBoundingClientRect();
        const width = Math.min(rect.width, window.innerWidth - VIEWPORT_MARGIN * 2);
        const maxHeight = Math.min(rect.height || menu.scrollHeight, window.innerHeight - VIEWPORT_MARGIN * 2);

        /* 默认右对齐触发器的右边缘（行尾按钮的常见行为） */
        let left = triggerRect.right - width;
        left = Math.min(Math.max(left, VIEWPORT_MARGIN), window.innerWidth - width - VIEWPORT_MARGIN);

        const below = triggerRect.bottom + 6;
        const above = triggerRect.top - maxHeight - 6;
        const fitsBelow = below + maxHeight <= window.innerHeight - VIEWPORT_MARGIN;
        const top = fitsBelow || above < VIEWPORT_MARGIN ? below : above;

        /* 下方也放不下时按剩余空间压缩高度，而不是越过底边 */
        const available = fitsBelow
            ? window.innerHeight - below - VIEWPORT_MARGIN
            : Math.max(triggerRect.top - VIEWPORT_MARGIN * 2 - 6, 160);

        setPosition({
            left,
            top: Math.max(VIEWPORT_MARGIN, Math.min(top, window.innerHeight - VIEWPORT_MARGIN - 80)),
            width,
            maxHeight: Math.max(120, Math.min(maxHeight, available)),
        });
    }, []);

    useLayoutEffect(() => {
        if (!open) return;
        place();
        /* 焦点交给菜单容器：键盘用户可以立刻用 Tab / 方向键选择 */
        menuRef.current?.focus();
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (!target) return;
            if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
            close();
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                close();
                triggerRef.current?.focus();
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const buttons = Array.from(
                menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
            );
            if (buttons.length === 0) return;
            event.preventDefault();
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const next =
                event.key === 'ArrowDown'
                    ? buttons[(index + 1) % buttons.length]
                    : buttons[(index - 1 + buttons.length) % buttons.length];
            next?.focus();
        };
        const onViewportChange = () => close();

        document.addEventListener('pointerdown', onPointerDown, true);
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('resize', onViewportChange);
        /* 任何容器滚动都会让 fixed 菜单与触发器脱节：直接收起最稳 */
        window.addEventListener('scroll', onViewportChange, true);

        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('resize', onViewportChange);
            window.removeEventListener('scroll', onViewportChange, true);
        };
    }, [open, close, place]);

    /* 行在滚动容器里被重新布局（表格虚拟化 / 列表过滤）后菜单会错位：resize 之外再量一次 */
    useEffect(() => {
        if (!open) return;
        const observer =
            typeof ResizeObserver === 'undefined'
                ? null
                : new ResizeObserver(() => place());
        if (observer && menuRef.current) observer.observe(menuRef.current);
        return () => observer?.disconnect();
    }, [open, place]);

    if (!hasContent) return null;

    const summary = [...metaRows.map((row) => `${row.label}：${typeof row.value === 'string' ? row.value : ''}`), ...items.map((item) => item.label)]
        .filter(Boolean)
        .join('、');

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className={`${styles.trigger}${variant === 'bordered' ? ` ${styles.bordered}` : ''}${className ? ` ${className}` : ''}`}
                aria-label={label}
                title={label}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={open ? menuId : undefined}
                data-theme-component="overflowMenu"
                data-theme-part="trigger"
                disabled={disabled}
                style={iconSize ? {width: iconSize + 10, height: iconSize + 10} : undefined}
                onClick={(event) => {
                    /* 行本身是「播放 / 切歌」的点击区：⋯ 不能顺手把歌切了 */
                    event.stopPropagation();
                    if (open) close();
                    else setOpen(true);
                }}
            >
                <IconMoreVertical size={iconSize ?? undefined}/>
            </button>

            {open &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        ref={menuRef}
                        id={menuId}
                        role="menu"
                        tabIndex={-1}
                        aria-label={summary || label}
                        className={styles.menu}
                        data-theme-component="overflowMenu"
                        data-theme-part="menu"
                        style={{
                            left: position?.left ?? -9999,
                            top: position?.top ?? -9999,
                            width: position?.width,
                            maxHeight: position?.maxHeight,
                            visibility: position ? 'visible' : 'hidden',
                        }}
                        onClick={(event) => event.stopPropagation()}
                    >
                        {title && <p className={styles.title}>{title}</p>}

                        {metaRows.length > 0 && (
                            <dl className={styles.meta}>
                                {metaRows.map((row) => (
                                    <div key={row.key} className={styles.metaRow}>
                                        <dt className={styles.metaLabel}>{row.label}</dt>
                                        <dd className={styles.metaValue}>{row.value}</dd>
                                    </div>
                                ))}
                            </dl>
                        )}

                        {metaRows.length > 0 && items.length > 0 && <div className={styles.divider} role="separator"/>}

                        {items.map((item) => (
                            <button
                                key={item.key}
                                type="button"
                                role="menuitem"
                                className={`${styles.item} ${styles[`item_${item.tone ?? 'default'}`]}`}
                                disabled={item.disabled}
                                onClick={() => {
                                    /* 先收起再执行：动作可能弹二次确认（危险操作走 useConfirm） */
                                    close();
                                    item.onClick();
                                }}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>,
                    document.body,
                )}
        </>
    );
}

export default OverflowMenu;
