import {useLayoutEffect, useState, type RefObject} from 'react';

/**
 * 弹层方向：
 * - `bottom-start`：顶级菜单，从触发按钮下方展开；
 * - `right-start`：子菜单，从父级菜单项右侧展开。
 */
export type MenuPlacement = 'bottom-start' | 'right-start';

/** 弹层的内联定位样式（`position: fixed`，坐标由视口矩形算出） */
export interface FloatingStyle {
    position: 'fixed';
    top: number;
    left: number;
    visibility?: 'hidden';
}

/** 与视口边缘至少保留的距离 */
const VIEWPORT_MARGIN = 8;
/** 子菜单与父级菜单项的垂直对齐偏移 */
const SUBMENU_ALIGN_OFFSET = 4;

/**
 * 手写定位（不引入 Floating UI 一类依赖）。
 *
 * 在**绘制前**用 `useLayoutEffect` 算好位置，避免弹层先出现在 (0,0) 再跳动；
 * 越界时：
 * - 向下展开放不下 → 翻转到触发点上方；
 * - 向右展开放不下 → 翻转到左侧；
 * - 两侧都放不下 → 贴住视口边缘并允许滚动（面板自己的 max-height / overflow 兜底）。
 *
 * 同时监听 `resize`、全局 `scroll` 与弹层自身尺寸变化（字体加载 / 子菜单变宽）。
 */
export function useFloatingPosition(
    referenceRef: RefObject<HTMLElement | null>,
    floatingRef: RefObject<HTMLElement | null>,
    open: boolean,
    placement: MenuPlacement,
): FloatingStyle {
    const [style, setStyle] = useState<FloatingStyle>({
        position: 'fixed',
        top: 0,
        left: 0,
        visibility: 'hidden',
    });

    useLayoutEffect(() => {
        if (!open) return;
        const panel = floatingRef.current;
        if (!panel) return;

        const update = () => {
            const reference = referenceRef.current;
            const floating = floatingRef.current;
            if (!reference || !floating) return;

            const rect = reference.getBoundingClientRect();
            const width = floating.offsetWidth;
            const height = floating.offsetHeight;
            const viewportWidth = window.innerWidth;
            const viewportHeight = window.innerHeight;

            let top: number;
            let left: number;

            if (placement === 'bottom-start') {
                top = rect.bottom + 2;
                left = rect.left;
                if (top + height > viewportHeight - VIEWPORT_MARGIN) {
                    const flipped = rect.top - height - 2;
                    top =
                        flipped >= VIEWPORT_MARGIN
                            ? flipped
                            : Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
                }
                left = Math.min(
                    Math.max(VIEWPORT_MARGIN, left),
                    Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN),
                );
            } else {
                top = rect.top - SUBMENU_ALIGN_OFFSET;
                left = rect.right;
                if (left + width > viewportWidth - VIEWPORT_MARGIN) left = rect.left - width;
                left = Math.max(
                    VIEWPORT_MARGIN,
                    Math.min(left, Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN)),
                );
                if (top + height > viewportHeight - VIEWPORT_MARGIN) {
                    top = Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
                }
            }

            setStyle({position: 'fixed', top: Math.round(top), left: Math.round(left)});
        };

        update();

        const observer =
            typeof ResizeObserver === 'function' ? new ResizeObserver(() => update()) : null;
        observer?.observe(panel);

        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        return () => {
            observer?.disconnect();
            window.removeEventListener('resize', update);
            window.removeEventListener('scroll', update, true);
        };
    }, [open, placement, referenceRef, floatingRef]);

    return style;
}
