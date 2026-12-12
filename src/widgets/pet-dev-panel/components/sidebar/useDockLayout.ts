import {useCallback, useEffect, useState} from 'react';
import {
    DEFAULT_DOCK_LAYOUT,
    areaOfItem,
    cardsOnSide,
    collapseDockCard,
    expandDockCard,
    loadDockLayout,
    moveDockItem,
    saveDockLayout,
    sideOfArea,
    type DockAreaId,
    type DockCardId,
    type DockItemId,
    type DockLayoutState,
    type DockSide,
} from './dock';

/**
 * 工具窗口停靠状态：图标与卡片共用同一份 zone 顺序，变更自动持久化。
 *
 * 所有「展开」都走 `expandDockCard`：它更新 MRU，并在超过
 * `DOCK_MAX_EXPANDED` 时收起最久未用的一张。
 */
export function useDockLayout() {
    const [layout, setLayout] = useState<DockLayoutState>(() => loadDockLayout());

    useEffect(() => {
        saveDockLayout(layout);
    }, [layout]);

    const toggleCard = useCallback((id: DockCardId) => {
        setLayout((prev) => {
            if (!prev.collapsed[id]) return collapseDockCard(prev, id);
            const area = areaOfItem(prev, id);
            const side = area ? sideOfArea(area) : 'left';
            const next = expandDockCard(prev, id);
            return {...next, visible: {...next.visible, [side]: true}};
        });
    }, []);

    /**
     * 活动栏点一个视图：
     * - 该侧隐藏 → 显示并聚焦 / 展开；
     * - 已聚焦且已展开 → 再点一次收起该侧；
     * - 其它 → 聚焦并展开（该侧保持显示）。
     */
    const activateCard = useCallback((id: DockCardId) => {
        setLayout((prev) => {
            const area = areaOfItem(prev, id);
            const side = area ? sideOfArea(area) : 'left';
            if (!prev.visible[side]) {
                const next = expandDockCard(prev, id);
                return {...next, visible: {...next.visible, [side]: true}};
            }
            if (prev.focused === id && !prev.collapsed[id]) {
                return {...prev, visible: {...prev.visible, [side]: false}};
            }
            const next = expandDockCard(prev, id);
            return {...next, visible: {...next.visible, [side]: true}};
        });
    }, []);

    const toggleVisible = useCallback((side: DockSide) => {
        setLayout((prev) => {
            if (prev.visible[side]) {
                return {...prev, visible: {...prev.visible, [side]: false}};
            }
            const cards = cardsOnSide(prev, side);
            const target = cards.includes(prev.focused) ? prev.focused : cards[0];
            const next = target ? expandDockCard(prev, target) : prev;
            return {...next, visible: {...next.visible, [side]: true}};
        });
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

    const resetLayout = useCallback(() => setLayout(DEFAULT_DOCK_LAYOUT), []);

    return {layout, toggleCard, activateCard, toggleVisible, moveItem, resetLayout};
}
