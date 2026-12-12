import {useCallback, useEffect, useState} from 'react';
import {
    DEFAULT_DOCK_LAYOUT,
    activateDockCard,
    closeDockCard,
    loadDockLayout,
    moveDockItem,
    openDockCard,
    saveDockLayout,
    toggleOpenDockCard,
    toggleSideDock,
    type DockAreaId,
    type DockCardId,
    type DockItemId,
    type DockLayoutState,
    type DockSide,
} from './dock';

/**
 * 工具窗口状态：图标与面板共用同一份 zone 顺序与打开状态。
 *
 * - 点击图标：关闭→打开、打开未聚焦→聚焦、打开且聚焦→只关这一张；
 * - 每侧最多同时打开 N 张；最后一张关闭时侧边栏自然隐藏；
 * - 卡片标题不再有折叠箭头，关闭用标题栏的 ×。
 */
export function useDockLayout() {
    const [layout, setLayout] = useState<DockLayoutState>(() => loadDockLayout());

    useEffect(() => {
        saveDockLayout(layout);
    }, [layout]);

    /** 活动栏点击：打开 / 聚焦 / 逐级关闭 */
    const activateCard = useCallback((id: DockCardId) => {
        setLayout((prev) => activateDockCard(prev, id));
    }, []);

    /** 面板标题栏 ×：关闭这一张，焦点移交给仍在打开的另一张 */
    const closeCard = useCallback((id: DockCardId) => {
        setLayout((prev) => closeDockCard(prev, id));
    }, []);

    /** View 菜单 / 快捷键：无条件切换单张面板 */
    const toggleOpen = useCallback((id: DockCardId) => {
        setLayout((prev) => toggleOpenDockCard(prev, id));
    }, []);

    /** View 菜单的「左侧栏 / 右侧栏」：整侧关闭；为空时打开最近使用的一张 */
    const toggleSide = useCallback((side: DockSide) => {
        setLayout((prev) => toggleSideDock(prev, side));
    }, []);

    /**
     * 统一拖放：图标和卡片都调用这一个入口。
     * `beforeItem` 来自目标 item；图标与卡片顺序都会按同一份 zone 更新。
     */
    const moveItem = useCallback(
        (item: DockItemId, area: DockAreaId, beforeItem: DockItemId | null) => {
            setLayout((prev) => {
                const next = moveDockItem(prev, item, area, beforeItem);
                return next === prev ? prev : next;
            });
        },
        [],
    );

    /** 打开指定面板（供首次打开 / 空态入口使用） */
    const openCard = useCallback((id: DockCardId) => {
        setLayout((prev) => openDockCard(prev, id));
    }, []);

    const resetLayout = useCallback(() => setLayout(DEFAULT_DOCK_LAYOUT), []);

    return {
        layout,
        activateCard,
        closeCard,
        toggleOpen,
        toggleSide,
        moveItem,
        openCard,
        resetLayout,
    };
}
