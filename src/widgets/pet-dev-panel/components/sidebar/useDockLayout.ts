import {useCallback, useEffect, useState} from 'react';
import {
    DEFAULT_DOCK_LAYOUT,
    cardsOnSide,
    collapseDockCard,
    expandDockCard,
    findDockSide,
    loadDockLayout,
    moveDockCard,
    moveDockCardToSide,
    saveDockLayout,
    type DockCardId,
    type DockLayoutState,
    type DockSide,
} from './dock';

/**
 * 侧边栏停靠状态：区域顺序 + 折叠态 + 左右可见性，变更自动持久化。
 *
 * 所有「展开」都走 `expandDockCard`：它会更新 MRU，并在超过
 * `DOCK_MAX_EXPANDED` 时收起最久未用的一张。后续把上限接进设置时，
 * 只需要改这一处入口。
 */
export function useDockLayout() {
    const [layout, setLayout] = useState<DockLayoutState>(() => loadDockLayout());

    useEffect(() => {
        saveDockLayout(layout);
    }, [layout]);

    const toggleCard = useCallback((id: DockCardId) => {
        setLayout((prev) => {
            if (!prev.collapsed[id]) return collapseDockCard(prev, id);
            const side = findDockSide(prev, id) ?? 'left';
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
            const side = findDockSide(prev, id) ?? 'left';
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

    const moveCard = useCallback((activeId: string, overId: string) => {
        setLayout((prev) => {
            const next = moveDockCard(prev, activeId, overId);
            return next === prev ? prev : next;
        });
    }, []);

    const moveCardSide = useCallback((id: DockCardId, side: DockSide) => {
        setLayout((prev) => {
            const next = moveDockCardToSide(prev, id, side);
            return next === prev ? prev : next;
        });
    }, []);

    const resetLayout = useCallback(() => setLayout(DEFAULT_DOCK_LAYOUT), []);

    return {layout, toggleCard, activateCard, toggleVisible, moveCard, moveCardSide, resetLayout};
}
