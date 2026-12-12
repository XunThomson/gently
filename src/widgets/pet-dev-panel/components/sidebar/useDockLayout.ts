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
        setLayout((prev) => {
            const collapsed = !prev.collapsed[id];
            return {
                ...prev,
                collapsed: {...prev.collapsed, [id]: collapsed},
                /* 展开时顺带显示侧边栏并聚焦到这张卡；收起时不动可见性 */
                visible: collapsed ? prev.visible : true,
                focused: collapsed ? prev.focused : id,
            };
        });
    }, []);

    /**
     * 活动栏点一个视图：
     * - 侧边栏隐藏 → 显示并聚焦 / 展开；
     * - 已聚焦且已展开 → 再点一次收起整个侧边栏；
     * - 其它 → 聚焦并展开（侧边栏保持显示）。
     */
    const activateCard = useCallback((id: DockCardId) => {
        setLayout((prev) => {
            if (!prev.visible) {
                return {
                    ...prev,
                    visible: true,
                    focused: id,
                    collapsed: {...prev.collapsed, [id]: false},
                };
            }
            if (prev.focused === id && !prev.collapsed[id]) {
                return {...prev, visible: false};
            }
            return {
                ...prev,
                focused: id,
                collapsed: {...prev.collapsed, [id]: false},
            };
        });
    }, []);

    const toggleVisible = useCallback(() => {
        setLayout((prev) => {
            const visible = !prev.visible;
            return {
                ...prev,
                visible,
                /* 重新显示时保证聚焦的视图是展开的，否则会出现「显示了但什么都没有」 */
                collapsed: visible
                    ? {...prev.collapsed, [prev.focused]: false}
                    : prev.collapsed,
            };
        });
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
