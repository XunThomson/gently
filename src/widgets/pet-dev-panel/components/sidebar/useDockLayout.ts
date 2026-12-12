import {useCallback, useEffect, useState} from 'react';
import {
    DEFAULT_DOCK_LAYOUT,
    loadDockLayout,
    moveDockCard,
    saveDockLayout,
    type DockCardId,
    type DockLayoutState,
} from './dock';

/**
 * 侧边栏停靠状态：区域顺序 + 折叠态，变更自动持久化。
 *
 * 放在页面层（`PetDevPanelApp`）持有，View 菜单与活动栏、拖拽共用同一份状态，
 * 不存在「菜单改了、侧边栏没同步」的副本。
 */
export function useDockLayout() {
    const [layout, setLayout] = useState<DockLayoutState>(() => loadDockLayout());

    useEffect(() => {
        saveDockLayout(layout);
    }, [layout]);

    const toggleCard = useCallback((id: DockCardId) => {
        setLayout((prev) => ({
            ...prev,
            collapsed: {...prev.collapsed, [id]: !prev.collapsed[id]},
        }));
    }, []);

    const moveCard = useCallback((activeId: string, overId: string) => {
        setLayout((prev) => {
            const next = moveDockCard(prev, activeId, overId);
            return next === prev ? prev : next;
        });
    }, []);

    const resetLayout = useCallback(() => setLayout(DEFAULT_DOCK_LAYOUT), []);

    return {layout, toggleCard, moveCard, resetLayout};
}
