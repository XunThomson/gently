import {lazy, Profiler, StrictMode, Suspense, type ProfilerOnRenderCallback} from "react";
import ReactDOM from "react-dom/client";
import {RouterProvider} from 'react-router';
import './assets/css/main.css'
import './i18n'
import {router} from "./router";
import {applyInitialTheme, ThemeProvider} from "./theme";
import {DesktopLyricsApp} from "./widgets/desktop-lyrics";
import {petDevToolsEnabled, petProductEnabled} from "./config/devFeatures";
import {installErrorOverlay} from "./utils/errorOverlay";
import {installBlankScreenWatchdog} from "./utils/blankScreenWatchdog";
import {installBackgroundKeepAlive} from "./utils/backgroundKeepAlive";
import {debugLog, installDebugHooks, traceRenderFrames} from "./utils/debugLog";
import {installBuiltinSlots} from "./design/install";
import {RootError} from "./components/ui/route-error";
import {preloadMainWindowBackground} from "./components/shell/background/preload";

/* 挂载前先注入主题变量，避免首屏闪烁 */
applyInitialTheme();
/* 长时间后台不被 WebView 冻结/丢弃（R144）：必须在首帧之前就持锁 */
installBackgroundKeepAlive();
/* 未捕获错误 / 未处理的 Promise 拒绝：显示可读的面板，而不是白屏（R137） */
installErrorOverlay();
/* R149：焦点/可见性/尺寸/加载方式探针；设置页可复制，重载后日志仍在 */
if (typeof window !== 'undefined' && !new URLSearchParams(window.location.search).get('window')) {
    installDebugHooks();
}
/* 设计系统槽位树：root 与内置贡献必须在首帧之前注册（router 的根元素是 <SlotRoot/>）。 */
installBuiltinSlots();
/**
 * 同一个前端产物服务三个窗口（`tauri.conf.json` 里各一个）：
 * - 主窗口：完整应用（路由 + 外壳 + 播放条）；
 * - `desktop-lyrics`：只渲染桌面歌词，不挂路由；
 * - `pet`：只渲染宠物（独立置顶小窗，主窗口最小化它也在）。
 * 用 query 区分而不是第二个 HTML 入口：构建配置只有一份，窗口 URL 也更直观。
 */
const windowMode =
    typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('window')
        : null;
const desktopLyricsMode = windowMode === 'desktop-lyrics';
const petWindowMode = petProductEnabled && windowMode === 'pet';
const petPanelMode = petProductEnabled && windowMode === 'pet-panel';
const petDevPanelMode = petDevToolsEnabled && windowMode === 'pet-dev-panel';

/* 主窗口尽早预热当前背景素材（IndexedDB → Blob / ObjectURL），与 React 启动并行；
   歌词 / 宠物 / 开发面板窗口不渲染主背景，不提前读。 */
if (!desktopLyricsMode && !petWindowMode && !petPanelMode && !petDevPanelMode) {
    preloadMainWindowBackground();
}

/* 宠物窗口按 `pet` 开发开关懒加载：生产构建里运行时、普通设置与 Studio 的导入都成为死代码。 */
const PetWindowApp = petProductEnabled
    ? lazy(() => import('./widgets/pet-window').then((module) => ({default: module.PetWindowApp})))
    : null;
const PetPanelApp = petProductEnabled
    ? lazy(() => import('./widgets/pet-panel').then((module) => ({default: module.PetPanelApp})))
    : null;
/* 开发面板只在 debug 构建里由宿主按需建窗；生产构建连这个 chunk 都没有。 */
const PetDevPanelApp = petDevToolsEnabled
    ? lazy(() => import('./widgets/pet-dev-panel').then((module) => ({default: module.PetDevPanelApp})))
    : null;

/* 给独立窗口打标记：整页要透明（见 assets/css/global.css），主窗口不受影响 */
if (desktopLyricsMode || petWindowMode || petPanelMode || petDevPanelMode) {
    document.documentElement.dataset.window = windowMode as string;
} else {
    /* 白屏看门狗只在主窗口装：歌词窗 / 宠物窗本来就是小块透明区域 */
    installBlankScreenWatchdog();
}

let reactCommits = 0;
/* React 渲染时间线：每次 commit 记 actual/base duration；前 60 次或明显慢的 commit 全记，
   之后只记 >=6ms 的，避免播放进度更新把 2000 条缓冲区刷满。 */
const onReactRender: ProfilerOnRenderCallback = (id, phase, actualDuration, baseDuration, startTime, commitTime) => {
    reactCommits += 1;
    if (reactCommits > 60 && actualDuration < 6 && phase !== 'mount') return;
    debugLog('react', 'commit', {
        id,
        phase,
        commit: reactCommits,
        actual: Math.round(actualDuration * 10) / 10,
        base: Math.round(baseDuration * 10) / 10,
        start: Math.round(startTime * 10) / 10,
        commitTime: Math.round(commitTime * 10) / 10,
    });
};

debugLog('react', 'createRoot');
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
        <Profiler id="gently-app" onRender={onReactRender}>
            <RootError>
                <ThemeProvider>
                    {desktopLyricsMode ? (
                        <DesktopLyricsApp/>
                    ) : petWindowMode && PetWindowApp ? (
                        <Suspense fallback={null}>
                            <PetWindowApp/>
                        </Suspense>
                    ) : petPanelMode && PetPanelApp ? (
                        <Suspense fallback={null}>
                            <PetPanelApp/>
                        </Suspense>
                    ) : petDevPanelMode && PetDevPanelApp ? (
                        <Suspense fallback={null}>
                            <PetDevPanelApp/>
                        </Suspense>
                    ) : (
                        <RouterProvider router={router}/>
                    )}
                </ThemeProvider>
            </RootError>
        </Profiler>
    </StrictMode>
);
debugLog('react', 'render() 已调用（等待 Profiler commit）');

/**
 * 收掉品牌启动屏（index.html 里的 `#boot-splash`）。
 *
 * 双 rAF：`root.render` 在并发模式下是**调度**而不是同步提交，单帧就撤遮罩会露出白底；
 * 两帧之后外壳已经挂上，再淡出。歌词 / 宠物窗口的启动屏在 index.html 里已按 query 移除，
 * 这里找不到节点就什么都不做。
 */
function dismissBootSplash(): void {
    const splash = document.getElementById('boot-splash');
    debugLog('boot', 'dismissBootSplash', {found: !!splash, ready: document.documentElement.dataset.ready ?? null});
    if (!splash) return;
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            splash.classList.add('is-hidden');
            /* 启动屏已淡出，恢复普通 body 样式；否则 is-resuming 的硬编码底色会盖住用户主题 */
            document.documentElement.classList.remove('is-resuming');
            debugLog('boot', '启动屏淡出', {ready: document.documentElement.dataset.ready ?? null});
            traceRenderFrames('splash-dismiss', 20);
            window.setTimeout(() => splash.remove(), 360);
        });
    });
}

dismissBootSplash();

/**
 * 安卓 `MainActivity.onResume` 的软通知（R139）：只强制一次重排/重绘，不 reload。
 *
 * 部分 WebView 在 `onPause → onResume` 后会保留一帧空白 surface；发一次 resize
 * 让布局层重新计算，同时把 data 标记改掉触发样式刷新。真正的播放恢复仍由
 * `useAudioEngine` 的 `visibilitychange` 负责（那里有超时与重新解析）。
 */
if (typeof window !== 'undefined') {
    window.addEventListener('gently:app:resume', () => {
        document.documentElement.dataset.resume = String(Date.now());
        window.dispatchEvent(new Event('resize'));
    });
}
