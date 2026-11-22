import {useEffect, useLayoutEffect, useRef, useState, type RefObject} from 'react';

/**
 * 元素「可用宽度」的测量钩子（**容器**级，不是窗口级）。
 *
 * 空间不足的兜底必须按**这个元素实际拿到的宽度**来裁决：同一个列表在
 * 完整窗口 / 侧栏展开 / 沉浸页抽屉里拿到的宽度完全不同，用 `window.innerWidth`
 * 或 `@media` 都会判错（R146 的「表格在 900 宽窗口里错位」就是这么来的）。
 *
 * - 用 `ResizeObserver` 监听元素本身：窗口缩放、侧栏展开、抽屉打开都能收到；
 * - 浏览器不支持 `ResizeObserver` 时退回窗口 `resize`（老 WebView 兜底）；
 * - **在 layout effect 里同步量一次**：首帧就按真实宽度渲染，不会先闪一下
 *   「所有列都在、然后突然收起来」。
 *
 * 返回 0 表示还没测到（SSR / 首次渲染 / 元素未挂载）。调用方必须把 0 当作
 * 「无法裁决」而不是「宽度为 0」——否则服务端渲染或冒烟里会误判成要收纳一切。
 */
export function useElementWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
    const ref = useRef<T | null>(null);
    const [width, setWidth] = useState(0);

    /* SSR 没有 DOM，layout effect 会告警；浏览器里它能在绘制前量到宽度 */
    const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

    useIsomorphicLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;

        const read = () => {
            /* `clientWidth` 不含滚动条，正是内容可用的宽度；再退一步用 rect */
            const next = element.clientWidth || element.getBoundingClientRect().width;
            setWidth((prev) => (Math.abs(prev - next) < 0.5 ? prev : next));
        };

        read();

        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', read);
            return () => window.removeEventListener('resize', read);
        }

        const observer = new ResizeObserver(read);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    return [ref, width];
}

export default useElementWidth;
