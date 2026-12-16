import {lazy, Suspense, useEffect, useRef, useState} from "react";
import {Outlet, useLocation} from "react-router";
import {LMRLayout, TMBLayout} from "./components/layout";
import {BackgroundVideo} from "./components/shell/background";
import {MiniPlayer} from "./components/shell/mini-player";
import {MobileShell} from "./components/shell/mobile";
import {Slot} from "./design";
import {RouteError} from "./components/ui/route-error";
import {TitleBar} from "./components/shell/title-bar";
import {Sidebar} from "./components/shell/sidebar";
import {PlayerBar} from "./components/shell/player-bar";
import {appRoutes, buildMenuRoutes} from "./router/meta.tsx";
import {devPagesEnabled, petProductEnabled} from "./config/devFeatures";
import {usePlayerEngine} from "./hooks/usePlayerEngine";
import {useAudioEngine} from "./hooks/useAudioEngine";
import {useDownloadEngine} from "./hooks/useDownloadEngine";
import {useSkinBackground} from "./hooks/useSkinBackground";
import {useDesktopLyricsBridge} from "./hooks/useDesktopLyricsBridge";
import {usePetWindowBridge} from "./hooks/usePetWindowBridge";
import {useSleepTimer} from "./hooks/useSleepTimer";
import {useShellMode} from "./hooks/useShellMode";
import {useCompactLayout} from "./hooks/useCompactLayout";
import {useClampedShell} from "./hooks/useClampedShell";
import {useActions, store, useSelect} from "./store";
import {isHost, probeCore, windowService} from "./services";
import {rememberLastRoute} from "./utils/lastRoute";
import {writeLastPlayback} from "./utils/lastPlayback";
import {debugLog} from "./utils/debugLog";
import {useTheme} from "./theme";
import './App.css';

/**
 * 宠物 2.0 是开发态功能（`pet` dev feature）：生产构建里 `petProductEnabled` 为 false，
 * 这里不会产出宠物宿主 chunk；Studio 的开发窗口仍由 main.tsx 单独懒加载。
 */
const PetHost = petProductEnabled
    ? lazy(() => import('./pet/PetHost').then((module) => ({default: module.PetHost})))
    : null;

/**
 * 应用外壳：动态背景 / 标题栏 / 侧边导航 + 路由内容 / 播放条。
 * 布局尺寸取自「主题配置 + 主题市场预设」解析后的结果，因此预设可以改变密度。
 *
 * 窗口尺寸决定外壳形态（`useShellMode`）：
 * - 完整界面 / 紧凑界面（侧栏收成图标栏）仍走同一套路由与播放条；
 * - 迷你播放器替换整个外壳，只保留封面、标题、控制、进度与歌词。
 *   在桌面端点「展开」会把窗口恢复成普通尺寸；浏览器预览里没有原生窗口，
 *   用一个本地开关回到完整界面（形态再次变化时重新按断点判定）。
 */
