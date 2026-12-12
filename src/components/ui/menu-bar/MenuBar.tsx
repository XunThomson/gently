import {useState} from 'react';
import type {TopLevelMenu} from './types';
import {HoverContainer} from './HoverContainer';
import {MenuPanel} from './MenuList';
import styles from './Menu.module.css';

export interface MenuBarProps {
    menus: TopLevelMenu[];
    /** 叶子菜单项命令；调用方按 id 分发（菜单不持有业务逻辑） */
    onCommand: (id: string) => void;
    ariaLabel?: string;
}

/**
 * IDE 风格的顶级菜单栏。
 *
 * 行为刻意贴近 JetBrains / VS Code：
 * - 点一下展开，再点一下收起；
 * - 已经有菜单展开时，鼠标划过其他顶级项**立即切换**（不重新走延迟）；
 * - 面板内 Hover 子项展开子菜单，斜向移动有 300ms 容错；
 * - Escape / 外部点击 / Tab 关闭整条菜单。
 */
export function MenuBar({menus, onCommand, ariaLabel}: MenuBarProps) {
    const [openId, setOpenId] = useState<string | null>(null);

    const closeAll = () => setOpenId(null);

    return (
        <div className={styles.menuBar} role="menubar" aria-label={ariaLabel}>
            {menus.map((menu) => {
                const open = openId === menu.id;
                return (
                    <HoverContainer
                        key={menu.id}
                        open={open}
                        onOpenChange={(next) => setOpenId(next ? menu.id : null)}
                        placement="bottom-start"
                        openOnHover={false}
                        className={styles.menuHost}
                        trigger={
                            <button
                                type="button"
                                role="menuitem"
                                aria-haspopup="menu"
                                aria-expanded={open}
                                className={styles.menuButton}
                                data-open={open || undefined}
                                onClick={() => setOpenId(open ? null : menu.id)}
                                onMouseEnter={() => {
                                    /* 冷启动不抢开；已有菜单展开时跟随鼠标切换 */
                                    if (openId && openId !== menu.id) setOpenId(menu.id);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
                                        event.preventDefault();
                                        setOpenId(menu.id);
                                    }
                                    if (event.key === 'Escape' && open) {
                                        event.preventDefault();
                                        closeAll();
                                    }
                                }}
                            >
                                {menu.label}
                            </button>
                        }
                    >
                        <MenuPanel
                            items={menu.items}
                            onSelect={(id) => {
                                closeAll();
                                onCommand(id);
                            }}
                            onCloseAll={closeAll}
                            ariaLabel={menu.label}
                        />
                    </HoverContainer>
                );
            })}
        </div>
    );
}
