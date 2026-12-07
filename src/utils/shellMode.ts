/**
 * 窗口尺寸 → 外壳形态的裁决（纯函数，冒烟测试直接钉住）。
 *
 * 四种形态共用同一套断点，避免每个组件各自写一遍 `@media`：
 * - `regular`：完整界面（侧栏 + 标题栏 + 播放条）；
 * - `compact`：紧凑界面（侧栏收成图标栏、标题栏收起品牌文字）； (移除)
 * - `mini`：迷你播放器（整个外壳替换，只有封面 / 标题 / 控制 / 进度 / 歌词）；
 * - `mobile`：手机外壳（底部 tab + 单栏内容 + 常驻播放条），**不看尺寸，只看平台**。
 *
 * 没有尺寸（SSR、首帧、浏览器未挂载）时按 `regular` 处理：
 * 宁可多渲染一次完整界面，也不要在首帧闪一下迷你播放器。
 *
 * `mobile` 优先于尺寸：手机竖屏（约 412×915）本来会落进 `mini`，
 * 那是「把窗口缩小」的桌面语义，而不是「在手机上用」的意思。
 */
// export type ShellMode = 'regular' | 'compact' | 'mini' | 'mobile';
/**
 * 外壳形态。
 *
 * `immersion` 不由窗口尺寸推导：它是**路由驱动**的（`/immersion`），
 * 由 `App` 直接渲染独立外壳（见 R146）。其余三种仍由尺寸 / 平台决定。
 */
export type ShellMode = 'regular' | 'mini' | 'mobile' | 'immersion' ;


/// todo! 移除 compact 补充优先级补偿机制，优先级越高的优先展示，优先级低的给优先级高的让空间先隐藏，隐藏的item通过补偿的抽屉点击 ，mini 改为最小播放器 + 歌词 (歌词在height不足时隐藏起来)

/** 形态判定需要的平台（与 `utils/platform.ts` 的 `AppPlatform` 同构） */
export type ShellPlatform = 'desktop' | 'mobile';

export interface ShellBreakpoints {
    /** 宽低于此值进入紧凑模式（紧凑只由宽度决定；高度不足时直接进迷你） */
    compactWidth: number;
    /** 宽 / 高低于此值进入迷你播放器 */
    miniWidth: number;
    miniHeight: number;
}

export function resolveShellMode(
    width: number,
    height: number,
    breakpoints: ShellBreakpoints,
    platform: ShellPlatform = 'desktop',
): ShellMode {
    if (platform === 'mobile') return 'mobile';
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return 'regular';
    }
    if (width < breakpoints.miniWidth || height < breakpoints.miniHeight) return 'mini';
    // if (width < breakpoints.compactWidth) return 'compact';
    return 'regular';
}

/**
 * 带「上一次稳定形态」的裁决（R149）：尺寸不可用时**沿用上一形态**而不是回退
 * `regular`。窗口从遮挡 / 最小化恢复、WebView 刚重挂、首帧还没量到尺寸时，
 * `innerWidth/innerHeight` 可能是 0；以前这里按 regular 处理，等真实尺寸（例如
 * mini）到位后再切换，等于整棵外壳多渲染并重建一次，和合成层恢复撞在一起就是黑屏。
 */
export function resolveStableShellMode(
    previous: ShellMode,
    width: number,
    height: number,
    breakpoints: ShellBreakpoints,
    platform: ShellPlatform = 'desktop',
): ShellMode {
    if (
        platform !== 'mobile' &&
        (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
    ) {
        return previous;
    }
    return resolveShellMode(width, height, breakpoints, platform);
}
