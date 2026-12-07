/**
 * 前端可导出的调试日志（R149）。
 *
 * 为什么需要：Alt+Tab 回窗黑屏 / 播放状态错位这类问题，现场往往只持续 1–2 秒，
 * 截图和脚本都很难稳定复现。这里把**渲染流程**写成一条可导出的时间线：
 *
 * - boot：navigation.type / bootCount / 启动屏 / DOM readyState / 首屏尺寸；
 * - DOM：`html[class|data-*]`、`#boot-splash` 的 class / style / 移除；
 * - React：Profiler 的 mount/update commit（actual/base duration）；
 * - frames：focus / pageshow / visibility 后逐帧采样（splash、ready、shell、背景、
 *   `document.hasFocus()`、尺寸），能看出「黑屏」发生在哪一帧；
 * - window / router / shell / background / audio / core / event / history。
 *
 * 存储：sessionStorage 环形缓冲（默认 2000 条），同一个 WebView 会话重载后仍在；
 * 设置页可复制/下载，DevTools 里可 `__gentlyDebug.dump()`。
 * 只读本机运行时状态，不上报、不写数据库。
 */
export interface DebugEntry {
    /** Unix 毫秒 */
    at: number;
    /** 相对本次页面加载的毫秒（更适合作时间线） */
    rel: number;
    scope: string;
    message: string;
    data?: unknown;
}

const STORAGE_KEY = 'gently:debug-log:v1';
const MAX_ENTRIES = 2000;
const SESSION_START = typeof performance !== 'undefined' ? performance.now() : 0;
let installed = false;
let entries: DebugEntry[] = load();

function relNow(): number {
    return Math.round((typeof performance !== 'undefined' ? performance.now() : 0) - SESSION_START);
}

function load(): DebugEntry[] {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(
                (item): item is DebugEntry =>
                    !!item &&
                    typeof item === 'object' &&
                    typeof (item as DebugEntry).at === 'number' &&
                    typeof (item as DebugEntry).scope === 'string' &&
                    typeof (item as DebugEntry).message === 'string',
            )
            .map((item) => ({...item, rel: typeof item.rel === 'number' ? item.rel : 0}))
            .slice(-MAX_ENTRIES);
    } catch {
        return [];
    }
}

function persist(): void {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch {
        /* 配额 / 隐私模式：只保留内存里的，不影响功能 */
    }
}

function safeData(value: unknown): unknown {
    if (value === undefined) return undefined;
    try {
        /* 只保留结构化信息；循环引用 / 函数 / DOM 节点一律转成字符串 */
        return JSON.parse(JSON.stringify(value, (_key, item) => {
            if (typeof item === 'function') return '[function]';
            if (typeof item === 'bigint') return `${item}n`;
            return item;
        }));
    } catch {
        return String(value);
    }
}

/**
 * 记一条调试日志；`data` 会做一次安全序列化。
 *
 * `flush=false` 用于逐帧采样：先只进内存，采样结束再一次性写 sessionStorage，
 * 避免 40 帧连续 JSON.stringify 把主线程拖慢、反而制造卡顿。
 */
export function debugLog(scope: string, message: string, data?: unknown, flush = true): void {
    const entry: DebugEntry = {at: Date.now(), rel: relNow(), scope, message, data: safeData(data)};
    entries.push(entry);
    if (entries.length > MAX_ENTRIES) entries = entries.slice(-MAX_ENTRIES);
    if (flush) persist();
    /* 逐帧条目只进缓冲区/文件，不刷控制台——否则 40 帧会把 DevTools 刷爆 */
    if (scope !== 'frames') {
        /* eslint-disable-next-line no-console */
        console.info(`[gently +${entry.rel}ms ${scope}] ${message}`, data ?? '');
    }
}

/** 把 `flush=false` 期间积累的条目落盘。 */
export function flushDebugLog(): void {
    persist();
}

