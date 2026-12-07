import {useSyncExternalStore} from 'react';
import {subscribeWindowSize} from './useWindowSize';

/**
 * 是否进入「窄桌面」布局（R149）。
 *
 * 这不是旧的 `compact` 外壳形态（那个已经移除）：它只负责一件事——
 * 窗口在 480–960 之间时把**侧边栏收成图标栏**、标题栏收起品牌文字。
 * 500px 的窗口如果还保留 232px 侧边栏，内容只剩 200px，任何页面都会被挤爆；
 * 这不改变路由 / 外壳类型 / 迷你判定，只是布局密度。
 */
const COMPACT_BELOW = 960;

function read(): boolean {
    if (typeof window === 'undefined') return false;
    const width = window.innerWidth;
    return width > 0 && width < COMPACT_BELOW;
}

export function useCompactLayout(): boolean {
    return useSyncExternalStore(subscribeWindowSize, read, () => false);
}

/** 供测试：与 hook 使用同一个断点。 */
export const compactLayoutBreakpoint = COMPACT_BELOW;
