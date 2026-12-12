import {createPortal} from 'react-dom';
import type {ReactNode} from 'react';
import {useFloatingPosition, type MenuPlacement} from './hooks/useFloatingPosition';
import {useMenuInteraction} from './hooks/useMenuInteraction';
import styles from './Menu.module.css';

export interface HoverContainerProps {
    /** 当前这一层菜单是否展开（受控） */
    open: boolean;
    /** 开合请求：Hover 延迟、外部点击、键盘都会走到这里 */
    onOpenChange: (open: boolean) => void;
    /** 顶级菜单向下展开；子菜单向右展开 */
    placement: MenuPlacement;
    /**
     * 是否响应 Hover 展开，默认 `true`（子菜单）。
     * 顶级菜单传 `false`：像 IDE 一样，只有「已经有菜单展开时」才跟随鼠标切换，
     * 冷启动时点一下才展开。
     */
    openOnHover?: boolean;
    /** 触发元素（按钮）。Hover 事件绑在外层包裹上，不要求触发元素转发 ref */
    trigger: ReactNode;
    /** 弹层内容（通常是 `<MenuPanel />`） */
    children: ReactNode;
    className?: string;
}

/**
 * 一层菜单的交互外壳：触发元素 + Portal 弹层 + 定位 + Hover 防抖 + 外部点击。
 *
 * 弹层固定渲染到 `document.body`（`React.createPortal`），因此不会被侧边栏 /
 * 布局容器的 `overflow: hidden` 裁剪，定位一律相对视口计算。
 */
export function HoverContainer({
                                   open,
                                   onOpenChange,
                                   placement,
                                   openOnHover = true,
                                   trigger,
                                   children,
                                   className,
                               }: HoverContainerProps) {
    const {
        triggerRef,
        panelRef,
        handleTriggerEnter,
        handleTriggerLeave,
        handlePanelEnter,
        handlePanelLeave,
    } = useMenuInteraction({open, onOpenChange});
    const style = useFloatingPosition(triggerRef, panelRef, open, placement);

    return (
        <>
            <div
                ref={triggerRef}
                className={[styles.host, className].filter(Boolean).join(' ')}
                onMouseEnter={openOnHover ? handleTriggerEnter : undefined}
                onMouseLeave={openOnHover ? handleTriggerLeave : undefined}
            >
                {trigger}
            </div>
            {open &&
                createPortal(
                    <div
                        ref={panelRef}
                        className={styles.portal}
                        data-placement={placement}
                        data-menu-portal=""
                        style={style}
                        onMouseEnter={handlePanelEnter}
                        onMouseLeave={handlePanelLeave}
                    >
                        {children}
                    </div>,
                    document.body,
                )}
        </>
    );
}