function header(): string {
    const nav = (() => {
        try {
            const entry = performance.getEntriesByType('navigation')[0] as
                | PerformanceNavigationTiming
                | undefined;
            return entry
                ? {
                      type: entry.type,
                      domInteractive: Math.round(entry.domInteractive),
                      domComplete: Math.round(entry.domComplete),
                      loadEventEnd: Math.round(entry.loadEventEnd),
                  }
                : null;
        } catch {
            return null;
        }
    })();
    return [
        '# gently debug log',
        `# generated: ${new Date().toISOString()}`,
        `# href: ${location.href}`,
        `# ua: ${navigator.userAgent}`,
        `# screen: ${screen.width}x${screen.height} dpr=${window.devicePixelRatio}`,
        `# window: ${window.innerWidth}x${window.innerHeight}`,
        `# navigation: ${JSON.stringify(nav)}`,
        `# visibility=${document.visibilityState} focus=${document.hasFocus()} readyState=${document.readyState}`,
        `# boot-count=${safeGet('gently:boot-count')} route-boot=${safeGet('gently:route-boot')}`,
        `# splash=${!!document.getElementById('boot-splash')} html.class=${document.documentElement.className}`,
        '',
    ].join('\n');
}

function safeGet(key: string): string {
    try {
        return sessionStorage.getItem(key) ?? 'null';
    } catch {
        return 'unavailable';
    }
}

/** 当前日志的纯文本形式（给「复制/下载调试日志」与现场排查用）。 */
export function dumpDebugLog(): string {
    return (
        header() +
        entries
            .map((entry) => {
                const time = new Date(entry.at).toISOString().slice(11, 23);
                const payload = entry.data === undefined ? '' : ` ${JSON.stringify(entry.data)}`;
                return `+${entry.rel}ms ${time} [${entry.scope}] ${entry.message}${payload}`;
            })
            .join('\n')
    );
}

function logFileName(): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return `gently-debug-${stamp}.txt`;
}

/** 下载一份日志文件（比剪贴板适合长日志）。 */
export function downloadDebugLog(): string {
    const name = logFileName();
    try {
        const blob = new Blob([dumpDebugLog()], {type: 'text/plain;charset=utf-8'});
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        debugLog('debug', '日志文件已导出', {name, bytes: blob.size});
    } catch (err) {
        debugLog('debug', '日志文件导出失败', {error: String(err)});
    }
    return name;
}

export function clearDebugLog(): void {
    entries = [];
    persist();
    debugLog('debug', '日志已清空');
}

/** 在 DevTools 里直接调用：`__gentlyDebug.dump()` / `__gentlyDebug.download()`。 */
export function installDebugConsoleBridge(): void {
    if (typeof window === 'undefined') return;
    (window as unknown as {__gentlyDebug?: unknown}).__gentlyDebug = {
        dump: dumpDebugLog,
        download: downloadDebugLog,
        clear: clearDebugLog,
        entries: () => entries.slice(),
        trace: (label = 'manual', frames = 30) => traceRenderFrames(label, frames),
    };
}

/**
 * 逐帧采样：focus / pageshow / visibility 之后调用。
 *
 * 每一帧记录：是否有启动屏、启动屏 class/opacity、`data-ready`、shell 形态、背景、
 * 尺寸、焦点/可见性。黑屏如果发生在第 2–5 帧，日志能直接对齐。
 */
export function traceRenderFrames(label: string, frames = 30): void {
    if (typeof window === 'undefined') return;
    let frame = 0;
    const tick = () => {
        const splash = document.getElementById('boot-splash');
        const splashStyle = splash ? getComputedStyle(splash) : null;
        const root = document.getElementById('root');
        debugLog(
            'frames',
            label,
            {
                frame,
                t: Math.round(performance.now ? performance.now() : 0),
                readyState: document.readyState,
                visibility: document.visibilityState,
                hasFocus: document.hasFocus(),
                size: `${window.innerWidth}x${window.innerHeight}`,
                ready: document.documentElement.dataset.ready ?? null,
                shell: document.documentElement.dataset.shell ?? null,
                videoBg: document.documentElement.dataset.videoBg ?? null,
                htmlClass: document.documentElement.className || null,
                splash: splash
                    ? {
                          cls: splash.className,
                          opacity: splashStyle?.opacity,
                          display: splashStyle?.display,
                          bg: splashStyle?.backgroundColor,
                      }
                    : null,
                rootChildren: root?.childElementCount ?? null,
                bodyBg: getComputedStyle(document.body).backgroundColor,
            },
            false,
        );
        frame += 1;
        if (frame < frames) {
            requestAnimationFrame(tick);
        } else {
            flushDebugLog();
        }
    };
    requestAnimationFrame(tick);
}

