import {useEffect, useRef, useState, type KeyboardEvent} from 'react';
import {IconCheck} from '../icon';
import type {MenuNode} from './types';
import {HoverContainer} from './HoverContainer';
import styles from './Menu.module.css';

export interface MenuPanelProps {
    items: MenuNode[];
    /** 叶子项被选中（子菜单父项不会走到这里） */
    onSelect: (id: string) => void;
    /** 关闭整条菜单：选择 / Escape / Tab */
    onCloseAll: () => void;
    /** 只关闭当前这一层：ArrowLeft 回到父菜单 */
    onClose?: () => void;
    ariaLabel?: string;
}

/** 面板内可聚焦的行（排除 disabled） */
function collectRows(panel: HTMLElement | null): HTMLElement[] {
    if (!panel) return [];
    return Array.from(panel.querySelectorAll<HTMLElement>('[data-menu-row]:not(:disabled)'));
}

function IconSlot({node}: { node: MenuNode }) {
    return (
        <span className={styles.icon} aria-hidden="true">
            {node.checked ? <IconCheck size={13}/> : node.icon}
        </span>
    );
}

function LeafRow({node, onSelect, onHover}: {
    node: MenuNode;
    onSelect: (id: string) => void;
    onHover: () => void;
}) {
    return (
        <div className={styles.rowHost} onMouseEnter={onHover}>
            <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                data-menu-row=""
                disabled={node.disabled}
                className={styles.item}
                data-checked={node.checked || undefined}
                onClick={() => {
                    if (node.disabled) return;
                    onSelect(node.id);
                }}
            >
                <IconSlot node={node}/>
                <span className={styles.label}>{node.label}</span>
                {node.shortcut && <span className={styles.shortcut}>{node.shortcut}</span>}
            </button>
        </div>
    );
}

function SubmenuRow({node, open, onOpenChange, onSelect, onCloseAll}: {
    node: MenuNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSelect: (id: string) => void;
    onCloseAll: () => void;
}) {
    const buttonRef = useRef<HTMLButtonElement>(null);

    /** ArrowLeft 关闭当前子菜单后，把焦点还给父级项，避免焦点掉到 body */
    const closeSubmenu = () => {
        onOpenChange(false);
        buttonRef.current?.focus({preventScroll: true});
    };

    return (
        <HoverContainer
            open={open}
            onOpenChange={onOpenChange}
            placement="right-start"
            className={styles.rowHost}
            trigger={
                <button
                    ref={buttonRef}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    data-menu-row=""
                    disabled={node.disabled}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    data-open={open || undefined}
                    className={styles.item}
                    onClick={() => {
                        if (node.disabled) return;
                        onOpenChange(!open);
                    }}
                    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                        if (node.disabled) return;
                        if (event.key === 'ArrowRight' || event.key === 'Enter') {
                            event.preventDefault();
                            event.stopPropagation();
                            onOpenChange(true);
                        }
                        if (event.key === 'ArrowLeft' && open) {
                            event.preventDefault();
                            event.stopPropagation();
                            closeSubmenu();
                        }
                    }}
                >
                    <IconSlot node={node}/>
                    <span className={styles.label}>{node.label}</span>
                    {node.shortcut && <span className={styles.shortcut}>{node.shortcut}</span>}
                    <span className={styles.arrow} aria-hidden="true">›</span>
                </button>
            }
        >
            <MenuPanel
                items={node.children ?? []}
                onSelect={onSelect}
                onCloseAll={onCloseAll}
                onClose={closeSubmenu}
                ariaLabel={node.label}
            />
        </HoverContainer>
    );
}

/**
 * 菜单面板：卡片 + 键盘导航 + 内部子菜单（同一份递归渲染）。
 *
 * 键盘约定：
 * - ↑ / ↓ / Home / End 在可选项之间移动焦点；
 * - → 展开子菜单，← 收起当前层回到父级；
 * - Enter / Space 走原生按钮点击（叶子执行命令，父项展开）；
 * - Escape / Tab 关闭整条菜单。
 */
export function MenuPanel({items, onSelect, onCloseAll, onClose, ariaLabel}: MenuPanelProps) {
    const panelRef = useRef<HTMLDivElement>(null);
    /** 同一层只允许一个子菜单展开，避免两个浮层叠在一起 */
    const [openSubId, setOpenSubId] = useState<string | null>(null);

    /* 打开时把焦点放到第一项：Hover 用户看不到焦点环；键盘用户可直接上下选择 */
    useEffect(() => {
        const panel = panelRef.current;
        if (!panel) return;
        const first = collectRows(panel)[0];
        (first ?? panel).focus({preventScroll: true});
    }, []);

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const rows = collectRows(panelRef.current);
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const index = active ? rows.indexOf(active) : -1;

        switch (event.key) {
            case 'ArrowDown': {
                event.preventDefault();
                event.stopPropagation();
                if (rows.length === 0) break;
                rows[(index + 1 + rows.length) % rows.length]?.focus({preventScroll: true});
                break;
            }
            case 'ArrowUp': {
                event.preventDefault();
                event.stopPropagation();
                if (rows.length === 0) break;
                const next = index <= 0 ? rows.length - 1 : index - 1;
                rows[next]?.focus({preventScroll: true});
                break;
            }
            case 'Home': {
                event.preventDefault();
                event.stopPropagation();
                rows[0]?.focus({preventScroll: true});
                break;
            }
            case 'End': {
                event.preventDefault();
                event.stopPropagation();
                rows[rows.length - 1]?.focus({preventScroll: true});
                break;
            }
            case 'Escape': {
                event.preventDefault();
                event.stopPropagation();
                onCloseAll();
                break;
            }
            case 'ArrowLeft': {
                if (!onClose) break;
                event.preventDefault();
                event.stopPropagation();
                onClose();
                break;
            }
            case 'Tab': {
                /* 菜单是瞬态浮层：Tab 离开就整体关闭，不把焦点困在 portal 里 */
                onCloseAll();
                break;
            }
            default:
                break;
        }
    };

    return (
        <div
            ref={panelRef}
            role="menu"
            aria-label={ariaLabel}
            tabIndex={-1}
            className={styles.panel}
            onKeyDown={onKeyDown}
        >
            {items.map((node) => {
                if (node.type === 'divider') {
                    return <div key={node.id} className={styles.divider} role="separator"/>;
                }
                if (node.children && node.children.length > 0) {
                    return (
                        <SubmenuRow
                            key={node.id}
                            node={node}
                            open={openSubId === node.id}
                            onOpenChange={(open) =>
                                setOpenSubId((current) => (open ? node.id : current === node.id ? null : current))
                            }
                            onSelect={onSelect}
                            onCloseAll={onCloseAll}
                        />
                    );
                }
                return (
                    <LeafRow
                        key={node.id}
                        node={node}
                        onSelect={onSelect}
                        onHover={() => setOpenSubId(null)}
                    />
                );
            })}
        </div>
    );
}
