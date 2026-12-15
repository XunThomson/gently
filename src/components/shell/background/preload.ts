import {store} from '../../../store';
import {prefetchBackground} from '../../../services/backgroundMedia.service';
import {isMobilePlatform} from '../../../utils/platform';

/**
 * 主窗口启动预热当前背景素材。
 *
 * 只由 `main.tsx` 在主窗口（非歌词 / 宠物 / 开发面板窗口）调用：
 * 这些独立窗口不渲染主背景，提前读只会白读一份素材。
 * 这里只发起预热、不等待；`BackgroundVideo` 挂载后用同一缓存 / 同一个 in-flight 读取，
 * 不会产生第二次 IndexedDB 读取。桌面内置默认视频不在 IndexedDB 里，不在此预热。
 */
export function preloadMainWindowBackground(): void {
    const settings = store.getState().ui.background;
    const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    prefetchBackground(settings, {mobile: isMobilePlatform(), reduceMotion});
}