function snapshot(label: string, extra?: unknown): void {
    const splash = document.getElementById('boot-splash');
    debugLog('window', label, {
        inner: `${window.innerWidth}x${window.innerHeight}`,
        outer: `${window.outerWidth}x${window.outerHeight}`,
        visibility: document.visibilityState,
        hasFocus: document.hasFocus(),
        hidden: document.hidden,
        readyState: document.readyState,
        shell: document.documentElement.dataset.shell ?? null,
        ready: document.documentElement.dataset.ready ?? null,
        splash: !!splash,
        splashClass: splash?.className ?? null,
        resuming: document.documentElement.classList.contains('is-resuming'),
        ...(extra && typeof extra === 'object' ? extra : {}),
    });
}

/**
 * 安装窗口/渲染探针（只在该 WebView 首次加载时装一次）。
 *
 * 重点记录：`navigation.type`（reload / navigate）、bootCount、启动屏生命周期、
 * DOM 属性变化、焦点/可见性、尺寸，以及回窗后的逐帧采样。
 */
export function installDebugHooks(): void {
    if (installed || typeof window === 'undefined') return;
    installed = true;
    installDebugConsoleBridge();

    let navType = 'unknown';
    let navTiming: Record<string, number> | null = null;
    try {
        const nav = performance.getEntriesByType('navigation')[0] as
            | PerformanceNavigationTiming
            | undefined;
        navType = nav?.type ?? 'unknown';
        navTiming = nav
            ? {
                  responseStart: Math.round(nav.responseStart),
                  domInteractive: Math.round(nav.domInteractive),
                  domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
                  domComplete: Math.round(nav.domComplete),
                  loadEventEnd: Math.round(nav.loadEventEnd),
              }
            : null;
    } catch {
        /* 老 WebView 没有 Navigation Timing */
    }
    let bootCount = 1;
    try {
        bootCount = Number(sessionStorage.getItem('gently:boot-count') || '0') + 1;
        sessionStorage.setItem('gently:boot-count', String(bootCount));
    } catch {
        /* 隐私模式：只影响计数，不影响日志 */
    }
    const bootSplash = document.getElementById('boot-splash');
    const bootSplashStyle = bootSplash ? getComputedStyle(bootSplash) : null;
    debugLog('boot', '页面加载', {
        navType,
        navTiming,
        bootCount,
        bootedBefore: safeGet('gently:route-boot') === '1',
        resumingClass: document.documentElement.classList.contains('is-resuming'),
        splash: !!bootSplash,
        splashClass: bootSplash?.className ?? null,
        splashOpacity: bootSplashStyle?.opacity ?? null,
        splashDisplay: bootSplashStyle?.display ?? null,
        readyState: document.readyState,
        inner: `${window.innerWidth}x${window.innerHeight}`,
        dpr: window.devicePixelRatio,
        visibility: document.visibilityState,
        hasFocus: document.hasFocus(),
        href: location.href,
    });

    /* DOM 生命周期：启动屏 class / 移除、html 的 data-ready / data-shell / data-video-bg。
       这些正是「第二帧图标层 → 无背景页」之间发生的变化。 */
    /* 只观察 html 自身的属性，不要 `subtree:true`——那会把每个组件的 class
       变化都唤醒一次回调，反而拖慢要排查的渲染。 */
    const htmlObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            if (mutation.type !== 'attributes') continue;
            const target = mutation.target as HTMLElement;
            debugLog('dom', 'html 属性变化', {
                attr: mutation.attributeName,
                class: target.className || null,
                ready: target.dataset.ready ?? null,
                shell: target.dataset.shell ?? null,
                videoBg: target.dataset.videoBg ?? null,
            });
        }
    });
    htmlObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class', 'data-ready', 'data-shell', 'data-video-bg', 'style'],
    });

    let splashObserver: MutationObserver | null = null;
    const watchSplash = () => {
        const splash = document.getElementById('boot-splash');
        if (!splash || splashObserver) return;
        splashObserver = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type !== 'attributes') continue;
                debugLog('dom', '启动屏属性变化', {
                    attr: mutation.attributeName,
                    class: (mutation.target as HTMLElement).className || null,
                    style: (mutation.target as HTMLElement).getAttribute('style'),
                });
            }
        });
        splashObserver.observe(splash, {attributes: true, attributeFilter: ['class', 'style']});
    };
    watchSplash();
    const bodyObserver = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
            for (const removed of mutation.removedNodes) {
                if (removed instanceof HTMLElement && removed.id === 'boot-splash') {
                    debugLog('dom', '启动屏已移除');
                    splashObserver?.disconnect();
                    splashObserver = null;
                }
            }
            for (const added of mutation.addedNodes) {
                if (added instanceof HTMLElement && added.id === 'boot-splash') {
                    debugLog('dom', '启动屏已插入');
                    splashObserver?.disconnect();
                    splashObserver = null;
                    watchSplash();
                }
            }
        }
    });
    bodyObserver.observe(document.body, {childList: true});

    /* 首屏重绘 / LCP / 长任务：判断是「没画」还是「画得慢」 */
    try {
        const paintObserver = new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
                debugLog('perf', entry.name, {
                    start: Math.round(entry.startTime),
                    duration: Math.round(entry.duration),
                });
            }
        });
        paintObserver.observe({type: 'paint', buffered: true});
        paintObserver.observe({type: 'largest-contentful-paint', buffered: true});
        paintObserver.observe({type: 'longtask', buffered: true});
    } catch {
        /* 宿主不支持这些 entry 类型：跳过 */
    }

    window.addEventListener('focus', () => {
        snapshot('focus');
        traceRenderFrames('focus', 40);
    });
    window.addEventListener('blur', () => snapshot('blur'));
    document.addEventListener('visibilitychange', () => {
        snapshot('visibilitychange');
        if (document.visibilityState === 'visible') traceRenderFrames('visible', 40);
    });
    window.addEventListener('pageshow', (event) => {
        snapshot('pageshow');
        debugLog('window', 'pageshow.persisted', {persisted: event.persisted});
        traceRenderFrames('pageshow', 24);
    });
    window.addEventListener('pagehide', (event) => {
        snapshot('pagehide');
        debugLog('window', 'pagehide.persisted', {persisted: event.persisted});
    });
    window.addEventListener('beforeunload', () => snapshot('beforeunload'));
    document.addEventListener('freeze', () => snapshot('freeze'));
    document.addEventListener('resume', () => {
        snapshot('resume');
        traceRenderFrames('resume', 24);
    });
    window.addEventListener('resize', debounce(() => snapshot('resize'), 200));
    window.addEventListener('error', (event) => {
        debugLog('error', 'window.error', {message: event.message, filename: event.filename, line: event.lineno});
    });
    window.addEventListener('unhandledrejection', (event) => {
        debugLog('error', 'unhandledrejection', {reason: String(event.reason)});
    });
    if (document.fonts?.ready) {
        void document.fonts.ready.then(() => debugLog('perf', '字体就绪'));
    }
    /* Vite 开发态：如果是 HMR 触发的整页重载，这里会留下原因（改源码时最常见） */
    if (import.meta.hot) {
        debugLog('vite', 'HMR 已连接');
        import.meta.hot.on('vite:beforeFullReload', (payload: unknown) => {
            debugLog('vite', 'beforeFullReload（即将整页重载）', {payload});
        });
    }
    debugLog('boot', '调试探针已安装', {bootCount, navType});
    traceRenderFrames('boot', 16);
}

function debounce(fn: () => void, ms: number): () => void {
    let timer = 0;
    return () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(fn, ms);
    };
}
