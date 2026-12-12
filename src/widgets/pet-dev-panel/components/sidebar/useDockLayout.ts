import {useCallback, useEffect, useState} from 'react';
import {
    DEFAULT_DOCK_LAYOUT,
    collapseDockCard,
    expandDockCard,
    loadDockLayout,
    moveDockCard,
    saveDockLayout,
    type DockCardId,
    type DockLayoutState,
} from './dock';

/**
 * 侧边栏停靠状态：区域顺序 + 折叠态 + 可见性，变更自动持久化。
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
        setLayout((prev) =>
            prev.collapsed[id]
                ? {...expandDockCard(prev, id), visible: true}
                : collapseDockCard(prev, id),
        );
    }, []);

    /**
     * 活动栏点一个视图：
     * - 侧边栏隐藏 → 显示并聚焦 / 展开；
     * - 已聚焦且已展开 → 再点一次收起整个侧边栏；
     * - 其它 → 聚焦并展开（侧边栏保持显示）。
     */
    const activateCard = useCallback((id: DockCardId) => {
        setLayout((prev) => {
            if (!prev.visible) return {...expandDockCard(prev, id), visible: true};
            if (prev.focused === id && !prev.collapsed[id]) {
                return {...prev, visible: false};
            }
            return expandDockCard(prev, id);
        });
    }, []);

    const toggleVisible = useCallback(() => {
        setLayout((prev) =>
            prev.visible
                ? {...prev, visible: false}
                : {...expandDockCard(prev, prev.focused), visible: true},
        );
    }, []);

    const moveCard = useCallback((activeId: string, overId: string) => {
        setLayout((prev) => {
            const next = moveDockCard(prev, activeId, overId);
            return next === prev ? prev : next;
        });
    }, []);

    const resetLayout = useCallback(() => setLayout(DEFAULT_DOCK_LAYOUT), []);

    return {layout, toggleCard, activateCard, toggleVisible, moveCard, resetLayout};
}