export default function App() {
    const {config, skin: activeSkin} = useTheme();
    const {titleBar, sidebar, playerBar} = config.components;
    const {applySkinBackground} = useSkinBackground();
    const lastSkinId = useRef<string | null>(null);
    const {load: loadCollection} = useActions().collection;
    const {load: loadPlugins} = useActions().plugin;
    /* 下载任务也要在启动时加载：业务列表的「已下载」标记依赖它，不能等用户先点开下载页 */
    const {load: loadDownloads} = useActions().download;
    const mode = useShellMode();
    /* 480–960 的窄桌面：侧栏收图标栏、标题栏收品牌文字（不是外壳形态变化） */
    const compact = useCompactLayout();
    /* 换页时复位路由错误边界（R137）：某一页渲染抛错不该连累之后打开的页面 */
    const location = useLocation();
    /* WebView 重载（后台久了被丢弃/恢复）时回到原页：只记 pathname+search，
       不跨冷启动（sessionStorage），见 `utils/lastRoute.ts` */
    useEffect(() => {
        rememberLastRoute(`${location.pathname}${location.search}`);
        debugLog('router', 'route', {path: location.pathname, search: location.search});
    }, [location.pathname, location.search]);

    /**
     * 后台/进程被杀前的最后快照（R145）。
     *
     * 路由快照每 20s 刷新一次（避免「路由变了但时间戳很旧」→ 重启被判成冷启动）；
     * 页面进入后台 / 被关闭时再写一次播放进度，进程被杀后重开能接着播。
     */
    useEffect(() => {
        const path = `${location.pathname}${location.search}`;
        const remember = () => rememberLastRoute(path);
        const save = () => {
            remember();
            const state = store.getState().player;
            if (state.current) writeLastPlayback({track: state.current, position: state.elapsed});
        };
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') save();
        };
        const timer = window.setInterval(remember, 20_000);
        window.addEventListener('pagehide', save);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('pagehide', save);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [location.pathname, location.search]);
    /* 回到前台时主动唤醒一次主窗口（R145）：长时间后台后 WebView2 有时要等
       第一个输入事件才恢复交互；show + setFocus 提前把它叫醒。 */
    useEffect(() => {
        const wake = () => {
            if (document.visibilityState !== 'visible') return;
            /* 已经拿到系统焦点（Alt+Tab 的正常结果）就不要再 setFocus：
               G91 的教训是，对未最小化窗口反复 restore/setFocus 会惊动 WebView2，
               恢复过程被误当成一次页面重载。只有「可见但没焦点」才需要叫一次。 */
            if (document.hasFocus()) {
                debugLog('focus', '可见且已有焦点，跳过 wake');
                return;
            }
            debugLog('focus', '可见但无焦点，调用 wakeMainWindow');
            void windowService.wakeMainWindow();
            window.dispatchEvent(new Event('resize'));
        };
        document.addEventListener('visibilitychange', wake);
        return () => document.removeEventListener('visibilitychange', wake);
    }, []);

    /* R146 的「点回主窗口就收起面板」已移除（R150）：面板现在是普通窗口，
       可以留在主窗口旁边，失焦不自动隐藏；收起只由它自己的关闭按钮触发。 */

    /* R146：Alt+Tab 回窗口时有时先看到一帧黑/旧 surface（WebView2 合成层）。
       焦点事件本身不保证触发 visibilitychange，这里主动强制一次布局/重绘。 */
    useEffect(() => {
        const repaint = () => {
            debugLog('focus', 'focus 强制重绘', {
                inner: `${window.innerWidth}x${window.innerHeight}`,
                visibility: document.visibilityState,
            });
            document.documentElement.dataset.focusTick = String(Date.now());
            window.dispatchEvent(new Event('resize'));
            requestAnimationFrame(() => {
                window.dispatchEvent(new Event('resize'));
            });
        };
        window.addEventListener('focus', repaint);
        return () => window.removeEventListener('focus', repaint);
    }, []);

    /* 外壳本身永远不该被滚动：被浏览器滚走就是「白屏 + 回不来」（R137，见 hook 注释） */
    const shellRef = useClampedShell();

    /* 皮肤切换时自动应用主题包自带的背景。首屏跳过，避免把用户上次微调好的背景
       参数覆盖成皮肤默认值；之后从设置、主题市场或核心恢复触发的切换都走同一条路。 */
    useEffect(() => {
        if (lastSkinId.current === null) {
            lastSkinId.current = activeSkin.id;
            return;
        }
        if (lastSkinId.current === activeSkin.id) return;
        lastSkinId.current = activeSkin.id;
        void applySkinBackground(activeSkin);
    }, [activeSkin, applySkinBackground]);

    /* 首次成功挂载后打标记（R139）：白屏看门狗据此区分「启动中」与「真的白屏」。
       之前看门狗在启动空档里也可能判定，退后台回来时更容易误报。 */
    useEffect(() => {
        document.documentElement.dataset.ready = '1';
        debugLog('boot', 'App 首次挂载完成', {mode, inner: `${window.innerWidth}x${window.innerHeight}`});
    }, []);
    useEffect(() => {
        debugLog('shell', 'App 使用外壳', {mode, compact, path: location.pathname});
    }, [mode, compact, location.pathname]);

    /* 浏览器预览没有原生窗口可 resize：展开后先用本地开关回到完整界面；
       形态变化（如再次跨过断点）才清除，避免每个像素的 resize 都重渲染外壳。 */
    const [forceRegular, setForceRegular] = useState(false);
    useEffect(() => {
        setForceRegular(false);
    }, [mode]);

    useAudioEngine();
    usePlayerEngine();
    useDownloadEngine();
    /* 定时关闭引擎：监测计时状态，到点暂停播放 */
    useSleepTimer();
    /* 主窗口 → 桌面歌词窗口的状态桥（仅 Tauri 宿主；浏览器下是空操作） */
    useDesktopLyricsBridge();

    /* 收藏/歌单与音源列表都是全局数据（侧边栏、音源筛选常驻），启动时各加载一次 */
    useEffect(() => {
        void loadCollection();
        void loadPlugins();
        void loadDownloads();
    }, [loadCollection, loadPlugins, loadDownloads]);

    /* 启动即探测本机核心：UI 据此判断是否运行在桌面宿主（浏览器预览时为不可用，退回 mock） */
    useEffect(() => {
        void probeCore();
    }, []);

    /**
     * 宠物（实验，默认关）。
     *
     * 宠物住在**独立窗口**（`tauri.conf.json` 的 `pet`）里，而不是主窗口的一块浮层：
     * 这样主窗口最小化/被盖住时宠物还在，位置也不再受主窗口边界限制。
     * 主窗口这边只负责两件事：
     *   1. 开关 ↔ 窗口可见性对齐（打开就显示、关掉就隐藏）；
     *   2. 把只读播放快照 + 宠物 revision 推给宠物窗口（那个 WebView 没有 store）。
     *
     * 关着的时候**什么都不做**：窗口是隐藏的，不 tick、不占电。
     */
    const petEnabled = useSelect((s) => s.ui.petEnabled);
    /** 设置页改过宠物（安装/切换/卸载）后 +1 → 宠物窗口据此重挂渲染器 */
    const petRevision = useSelect((s) => s.ui.petRevision);
    /** 夜间柔光：浅色主题白色面积大，按用户偏好把整屏压暗一点（0 = 关闭） */
    const screenDim = useSelect((s) => s.ui.screenDim);
    /* 手机端没有「独立宠物窗口」这种东西（P4 才谈替代方案），所以桥直接不启用 */
    usePetWindowBridge(petProductEnabled && petEnabled && mode !== "mobile", petRevision);

    const restoreFull = () => {
        void windowService.restoreFromMini();
        if (!isHost()) setForceRegular(true);
    };

    if (mode === "mobile") {
        /* 手机外壳：导航在左侧抽屉，路由 / store / 服务层与桌面完全共用 */
        return (
            <div className="app" data-shell="mobile" data-theme-route={location.pathname} ref={shellRef}>
                <BackgroundVideo/>
                <div className="app__content">
                    <MobileShell/>
                </div>
                <Slot name="shell.overlays"/>
                <div className="app__screen-dim" style={{opacity: screenDim / 100}} aria-hidden="true"/>
            </div>
        );
    }

    /**
     * 沉浸页（R146）：**按路由**独占整个窗口，而不是按窗口尺寸。
     *
     * 它没有侧边栏 / 标题栏 / 播放条，内容区只有页面本身；页面自己提供传输控件与
     * 右上角收纳入口。放在 mini 分支之前：沉浸页即使在很窄的窗口里也不该被迷你播放器替换。
     */
    if (devPagesEnabled && location.pathname.startsWith('/immersion')) {
        return (
            <div className="app" data-shell="immersion" data-theme-route={location.pathname} ref={shellRef}>
                <div className="app__content">
                    <RouteError key={location.pathname}>
                        <Outlet/>
                    </RouteError>
                </div>
                <Slot name="shell.overlays"/>
                <div className="app__screen-dim" style={{opacity: screenDim / 100}} aria-hidden="true"/>
            </div>
        );
    }

    if (mode === "mini" && !forceRegular) {
        return (
            <div className="app" data-shell="mini" data-theme-route={location.pathname} ref={shellRef}>
                <BackgroundVideo/>
                <div className="app__content">
                    <MiniPlayer onExpand={restoreFull}/>
                </div>
                <Slot name="shell.overlays"/>
                <div className="app__screen-dim" style={{opacity: screenDim / 100}} aria-hidden="true"/>
            </div>
        );
    }

    return (
        <div className="app" data-shell={mode} data-theme-route={location.pathname} ref={shellRef}>
            <BackgroundVideo/>

            <div className="app__content">
                <TMBLayout
                    config={{
                        gap: 0,
                        top: {size: "fixed", value: titleBar.height, resizable: false, scroll: false},
                        main: {size: "ratio", value: 1, resizable: false},
                        bottom: {size: "fixed", value: playerBar.height, resizable: false, scroll: false},
                    }}
                    top={
                        <TitleBar
                            compact={compact}
                            extraActions={<Slot name="shell.titlebar.actions"/>}
                        />
                    }
                    main={
                        <LMRLayout
                            config={{
                                gap: 0,
                                left: {
                                    size: "fixed",
                                    value: compact ? sidebar.compactWidth : sidebar.width,
                                    resizable: false,
                                    scroll: false,
                                },
                                main: {size: "ratio", value: 1, resizable: false},
                                right: {size: "hidden", resizable: false, scroll: false},
                            }}
                            left={
                                <Sidebar
                                    mainMenu={buildMenuRoutes(appRoutes)}
                                    compact={compact}
                                />
                            }
                            main={<RouteError key={location.pathname}><Outlet/></RouteError>}
                        />
                    }
                    bottom={<PlayerBar compact={compact}/>}
                />
            </div>

            {/* 全局二次确认（危险操作）：由 useConfirm() 触发；具体宿主由 shell.overlays 槽位贡献 */}
            <Slot name="shell.overlays"/>

            {/* 宠物宿主：只在开发名单开启时存在（生产不产出宠物 chunk） */}
            {PetHost && (
                <Suspense fallback={null}>
                    <PetHost/>
                </Suspense>
            )}

            {/* 夜间柔光覆盖层：pointer-events: none，只压暗不挡操作 */}
            <div className="app__screen-dim" style={{opacity: screenDim / 100}} aria-hidden="true"/>
        </div>
    );
}
