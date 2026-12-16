/**
 * 冒烟测试：不依赖浏览器，验证「状态层逻辑」与「各组件可渲染」。
 *
 * 运行方式见 AGENTS.md：esbuild 打包到临时目录后由 node 执行。
 * 退出码非 0 表示有断言或渲染失败。
 */
import {renderToString} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import type {ReactNode} from 'react';

import i18n from '../src/i18n';
import {ThemeProvider} from '../src/theme';
import {
    desktopLyricsThemeVars,
    normalizeLayerOverrides,
    resolveAppearance,
    resolveLayers,
    resolveTheme,
    rewriteThemeAssetUrls,
    themeAssetVarName,
    themePresets,
} from '../src/theme';
import {activeUserSkinId, resolveActivePreset} from '../src/theme';
import {DEFAULT_PRESET_ID} from '../src/theme';
import {store, useActions} from '../src/store';
import {buildCssVars, themeConfig} from '../src/theme/tokens';
import {demoSourcesEnabled, demoSourcesReady, getActiveMusicSource, listMusicSources} from '../src/plugins';
import {catalogService, coreSystem, fileService, libraryService, oauthBegin, oauthCancel, oauthListen, oauthSignOut, oauthStatus, recommendService, skinService, windowService} from '../src/services';
import zh from '../src/i18n/locales/zh.json';
import en from '../src/i18n/locales/en.json';
import {CORE_ERROR_CODES} from '../src/api';
import {CORE_EVENTS, EVENT_NAME_PATTERN} from '../src/services/core.events';
import {
    PET_DRAGGING_EVENT,
    PET_HITBOX_EVENT,
    PET_LOCK_EVENT,
    PET_LOOK_EVENT,
    PET_MENU_EVENT,
    PET_PROFILE_EVENT,
    PET_ROAM_EVENT,
    PET_SIZE_EVENT,
    PET_WALK_EVENT,
    PET_WINDOW_EVENTS,
} from '../src/services/window.service';
import {
    DEFAULT_PET_SIZE,
    PET_DISPLAY_HEIGHT,
    PET_SIZE_MAX,
    PET_SIZE_MIN,
    clampPetSize,
    nextPetSize,
    parsePetSize,
    petWindowDimensions,
} from '../src/utils/petPresentation';
import {filterGroupsBySource, groupTracks} from '../src/utils/track';
import {currentLyricLine, toLyricLines} from '../src/utils/lyrics';
import {errorText} from '../src/i18n/errors';
import {coverStyle, trackCoverStyle} from '../src/utils/cover';
import {pickShuffleIndex} from '../src/utils/shuffle';
import {shouldRefreshStreamOnResume} from '../src/utils/playbackResume';
import type {Track, TrackQuality} from '../src/types';
import type {PluginSummary} from '../src/api';
import {rememberCoreSources as rememberCoreSourceList, isCoreSource} from '../src/services/core.sources';
import {canDownload} from '../src/hooks/useTrackActions';
import {isInDownloadQueue, trackReference} from '../src/utils/downloadQueue';
import {pickQuality, pickQualityWithFallback} from '../src/utils/quality';
import {playbackFailureText} from '../src/utils/playbackFailure';
import {isStalled, STALL_THRESHOLD_MS} from '../src/utils/playbackStall';
import {parseLastPlayback} from '../src/utils/lastPlayback';
import {readLastRoute, readRecentRoute, rememberLastRoute} from '../src/utils/lastRoute';
import {isKnownAppPath, restorePathOrFallback} from '../src/router/knownPath';
import {nowPlayingDragOpacity, shouldDismissNowPlaying} from '../src/utils/nowPlayingGesture';
import {createPlayerSlice} from '../src/store/slices/player.slice';
import {
    createBackgroundPreset,
    normalizeBackgroundOptions,
    normalizeBackgroundSettings,
} from '../src/utils/backgroundSettings';
import {parseExternalBackgroundPreset, exportExternalBackgroundPreset} from '../src/utils/backgroundPreset';
import {
    backgroundPreloadTarget,
    createBackgroundMediaCache,
    resolveBackgroundSource,
} from '../src/services/backgroundMedia.service';
import {wrapWebWallpaper} from '../src/utils/backgroundWeb';
import {
    normalizeWebPath,
    resolveWebAssetPath,
    rewriteCssAssets,
} from '../src/utils/wallpaperInline';
import {
    attachThemeCss,
    attachThemeImages,
    backgroundKindOfFile,
    isThemeImageFile,
    mergeSkinBackgroundOptions,
    pickSkinPackageFiles,
    readSkinBackgroundHint,
    skinBackgroundAssetId,
    themeAssetBasename,
} from '../src/utils/skinPackage';
import {canPreview, mediaKindOf, previewWindow, PREVIEW_SECONDS} from '../src/utils/discoverMedia';
import {appConfig} from '../src/config/app.config';
import {devPagesEnabled} from '../src/config/devPages';
import {DEV_FEATURES, petDevToolsEnabled, petProductEnabled} from '../src/config/devFeatures';
import {resolveShellMode, resolveStableShellMode} from '../src/utils/shellMode';
import {
    activeNavKey,
    MOBILE_HOME_PATH,
    mobileNavItems,
} from '../src/components/shell/mobile/nav';
import {MobileNavDrawer} from '../src/components/shell/mobile/MobileNavDrawer';
import {revealInDirAvailable} from '../src/services';
import {DataDirCard} from '../src/design/contributions/data-dir-card';
import {
    actionsColumn,
    albumColumn,
    artistColumn,
    durationColumn,
    indexColumn,
    mobileTrackColumns,
    sourceColumn,
    titleColumn,
} from '../src/config/table.config';
import {resolveColumns, type ColumnDef} from '../src/components/ui/data-table';
import {
    columnPriority,
    estimateTextWidth,
    parseColumnMinWidth,
    parseCssLength,
    resolveTableLayout,
} from '../src/components/ui/data-table/layout';
import {OverflowMenu} from '../src/components/ui/overflow-menu';
import {
    breadcrumbSegments,
    childPath,
    collapseBreadcrumb,
    parentPath,
    parsePathList,
    sanitizePath,
} from '../src/utils/pathInput';
import {pathMetricsSnapshot, recordPathMetric} from '../src/utils/pathMetrics';
import {RouteError} from '../src/components/ui/route-error';
import {MobileRowActions, RowActionsProvider} from '../src/components/ui/row-actions';
import {
    desktopWindowActionsAvailable,
    importAudioFiles,
    importProgress,
    installMediaActionHandler,
    playbackBannerKey,
    syncPlaybackBanner,
} from '../src/services';
import {lyricsScrollStep, lyricsScrollTarget} from '../src/utils/lyricsScroll';
import {allSkins, getThemeSkin, parseSkin, resolveTheme as resolveSkin, serializeSkin} from '../src/theme';
import type {ThemeSkin} from '../src/theme';

import {TitleBar, Toolbar} from '../src/components/shell/title-bar';
import {Sidebar} from '../src/components/shell/sidebar';
import {PlayerBar, shouldOpenNowPlaying} from '../src/components/shell/player-bar';
import {MiniPlayer} from '../src/components/shell/mini-player';
import {DesktopLyricsApp, LyricsLineView, type DesktopLyricsPayload} from '../src/widgets/desktop-lyrics';
import {desktopLyricsPayload} from '../src/hooks/useDesktopLyricsBridge';
import {
    defaultLyricsPosition,
    LYRICS_BOTTOM_MARGIN,
    placeLyrics,
} from '../src/utils/lyricsWindowPosition';
import {importNoteText, importProgressText, importedTracksOf} from '../src/utils/importNote';
import {lyricLineProgress} from '../src/utils/lyrics';
import {
    LYRICS_OFFSET_FINE_STEP_SEC,
    LYRICS_OFFSET_STEP_SEC,
    lyricsOffsetForKey,
} from '../src/utils/lyricsOffset';
import {
    appliedLyricsRef,
    clearLyricsChoice,
    rawTrackIdOf,
    readLyricsSync,
    saveLyricsChoice,
    saveLyricsQuery,
} from '../src/utils/lyricsSyncCache';
import {
    LYRICS_SETTINGS_KEY,
    readLyricsWindowSettings,
    writeLyricsWindowSettings,
} from '../src/utils/lyricsWindowSettings';
import {clearPets, listPets, PetHost, petPlaybackSnapshot, registerCorePet, registerPet} from '../src/pet';
import {
    PET_CARD_ACTIONS,
    PET_PANEL_SECTIONS,
    PET_SIZE_CONTROLS,
    isPetSurfaceOpen,
    nextPetSurface,
} from '../src/pet/core-pet';
import {BUILTIN_PET_SPEC} from '../src/pet/builtin';
import {planAtlas, frameBox, lookBox} from '../src/pet/frame-layout';
import {
    animationOpaqueRect,
    atlasBoundsToBox,
    bodyHitRect,
    lookOpaqueRect,
    measureAtlasAlpha,
    opaqueBoundsInRect,
    unionRect,
    type FrameAlphaBounds,
    type PixelRect,
} from '../src/pet/alpha-bounds';
import {hitAreaKey, hitAreaPayload} from '../src/pet/hit-areas';
import {
    PET_BUBBLE_TAIL_INSET,
    PET_HUD_GAP,
    PET_HUD_RESERVE,
    PET_WINDOW_MARGIN,
    bubbleTailOffset,
    layoutPetWindow,
    placePet,
    placePetPanel,
} from '../src/utils/petWindowPosition';
import {atlasDataUrl, atlasMime, backgroundToStrip, stripBackground} from '../src/pet/atlas-matte';
import {frameSourceRect} from '../src/pet/atlas-image';
import {payloadToSnapshot} from '../src/widgets/pet-window/types';
import {PET_ERROR_CODES, petService} from '../src/services/core.pet';
import {QueuePanel} from '../src/components/shell/player-bar/QueuePanel';
import {ActionsPanel} from '../src/components/shell/player-bar/ActionsPanel';
import {SourcePicker} from '../src/components/shell/player-bar/SourcePicker';
import {QualityPicker} from '../src/components/shell/player-bar/QualityPicker';
import {ConfirmDialog} from '../src/components/ui/dialog';
import {AlbumGrid} from '../src/components/ui/album-grid';
import {PlaylistGrid} from '../src/components/ui/playlist-grid';
import {ReasonChip} from '../src/components/ui/reason-chip';
import {buildMenuRoutes, appRoutes} from '../src/router/meta';

import RankingView from '../src/views/ranking';
import HotView from '../src/views/hot';
import {DiscoverPanel} from '../src/views/hot/components/DiscoverPanel';
import DownloadView from '../src/views/download';
import DownloadingView from '../src/views/download/downloading';
import DownloadedView from '../src/views/download/downloaded';
import LocalView from '../src/views/local';
import {ScanPanel} from '../src/views/local/components/ScanPanel';
import PluginView from '../src/views/plugin';
import {kindFromPath} from '../src/views/plugin/components/import-panel';
import {PluginSettings} from '../src/views/plugin/components/plugin-settings';
import RecentView from '../src/views/recent';
import SettingView from '../src/views/setting';
import ThemeView from '../src/views/theme';
import ThemeCustomizeView from '../src/views/theme/customize';
import FavoritesView from '../src/views/favorites';
import {SourceFavorites} from '../src/views/favorites/components/source-favorites';
import {CollectionPicker} from '../src/views/favorites/components/collection-picker';
import {Cover} from '../src/components/ui/cover';
import {qrSvgDataUrl} from '../src/views/plugin/components/qr-code';
import {DownloadMark} from '../src/components/ui/download-mark';
import PlaylistView from '../src/views/playlist';
import CollectionView from '../src/views/collection';
import NowPlayingView from '../src/views/now-playing';
import ImmersionView from '../src/views/immersion';
import {VinylStage} from '../src/components/vinyl/VinylStage';
import {appRoutes} from '../src/router/meta';
import {IconButton, SLOT_KINDS, Slot, SlotRegistry, SlotRoot, register} from '../src/design';
import type {SlotName} from '../src/design';
import {SlotScope} from '../src/design/slots/react';
import {registerShellContributions} from '../src/design/contributions/shell';
import {registerTitlebarContributions} from '../src/design/contributions/titlebar';
import {registerSettingsContributions} from '../src/design/contributions/settings';
import {MobileNowPlaying} from '../src/views/now-playing/mobile';
import {Lyrics} from '../src/components/ui/lyrics';
import {LyricsTools, initialSearchState} from '../src/views/now-playing/components/LyricsTools';
import {PlaybackTools} from '../src/views/now-playing/components/PlaybackTools';
import {
    cachedLyricSearchCount,
    clearCachedLyricSearch,
    readCachedLyricSearch,
    saveCachedLyricSearch,
} from '../src/utils/lyricsSearchCache';
import SearchView from '../src/views/search';
import {
    coreAlbum,
    coreAvailable,
    coreCreateDownload,
    coreListenDownloads,
    corePauseDownload,
    coreLoadFavorites,
    coreLoadLocal,
    coreLoadPlaylists,
    coreLoadRecent,
    coreLyrics,
    corePlaybackReport,
    coreResolveUrl,
    coreRecommendHome,
    coreSavePlaylist,
    coreSearch,
    coreSetFavorite,
    coreTopList,
    coreTopLists,
    coreTrackDetail,
    invokeCore,
} from '../src/services';

const failures: string[] = [];
const notes: string[] = [];

function check(name: string, condition: boolean, detail = ''): void {
    if (condition) {
        notes.push(`  ok   ${name}`);
    } else {
        failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
        notes.push(`  FAIL ${name}`);
    }
}

/* ---------------- 假宿主（把桌面端才走得到的分支也测掉） ---------------- */

const envelope = (data: unknown) => ({ok: true, data, traceId: 'fake'});
const failure = (code: string, message: string) => ({
    ok: false,
    error: {code, message},
    traceId: 'fake',
});

/**
 * 假宿主暴露给测试的句柄。
 *
 * `emit()` 走的是 Tauri 真实的事件投递路径：`plugin:event|listen` 登记回调 →
 * 后端 `window.__TAURI_INTERNALS__.runCallback(handlerId, eventData)` →
 * 我们的 `listenCore` 收到 `{event, id, payload}`。因此这里能测到**事件链路**，
 * 而不只是命令：下载进度、扫描进度、流式搜索的 partial/done 都在射程内。
 */
export interface FakeCoreHost {
    /** 从「后端」推一条事件给已订阅的处理器 */
    emit: (event: string, payload: unknown) => void;
    /** 前端订阅过的事件名（**历史**，用于断言事件名合法、且确实是契约里那些） */
    subscribedEvents: string[];
    /** **当前仍生效**的订阅（退订会移除）——等订阅要用它，不能用历史（否则上一轮的订阅会让等待假通过） */
    activeEvents: () => string[];
    /** 事件名不合法（Tauri 会拒绝）时记在这里——出现即失败 */
    invalidEvents: string[];
}

/**
 * 临时把 `window.__TAURI_INTERNALS__` 换成假实现，用完恢复现场。
 *
 * 冒烟跑在 Node（没有 Tauri），`coreAvailable()` 恒为 false，于是「核心优先读」
 * 「核心报错如实呈现」这些分支永远没被执行过。这里替换 `invoke` 与回调注册
 * （`transformCallback` / `runCallback`，语义照抄 tauri 的 `scripts/core.js`）——
 * `@tauri-apps/api` 正是转调它们，因此测的是我们自己的桥接与服务层，而不是另写一套假门面。
 *
 * `plugin:event|listen` 会照 Tauri 的规则校验事件名（只允许字母数字与 `- / : _`）：
 * 名字不合法就抛错并记进 `invalidEvents`——R27 那个「点号事件名让所有事件静默丢失」
 * 的 bug，在这里会立刻变成一条 FAIL。
 */
async function withFakeCore<T>(
    handler: (command: string, params: Record<string, unknown>, host: FakeCoreHost) => unknown,
    body: (host: FakeCoreHost) => Promise<T>,
): Promise<T> {
    const scope = globalThis as unknown as Record<string, unknown>;
    const original = scope.window;

    const callbacks = new Map<number, (data: unknown) => unknown>();
    const listeners = new Map<number, {event: string; handlerId: number}>();
    let nextId = 1;

    const host: FakeCoreHost = {
        subscribedEvents: [],
        invalidEvents: [],
        activeEvents: () => [...new Set([...listeners.values()].map((entry) => entry.event))],
        emit: (event, payload) => {
            for (const [eventId, listener] of listeners) {
                if (listener.event !== event) continue;
                callbacks.get(listener.handlerId)?.({event, id: eventId, payload});
            }
        },
    };

    scope.window = {
        ...(original as object | undefined),
        /* Node 里没有 window：桌面端代码用到的 window.* 要补上（timer 是最常用的一对） */
        setTimeout: (handler: () => void, timeout?: number) => globalThis.setTimeout(handler, timeout),
        clearTimeout: (handle: number) => globalThis.clearTimeout(handle),
        /* `@tauri-apps/api/event` 的 unlisten 会顺手叫一下这个内部对象（真实宿主里由
           tauri 的初始化脚本注入），假宿主给个空实现即可——订阅登记我们自己管 */
        __TAURI_EVENT_PLUGIN_INTERNALS__: {unregisterListener: () => undefined},
        __TAURI_INTERNALS__: {
            invoke: (command: string, args?: {command?: string; params?: Record<string, unknown>}) => {
                /* 两种调用形态：我们的 `core_invoke`（命令名在 args.command 里）
                   与 Tauri 自带插件（`@tauri-apps/api/event` 直接 invoke('plugin:event|listen', {...})，
                   参数就是 args 本身）。 */
                const wrapped = args?.command !== undefined;
                const name = String(wrapped ? args?.command : command);
                const params = ((wrapped ? args?.params : args) ?? {}) as Record<string, unknown>;

                /* Tauri 的事件通道（`@tauri-apps/api/event` 直接用这些名字） */
                if (name === 'plugin:event|listen') {
                    const event = String((params as {event?: unknown}).event ?? '');
                    const handlerId = Number((params as {handler?: unknown}).handler);
                    if (!EVENT_NAME_PATTERN.test(event)) {
                        host.invalidEvents.push(event);
                        throw new Error(`only alphanumeric, '-', '/', ':', '_' permitted for event names: ${event}`);
                    }
                    const eventId = nextId++;
                    listeners.set(eventId, {event, handlerId});
                    host.subscribedEvents.push(event);
                    return Promise.resolve(eventId);
                }
                if (name === 'plugin:event|unlisten') {
                    const eventId = Number((params as {eventId?: unknown}).eventId);
                    listeners.delete(eventId);
                    return Promise.resolve(null);
                }
                if (name === 'plugin:event|emit') return Promise.resolve(null);

                return Promise.resolve(handler(name, params, host));
            },
            transformCallback: (callback: (data: unknown) => unknown, once = false) => {
                const identifier = nextId++;
                callbacks.set(identifier, (data) => {
                    if (once) callbacks.delete(identifier);
                    return callback(data);
                });
                return identifier;
            },
            unregisterCallback: (identifier: number) => callbacks.delete(identifier),
            runCallback: (identifier: number, data: unknown) => callbacks.get(identifier)?.(data),
        },
    };

    try {
        return await body(host);
    } finally {
        if (original === undefined) delete scope.window;
        else scope.window = original;
    }
}

/** 流式搜索用例的固定关键词与 searchId（假宿主 `catalog.search` 与测试推事件时共用） */
const STREAM_SEARCH_KEYWORD = '假宿主流式搜索';
/** 竞态用例：事件在 `catalog.search` 返回**之前**就到达（本地插件几乎瞬时） */
const STREAM_RACE_KEYWORD = '假宿主竞态搜索';
const STREAM_SEARCH_ID = 'search-fake-1';

/**
 * 等挂起的 IPC 落地。
 *
 * `invokeCore` 里有 `await import('@tauri-apps/api/core')`，因此**假宿主收到命令总比调用晚一拍**：
 * 断言「有没有发这条命令」之前必须先 flush，否则会把上一拍的调用算到这一拍头上
 * （R29 的暂停用例就栽在这里）。
 */
const flushIpc = () => new Promise((resolve) => setTimeout(resolve, 5));

/**
 * 等前端把事件订阅登记到假宿主上。
 *
 * `coreSearch` / `scan` 是「先建任务、再异步订阅事件」的：事件推得太早会丢
 * （真实宿主同理，只是窗口极小）。测试里等订阅确实登记了再推，才不是靠运气。
 */
async function waitForSubscription(host: FakeCoreHost, event: string, timeoutMs = 2000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (host.activeEvents().includes(event)) return true;
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return false;
}

/**
 * 组件单独渲染时没有 root 槽位宿主；测试用宽容作用域批准全部槽位。
 * 授权规则本身由后面的 `SlotRegistry` 单测覆盖，这里只保证组件能挂载。
 */
const ALL_SLOT_NAMES = Object.keys(SLOT_KINDS) as SlotName[];

function render(name: string, node: ReactNode, initialPath?: string): void {
    try {
        const html = renderToString(
            <MemoryRouter initialEntries={initialPath ? [initialPath] : undefined}>
                <ThemeProvider>
                    <SlotScope allowed={ALL_SLOT_NAMES}>{node}</SlotScope>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(`render ${name}`, html.length > 0, 'empty html');
    } catch (err) {
        failures.push(`render ${name} — ${(err as Error).message}`);
        notes.push(`  FAIL render ${name}`);
    }
}

/* ---------------- i18n 死键检查 ---------------- */

/** 这些前缀下的键由模板字符串拼接而成，无法按字面量检索 */
const DYNAMIC_PREFIXES = [
    'page.download.status.',
    'page.setting.theme',
    'language.',
    // utils/quality.ts 的 qualityLabelKey() 按档位拼接
    'quality.',
    // src/i18n/errors.ts 的 errorKey()：错误码的点号换成下划线后拼接
    'errors.',
    // 壁纸准备助手的 warning code 由 inliner 返回，模板字符串拼接
    'page.background.assistantWarn.',
    // 宠物好感分档：`pet.mood.${mood}`（心情由核心派生，前端不写死枚举）
    'pet.mood.',
    // 宠物气泡：文案键写在**宠物包**（pets/*/pet.json 的 behaviors）里，由核心原样回传，
    // 前端按 `info.key` 直接查表。代码里没有字面量，但键是发布的 ABI（改名字要让包也跟着改）
    'pet.bubble.',
];

function flattenKeys(obj: Record<string, unknown>, prefix = ''): string[] {
    return Object.entries(obj).flatMap(([key, value]) => {
        const full = prefix ? `${prefix}.${key}` : key;
        return value && typeof value === 'object'
            ? flattenKeys(value as Record<string, unknown>, full)
            : [full];
    });
}

/** 读取 src 下所有源码文本，用于检索 i18n key 是否被引用 */
function readSourceText(dir = 'src', acc: string[] = []): string {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) readSourceText(full, acc);
        else if (/\.(tsx?|json)$/.test(entry.name)) acc.push(readFileSync(full, 'utf8'));
    }
    return acc.join('\n');
}

function checkI18n(): void {
    const source = readSourceText();
    const zhKeys = flattenKeys(zh as Record<string, unknown>);
    const enKeys = flattenKeys(en as Record<string, unknown>);

    const missing = zhKeys.filter((key) => !enKeys.includes(key));
    check('i18n: zh/en 键集合一致', missing.length === 0, `en 缺少 ${missing.join(', ')}`);

    const dead = zhKeys.filter(
        (key) =>
            !DYNAMIC_PREFIXES.some((prefix) => key.startsWith(prefix)) &&
            !source.includes(`'${key}'`) &&
            !source.includes(`"${key}"`),
    );
    check('i18n: 无未被引用的死键', dead.length === 0, `死键 ${dead.join(', ')}`);

    /* 错误码 → 文案必须**全覆盖**：新增错误码却忘了翻译，界面就会退回开发者说明。
       这里直接拿运行时可用的 CORE_ERROR_CODES 与两份 locale 对账（点号换下划线）。 */
    const untranslated = Object.values(CORE_ERROR_CODES).filter((code) => {
        const key = `errors.${code.replace(/\./g, '_')}`;
        return !zhKeys.includes(key) || !enKeys.includes(key);
    });
    check(
        'i18n: 每个错误码都有 zh/en 文案',
        untranslated.length === 0,
        `缺翻译 ${untranslated.join(', ')}`,
    );

    /* 宠物域是自己的错误码表（`pet.*`）：同样不能漏翻译。
       漏了会退回核心的开发者说明——那是中文，切到英文界面就是中文乱入。 */
    const untranslatedPet = PET_ERROR_CODES.filter((code) => {
        const key = `errors.${code.replace(/\./g, '_')}`;
        return !zhKeys.includes(key) || !enKeys.includes(key);
    });
    check(
        'i18n: 宠物错误码也有 zh/en 文案',
        untranslatedPet.length === 0,
        `缺翻译 ${untranslatedPet.join(', ')}`,
    );

    /* 插件抛出的错：文案必须带上**插件作者写的说明**，否则用户只看到「插件执行出错」
       （R68：B 站收藏夹缺 Cookie 时那句「需要登录：…」被吞掉，用户无从下手） */
    {
        const t = i18n.getFixedT('zh');
        const withMessage = errorText(t, {
            code: 'plugin.runtime_error',
            message: '需要登录：在插件设置里填写 Cookie 后重试',
        });
        check(
            'i18n: 插件错误的说明会拼进文案（不再只剩通用提示）',
            withMessage.includes('需要登录') && withMessage.includes(t('errors.plugin_runtime_error')),
            withMessage,
        );
        const plainNotFound = errorText(t, {code: 'common.not_found', message: 'track:probe'});
        check(
            'i18n: 非插件码不把开发者说明塞给用户',
            plainNotFound === t('errors.common_not_found') && !plainNotFound.includes('track:probe'),
            plainNotFound,
        );
    }
}

/* ---------------- CSS token 检查 ---------------- */

/** 收集 src 下所有 CSS 文件内容 */
function readCssText(dir = 'src', acc: string[] = []): string {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) readCssText(full, acc);
        else if (entry.name.endsWith('.css')) acc.push(readFileSync(full, 'utf8'));
    }
    return acc.join('\n');
}

/**
 * 所有 `var(--token)` 引用的 token 都必须有定义：
 * 定义来源 = 主题注入的 CSS 变量 ∪ 任何 CSS 里 `--x:` 的本地定义 ∪ 内联样式注入的局部变量白名单。
 */
/* 内联样式注入的局部变量（CSS 里只消费、不定义）：
   - `--grid-template`：通用布局手写内联；
   - `--pet-tail-x/y`：宠物气泡尾巴位置，由 `core-pet.ts` 按本体/气泡的实际矩形算出来写内联。 */
const INLINE_STYLE_VARS = ['--grid-template', '--pet-tail-x', '--pet-tail-y'];

function checkCssTokens(): void {
    const css = readCssText();

    const defined = new Set<string>([
        ...Object.keys(buildCssVars(themeConfig, 'light')),
        ...Object.keys(buildCssVars(themeConfig, 'dark')),
        ...INLINE_STYLE_VARS,
    ]);
    for (const match of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) defined.add(match[1]);

    const used = new Set<string>();
    for (const match of css.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)) used.add(match[1]);

    const missing = [...used].filter((name) => !defined.has(name));
    check('css: 引用的 token 全部有定义', missing.length === 0, `未定义 ${missing.join(', ')}`);
}

async function main(): Promise<void> {
    /* 内置槽位：测试里注册 root 的替身（生产是 App），再注册真实贡献；
       贡献模块本身不依赖 App，因此不用把整棵应用拖进冒烟构建。 */
    register(
        {name: 'root', children: ['shell.overlays', 'shell.titlebar.actions', 'settings.sections']},
        () => null,
    );
    registerShellContributions();
    registerTitlebarContributions();
    registerSettingsContributions();

    /* 演示源（`mock` / `bilibili` / `netease`）**只在没有 Tauri 宿主时注册**，而且是
       动态 `import()`（这样桌面端产物里不会留下 mock 数据）。冒烟的运行环境没有宿主，
       因此这里必须等注册完成再断言——打包器把动态 import 编译成异步 require，
       注册落在下一个微任务里，不等就会看到「一个源都没有」的假象。 */
    await demoSourcesReady;
    check('plugins: 无宿主时才注册演示源', demoSourcesEnabled && listMusicSources().length > 0);

    /* ---------------- i18n ---------------- */
    checkI18n();

    /* ---------------- CSS token ---------------- */
    checkCssTokens();
    {
        const backgroundLayerCss = readFileSync(
            path.join('src', 'components', 'shell', 'background', 'BackgroundVideo.module.css'),
            'utf8',
        );
        const visibleBlock = backgroundLayerCss.match(/\.visible\s*\{([^}]*)\}/)?.[1] ?? '';
        check(
            'background: 可见层同时有 opacity 兜底，淡入动画不叠加两个 timing function',
            /opacity:\s*1\s*;/.test(visibleBlock) &&
                !/animation:[^;]*var\(--motion-slow\)[^;]*var\(--ease\)/.test(backgroundLayerCss),
            visibleBlock,
        );
        const settingNavCss = readFileSync(
            path.join('src', 'views', 'setting', 'setting.module.css'),
            'utf8',
        );
        const settingNavBlock = settingNavCss.match(/\.nav\s*\{([^}]*)\}/)?.[1] ?? '';
        check(
            'settings: 桌面锚点导航在矮窗口内可滚动，末尾分组不会被裁掉',
            settingNavBlock.includes('overflow-y: auto') &&
                settingNavBlock.includes('max-height: calc(') &&
                settingNavCss.includes('flex: none'),
            settingNavBlock,
        );
    }

    /* ---------------- 主题 ---------------- */
    const light = buildCssVars(themeConfig, 'light');    const dark = buildCssVars(themeConfig, 'dark');

    check('theme: light/dark 变量数量一致', Object.keys(light).length === Object.keys(dark).length);
    check('theme: 浅色应用底色较亮', light['--bg-app'] !== dark['--bg-app']);
    check(
        'theme: 浅色表面不再是纯白（降低长时间观看的亮度）',
        light['--bg-surface'] !== '#ffffff' && light['--bg-app'] === themeConfig.scheme.light.app,
        light['--bg-surface'],
    );
    check('theme: 未解析的语义引用已全部展开', !Object.values(light).some((v) => v.startsWith('{')), 'still has {ref}');
    check('theme: 搜索框高度由配置驱动', light['--search-box-height'] === `${themeConfig.components.searchBox.height}px`);
    check('theme: 间距 token 已生成', light['--space-4'] === '16px');

    const pickerVarExpectations = [
        ['--directory-picker-dialog-width', 'dialogWidth'],
        ['--directory-picker-dialog-height', 'dialogHeight'],
        ['--directory-picker-rail-width', 'railWidth'],
        ['--directory-picker-entry-grid-min-width', 'entryGridMinWidth'],
        ['--directory-picker-crumb-max-width', 'crumbMaxWidth'],
        ['--directory-picker-mobile-crumb-max-width', 'mobileCrumbMaxWidth'],
        ['--directory-picker-mobile-rail-label-max-width', 'mobileRailLabelMaxWidth'],
    ] as const;
    check(
        'theme: 目录选择器尺寸由配置驱动',
        pickerVarExpectations.every(
            ([variable, key]) =>
                light[variable] === `${themeConfig.components.directoryPicker[key]}px`,
        ),
        pickerVarExpectations
            .filter(([variable, key]) => light[variable] !== `${themeConfig.components.directoryPicker[key]}px`)
            .map(([variable]) => variable)
            .join(', '),
    );

    const iconButtonHtml = renderToString(
        <IconButton
            label="关闭目录选择器"
            icon={<span aria-hidden="true">×</span>}
            size="sm"
            variant="outline"
            aria-expanded={false}
        />,
    );
    check(
        'icon-button: aria-label / title / aria 状态透传',
        iconButtonHtml.includes('type="button"') &&
            iconButtonHtml.includes('data-theme-component="iconButton"') &&
            iconButtonHtml.includes('data-theme-variant="outline"') &&
            iconButtonHtml.includes('data-theme-size="sm"') &&
            iconButtonHtml.includes('aria-label="关闭目录选择器"') &&
            iconButtonHtml.includes('title="关闭目录选择器"') &&
            iconButtonHtml.includes('aria-expanded="false"'),
        iconButtonHtml,
    );

    /* ---------------- 主题市场预设 ---------------- */
    check('theme: 主题市场至少提供 2 套预设', themePresets.length >= 2);
    check('theme: 每套预设都有预览色块', themePresets.every((p) => p.swatches.length >= 3));
    /* 内置预设必须带 `builtin` 标记：视图据此隐藏「删除皮肤」（核心不认识内置 id，
       点了只会 `skin.not_found`，而界面还会谎报「已删除」——R51 实测过）。 */
    check('theme: 内置预设都标了 builtin（视图据此隐藏删除入口）', themePresets.every((p) => p.builtin === true));

    const ocean = resolveTheme(themeConfig, 'ocean');
    check('theme: 预设覆盖品牌色', ocean.palette.brand !== themeConfig.palette.brand);
    check('theme: 预设可覆盖配色板', ocean.scheme.light.app !== themeConfig.scheme.light.app);
    check(
        'theme: 未声明的字段继承主题配置',
        ocean.components.dataTable.cellPaddingY === themeConfig.components.dataTable.cellPaddingY,
    );
    check('theme: 未知预设回落默认主题', resolveTheme(themeConfig, 'nope').palette.brand === themeConfig.palette.brand);

    const presetVars = buildCssVars(ocean, 'light');
    check('theme: 预设会改变注入的 --brand', presetVars['--brand'] === ocean.palette.brand);

    /* 组件度量里的 `{text.primary}` / `{brand}` 等语义引用必须读取**当前预设**，
       而不是模块加载时的基础主题配置；否则换皮肤时只有直接色值变化，组件仍停在旧配色。 */
    const refSkin: ThemeSkin = {
        ...themePresets[0],
        id: 'smoke-ref-skin',
        builtin: false,
        palette: {...themePresets[0].palette, brand: '#123456'},
        scheme: {light: {textPrimary: '#010203'}},
    };
    const refAppearance = resolveAppearance({
        mode: 'light',
        scheme: 'light',
        presetId: 'smoke-ref-skin',
        customSkins: [refSkin],
    });
    check(
        'theme: 组件语义引用跟随当前预设的 scheme/palette',
        refAppearance.vars['--logo-color'] === '#010203' &&
            refAppearance.vars['--brand'] === '#123456' &&
            refAppearance.skin.id === 'smoke-ref-skin',
    );
    const fallbackAppearance = resolveAppearance({
        mode: 'light',
        scheme: 'light',
        presetId: 'not-a-skin',
        customSkins: [],
    });
    check(
        'theme: 单一 appearance 解析在未知预设时回到默认皮肤',
        fallbackAppearance.skin.id === DEFAULT_PRESET_ID &&
            fallbackAppearance.presetId === DEFAULT_PRESET_ID,
    );

    /* 密度类预设：可以覆盖组件度量（行高 / 间距 / 侧边栏宽度） */
    const compact = resolveTheme(themeConfig, 'compact');
    const cozy = resolveTheme(themeConfig, 'cozy');
    check(
        'theme: 紧凑预设压缩表格行高',
        compact.components.dataTable.rowMinHeight < themeConfig.components.dataTable.rowMinHeight,
    );
    check(
        'theme: 紧凑预设压缩外壳高度',
        compact.components.titleBar.height < themeConfig.components.titleBar.height &&
            compact.components.playerBar.height < themeConfig.components.playerBar.height,
    );
    check(
        'theme: 宽适预设放宽侧边栏与留白',
        cozy.components.sidebar.width > themeConfig.components.sidebar.width &&
            cozy.components.view.paddingY > themeConfig.components.view.paddingY,
    );
    check(
        'theme: 密度预设未声明的字段仍继承',
        compact.components.titleBar.logoFontSize === themeConfig.components.titleBar.logoFontSize &&
            compact.palette.success === themeConfig.palette.success,
    );
    check(
        'theme: 密度预设同样注入 CSS 变量',
        buildCssVars(compact, 'light')['--table-row-min-height'] ===
            `${compact.components.dataTable.rowMinHeight}px`,
    );

    /* ---------------- 插件（数据源） ---------------- */
    const sources = listMusicSources();
    check('plugins: 内置源已注册', sources.length > 0);
    check('plugins: 当前源可用', !!getActiveMusicSource().info.id);

    /* 榜单/分类：结构由源决定（分类树 + 一页内容 + 分页标记）
       浏览器里没有核心，因此两条路径都必须**没有错误**（有错误说明门面把 mock 兜底弄丢了） */
    const tree = await catalogService.fetchTopLists();
    check('plugins: fetchTopLists 返回分类树', tree.groups.length > 0 && tree.groups[0].items.length > 0);
    check('plugins: 浏览器下分类树不带错误', tree.error === undefined);

    const firstItem = tree.groups[0].items[0];
    const firstPage = await catalogService.fetchTopList(catalogService.defaultSourceId(), firstItem.id);
    const page1 = firstPage.page;
    check('plugins: fetchTopList 返回一页曲目', page1.items.length > 0 && firstPage.error === undefined);
    check('plugins: 分页标记与页号自洽', page1.hasMore === !!page1.nextPage && page1.nextPage === 2);

    const page2 = (await catalogService.fetchTopList(catalogService.defaultSourceId(), firstItem.id, 2)).page;
    check(
        'plugins: 第二页与第一页不重复',
        page2.items.length > 0 && page2.items.every((t) => !page1.items.some((p) => p.id === t.id)),
    );
    check(
        'plugins: 同一 (源, 分类, 页) 结果稳定',
        (await catalogService.fetchTopList(catalogService.defaultSourceId(), firstItem.id)).page.items[0]?.id ===
            page1.items[0].id,
    );

    const found = await catalogService.searchIn('晚风');
    check('plugins: search 命中曲目', found.length > 0 && found[0].title.includes('晚风'));
    check('plugins: 空关键词返回空', (await catalogService.searchIn('   ')).length === 0);

    /* 详情页数据（浏览器预览走 mock，与核心返回同形：对象 + tracks） */
    const mockAlbum = await catalogService.fetchAlbum('mock', 'album:林清野');
    check(
        'plugins: fetchAlbum 返回专辑与曲目',
        !!mockAlbum && mockAlbum.title.length > 0 && mockAlbum.tracks.length > 0,
    );
    check('plugins: 不存在的专辑返回 null', (await catalogService.fetchAlbum('mock', 'album:nope')) === null);

    const mockCurated = await catalogService.fetchCuratedPlaylist('mock', 'curated:midnight');
    check(
        'plugins: fetchCuratedPlaylist 返回歌单与曲目',
        !!mockCurated && mockCurated.description.length > 0 && mockCurated.tracks.length > 0,
    );

    /* 封面：图片地址 / 渐变 / 空值三条路径 */
    check(
        'cover: 图片地址用 background-image',
        String(coverStyle('https://example.com/a.jpg', 'x').backgroundImage).includes('url('),
    );
    check('cover: 渐变原样透传', coverStyle('linear-gradient(#000,#fff)', 'x').background === 'linear-gradient(#000,#fff)');
    check(
        'cover: 空封面按标题哈希兜底（不留透明块）',
        typeof coverStyle('', 'x').background === 'string' &&
            String(coverStyle('', 'x').background).startsWith('linear-gradient'),
    );
    check('cover: 同一标题兜底稳定', coverStyle('', 'x').background === coverStyle('', 'x').background);
    /* 曲目封面：插件给的图优先，没有才用渐变占位（6 处渲染共用这一个优先级） */
    check(
        'cover: 曲目有封面图时优先用图',
        String(
            trackCoverStyle({
                artwork: 'https://example.com/cover.jpg',
                gradient: 'linear-gradient(#000,#fff)',
                title: 't',
                artist: 'a',
            }).backgroundImage,
        ).includes('url('),
    );
    check(
        'cover: 没有封面图时用渐变占位',
        trackCoverStyle({gradient: 'linear-gradient(#000,#fff)', title: 't', artist: 'a'}).background ===
            'linear-gradient(#000,#fff)',
    );
    check(
        'cover: 两者都没有时按标题哈希兜底',
        String(trackCoverStyle({title: 't', artist: 'a'}).background).startsWith('linear-gradient'),
    );

    /* ---------------- 皮肤「当前用哪套」的唯一裁决 ----------------
       桌面端核心只知道**用户皮肤**的激活状态（内置预设不在它的库里），本地只知道 id
       （内置预设也只能这样记）——两者冲突时必须有一套明确裁决，否则会出现
       「核心说 A、界面显示 B」。 */
    const importedSkin: ThemeSkin = {
        id: 'smoke-user-skin',
        name: '冒烟用户皮肤',
        description: '',
        author: 'test',
        swatches: ['#000000'],
        palette: {brand: '#000000'},
    };
    check(
        'skin: 核心标了 active 就以核心为准（本地记的 id 不作数）',
        resolveActivePreset('smoke-user-skin', 'compact', [importedSkin]) === 'smoke-user-skin',
    );
    check(
        'skin: 核心没标 active 时沿用本地选择（内置预设）',
        resolveActivePreset(null, 'compact', [importedSkin]) === 'compact',
    );
    check(
        'skin: 本地 id 已失效（皮肤被删）时回到默认预设',
        resolveActivePreset(null, 'smoke-user-skin', []) === DEFAULT_PRESET_ID,
    );
    check(
        'skin: 从 skin.list 读出激活的用户皮肤',
        activeUserSkinId([
            {...importedSkin, active: false},
            {...importedSkin, id: 'other', active: true},
        ]) === 'other' && activeUserSkinId([importedSkin]) === null,
    );

    /* ---------------- 多音源聚合 / 音质 / 回退 ---------------- */
    const activeSources = catalogService.listActiveSources();
    check('source: 至少注册 3 个可用音源', activeSources.length >= 3);

    const recommend = await catalogService.fetchRecommendAll(12);
    check('source: 聚合推荐有结果', recommend.length > 0);
    check(
        'source: 聚合结果带音源候选',
        recommend.every((group) => group.candidates.length === group.sourceCount && group.sourceCount >= 1),
    );

    const sample = recommend[0];
    const twin = {...sample, id: 'twin', source: 'bilibili'};
    const merged = groupTracks([{...sample, id: 'origin'}, twin], () => ['high', 'standard']);
    check('source: 同一首歌跨源合并为一条', merged.length === 1);
    check('source: 合并后保留两个候选', merged[0].sourceCount === 2);
    check('source: 聚合条目 id 稳定可复现', merged[0].id.startsWith('song:'));

    check(
        'source: 按音源筛选收敛候选',
        filterGroupsBySource(merged, 'bilibili')[0]?.candidates.length === 1,
    );
    check('source: 筛选到没有该音源的源则整条隐藏', filterGroupsBySource(merged, 'ghost').length === 0);

    catalogService.setSourceEnabled('netease', false);
    check(
        'source: 停用后不再参与聚合',
        !catalogService.listActiveSources().some((source) => source.id === 'netease'),
    );
    catalogService.setSourceEnabled('netease', true);

    check('quality: 期望档位超出源能力时降级', pickQuality(['high', 'standard'], 'hires') === 'high');
    check('quality: 只支持 standard 的源在首选 high 时降到 standard', pickQuality(['standard'], 'high') === 'standard');
    check('quality: 期望档位可用时取该档', pickQuality(['hires', 'lossless', 'high'], 'high') === 'high');
    check('quality: 源不支持任何档位返回 null', pickQuality([], 'high') === null);

    /* 下载的缺档策略：设置页可选「往更低」或「往更高」，方向优先、另一方向兜底 */
    check(
        'quality: 首选档位可用时不改档',
        pickQualityWithFallback(['standard', 'high'], 'high', 'lower') === 'high',
    );
    check(
        'quality: 缺档且选择「更低」时取最近的更低档',
        pickQualityWithFallback(['standard', 'high'], 'lossless', 'lower') === 'high',
    );
    check(
        'quality: 缺档且选择「更高」时取最近的更高档',
        pickQualityWithFallback(['lossless', 'hires'], 'standard', 'higher') === 'lossless',
    );
    check(
        'quality: 所选方向没有档位时改用另一方向',
        pickQualityWithFallback(['hires'], 'standard', 'lower') === 'hires',
    );
    check(
        'quality: 来源没说支持哪些档位时保留首选',
        pickQualityWithFallback([], 'hires', 'lower') === 'hires',
    );

    const baseTrack = (await catalogService.fetchRecommendFrom(3))[0];
    check(
        'quality: 解析结果带上实际音源与音质',
        (await catalogService.resolveUrl(baseTrack, 'high', 'mock'))?.source === 'mock',
    );
    check(
        'source: 未注册音源解析返回 null',
        (await catalogService.resolveUrl(baseTrack, 'high', 'ghost')) === null,
    );

    /* ---------------- 本地数据门面 ---------------- */
    const local = await libraryService.loadLocal();
    const downloads = await libraryService.loadDownloads();
    const plugins = await libraryService.loadPlugins();
    check('services: 本地曲库非空', local.length > 0);
    check('services: 下载任务非空', downloads.length > 0);
    check('services: 插件列表非空', plugins.some((p) => p.builtin));

    /* 浏览器（非 Tauri）环境下文件操作必须是安全的空操作 */
    let fileOk = true;
    try {
        await fileService.revealInDir('C:/path/to/music/demo.flac');
    } catch {
        fileOk = false;
    }
    check('services: 非 Tauri 环境下文件操作为空操作', fileOk);

    /* ---------------- 状态层 ---------------- */
    const actions = useActions();
    const s = () => store.getState();

    check('store: 初始未在播放', s().player.current === null && !s().player.playing);

    check(
        'store: 下载设置的默认值来自 appConfig',
        s().ui.downloadDir === '' &&
            s().ui.downloadQuality === 'high' &&
            s().ui.downloadQualityFallback === 'lower' &&
            s().ui.downloadMaxConcurrent === 3,
    );
    actions.ui.setDownloadMaxConcurrent(99);
    check('store: 并发数越界被钳到最大可选档', s().ui.downloadMaxConcurrent === 4);
    actions.ui.setDownloadMaxConcurrent(3);

    await actions.library.load();
    check('store: library.load 写入数据', s().library.loaded && s().library.local.length > 0);
    check('store: 重复 load 幂等', s().library.local.length === local.length);

    const first = s().library.local[0];
    actions.player.play(first, s().library.local);
    check('store: play 设置当前曲目', s().player.current?.id === first.id && s().player.playing);
    check('store: play 记录播放时长', s().player.duration === first.durationSec);
    check('store: play 写入最近播放', s().library.recent.some((r) => r.id === first.id));

    actions.library.clearRecent();
    check('store: 清空最近播放', s().library.recent.length === 0);
    actions.player.play(first, s().library.local);

    actions.player.tick();
    check('store: tick 推进进度', s().player.elapsed === 1);

    actions.player.next();
    check('store: next 切到队首（顺序播放且 index=0 越界时停止）', s().player.playing === false || s().player.current?.id !== first.id);

    const queue = s().library.local.slice(0, 3);
    actions.player.play(queue[0], queue);
    actions.player.next();
    check('store: next 前进到下一首', s().player.current?.id === queue[1].id);
    actions.player.prev();
    check('store: prev 回到开头', s().player.elapsed === 0);

    actions.player.setRepeat('one');
    const before = s().player.current?.id;
    actions.player.next();
    check('store: 单曲循环保持同一首', s().player.current?.id === before);
    actions.player.setRepeat('off');

    actions.player.setVolume(2);
    check('store: 音量上限钳制', s().player.volume === 1);

    actions.player.toggle();
    check('store: toggle 暂停', s().player.playing === false);

    /* 列表点击语义：当前曲目 = 播放/暂停，其他曲目 = 切歌 */
    actions.player.play(queue[0], queue);
    check('store: 播放队列首曲目', s().player.current?.id === queue[0].id && s().player.playing);
    actions.player.playOrToggle(queue[0], queue);
    check('store: 点当前曲目切换为暂停', !s().player.playing && s().player.current?.id === queue[0].id);
    actions.player.playOrToggle(queue[0], queue);
    check('store: 再点当前曲目恢复播放', s().player.playing);
    actions.player.playOrToggle(queue[2], queue);
    check('store: 点其他曲目切歌播放', s().player.current?.id === queue[2].id && s().player.playing);

    /* 随机播放：next 不留在当前曲目；prev 回到刚才实际播过的那一首 */
    actions.player.play(queue[0], queue);
    actions.player.setShuffle(true);
    actions.player.next();
    check(
        'store: 随机播放的下一首不是当前曲目',
        s().player.current?.id !== queue[0].id && queue.some((track) => track.id === s().player.current?.id),
    );
    actions.player.prev();
    check('store: 随机播放的上一首回到刚播过的那一首', s().player.current?.id === queue[0].id);
    actions.player.setShuffle(false);
    check('store: 关闭随机后状态复位', s().player.shuffle === false);

    check(
        'shuffle: 空队列 / 单曲队列不选曲，随机到当前时取下一首',
        pickShuffleIndex(0, 0) === -1 &&
            pickShuffleIndex(1, 0) === -1 &&
            pickShuffleIndex(3, 1, () => 0) === 0 &&
            pickShuffleIndex(3, 2, () => 0.99) === 0 &&
            pickShuffleIndex(2, 1, () => 0.5) === 0,
    );

    check(
        'resume: 长时间暂停 / 错误态 / 僵死 / 没地址时才重新解析',
        shouldRefreshStreamOnResume({pausedForMs: null, hasAudioUrl: true, hadError: false, stalled: false}) === false &&
            shouldRefreshStreamOnResume({pausedForMs: 29_000, hasAudioUrl: true, hadError: false, stalled: false}) === false &&
            shouldRefreshStreamOnResume({pausedForMs: 30_000, hasAudioUrl: true, hadError: false, stalled: false}) === true &&
            shouldRefreshStreamOnResume({pausedForMs: null, hasAudioUrl: false, hadError: false, stalled: false}) === true &&
            shouldRefreshStreamOnResume({pausedForMs: null, hasAudioUrl: true, hadError: true, stalled: false}) === true &&
            shouldRefreshStreamOnResume({pausedForMs: null, hasAudioUrl: true, hadError: false, stalled: true}) === true,
    );

    /* 歌词：随播放异步加载，切歌后不串词 */
    await new Promise((resolve) => setTimeout(resolve, 220));
    check('store: 播放后异步加载歌词', s().player.lyrics.length > 0);
    check(
        'store: 歌词时间轴严格递增',
        s().player.lyrics.every((line, i, all) => i === 0 || line.time > all[i - 1].time),
    );
    actions.player.stop();
    check('store: stop 清空歌词与进度', s().player.lyrics.length === 0 && s().player.elapsed === 0);

    /* 歌词来源与时间轴校正：自动歌词带来源；手动挑选的歌词不被随后到达的自动歌词覆盖 */
    actions.player.play(first, s().library.local);
    await new Promise((resolve) => setTimeout(resolve, 220));
    check(
        'store: 自动歌词带上来源信息',
        s().player.lyricsSource?.source === first.source && s().player.lyricsSource?.title === first.title,
    );

    actions.player.play(first, s().library.local);
    actions.player.applyLyrics(
        [{time: 1, text: '手动挑的第一句'}],
        {source: 'other-source', sourceName: '别的源', title: '另一个条目', artist: '别人'},
    );
    await new Promise((resolve) => setTimeout(resolve, 220));
    check(
        'store: 手动挑选的歌词覆盖自动歌词且不被迟到的自动结果覆盖',
        s().player.lyrics.length === 1 &&
            s().player.lyrics[0].text === '手动挑的第一句' &&
            s().player.lyricsSource?.source === 'other-source',
    );

    actions.player.setLyricsOffset(1.5);
    check('store: 歌词偏移可设置', s().player.lyricsOffset === 1.5);
    actions.player.setLyricsOffset(999);
    check('store: 歌词偏移被钳到上限（不产生荒谬值）', s().player.lyricsOffset === 30);
    actions.player.setLyricsOffset(0);

    /* 连续微调：每次都基于**最新**偏移累加（闭包里的旧值会让连点 5 下只生效 1 下） */
    {
        actions.player.nudgeLyricsOffset(LYRICS_OFFSET_FINE_STEP_SEC);
        actions.player.nudgeLyricsOffset(LYRICS_OFFSET_FINE_STEP_SEC);
        actions.player.nudgeLyricsOffset(-LYRICS_OFFSET_STEP_SEC);
        check(
            'store: 连续微调按最新值累加',
            Math.abs(s().player.lyricsOffset - (LYRICS_OFFSET_FINE_STEP_SEC * 2 - LYRICS_OFFSET_STEP_SEC)) < 1e-9,
            String(s().player.lyricsOffset),
        );
        actions.player.nudgeLyricsOffset(999);
        check('store: 连续微调也被钳在上限内', s().player.lyricsOffset === 30);
        actions.player.setLyricsOffset(0);
    }
    check(
        'store: 切歌后读回该曲目的偏移（默认 0）',
        (() => {
            const next = s().player.queue.find((track) => track.id !== first.id) ?? first;
            actions.player.play(next, s().player.queue);
            const offset = s().player.lyricsOffset;
            actions.player.stop();
            return offset === 0;
        })(),
    );
    actions.player.play(first, s().library.local);

    /* 桌面歌词载荷：当前行 / 下一行 / 译文 / 来源 / 偏移都从同一份播放器状态算出 */
    {
        const current = {...first, playId: 99};
        const base = {
            ...s().player,
            current,
            lyrics: [
                {time: 1, text: '第一句'},
                {time: 5, text: '第二句', translation: 'second line'},
                {time: 9, text: '第三句'},
            ],
            elapsed: 6,
            lyricsOffset: 0,
            playing: true,
            lyricsSource: {
                source: 'probe-source',
                sourceName: '探针源',
                title: current.title,
                artist: current.artist,
            },
        };
        const payload: DesktopLyricsPayload = desktopLyricsPayload(base);
        check(
            'desktop lyrics: 载荷给出当前行 / 下一行 / 译文 / 来源',
            payload.line === '第二句' &&
                payload.next === '第三句' &&
                payload.translation === 'second line' &&
                payload.source === '探针源' &&
                payload.empty === false &&
                payload.playing,
            JSON.stringify(payload),
        );
        const shifted = desktopLyricsPayload({...base, lyricsOffset: 4});
        check(
            'desktop lyrics: 时间轴偏移参与高亮判断',
            shifted.line === '第三句' && shifted.next === '',
            JSON.stringify(shifted),
        );

        /* 逐字展开需要的「行时间窗」必须随载荷过去（窗口自己按墙钟插值，不能靠主窗口 30Hz 推） */
        check(
            'desktop lyrics: 载荷带当前行的起止时间与显示设置',
            payload.lineStart === 5 &&
                payload.lineEnd === 9 &&
                payload.elapsed === 6 &&
                payload.background === 'solid' &&
                payload.sweep === false,
            JSON.stringify({lineStart: payload.lineStart, lineEnd: payload.lineEnd, elapsed: payload.elapsed}),
        );
        const swept = desktopLyricsPayload(base, 'dark', {background: 'transparent', sweep: true});
        check(
            'desktop lyrics: 设置里的背景与逐字展开会进载荷',
            swept.background === 'transparent' && swept.sweep === true && swept.themeMode === 'dark',
            JSON.stringify({bg: swept.background, sweep: swept.sweep}),
        );
        const themed = desktopLyricsPayload(
            base,
            'dark',
            {background: 'transparent', sweep: true},
            {
                presetId: 'ocean',
                scheme: 'dark',
                vars: {'--desktop-lyrics-line-font-size': '30px', '--brand': '#2563eb'},
            },
        );
        check(
            'desktop lyrics: 解析后的主题快照随载荷同步到独立窗口',
            themed.themePresetId === 'ocean' &&
                themed.themeScheme === 'dark' &&
                themed.themeVars?.['--desktop-lyrics-line-font-size'] === '30px' &&
                themed.themeVars?.['--brand'] === '#2563eb',
            JSON.stringify({themePresetId: themed.themePresetId, themeVars: themed.themeVars}),
        );
        const lyricsLight = desktopLyricsThemeVars(themeConfig, 'light');
        const lyricsDark = desktopLyricsThemeVars(themeConfig, 'dark');
        check(
            'desktop lyrics: 专属主题变量按明暗方案生成，且只带歌词窗口用到的键',
            lyricsLight['--desktop-lyrics-line-font-size'] === '30px' &&
                lyricsLight['--desktop-lyrics-inactive-opacity'] === '0.75' &&
                lyricsLight['--bg-surface'] !== lyricsDark['--bg-surface'],
            JSON.stringify({line: lyricsLight['--desktop-lyrics-line-font-size']}),
        );
        check(
            'desktop lyrics: 最后一行没有下一行时给一个兜底收尾时间',
            desktopLyricsPayload({...base, elapsed: 10, lyricsOffset: 0}).lineEnd > 9,
        );
    }

    /* 逐字展开的渲染：两层同一段文字 + 按进度裁切（冒烟里能直接断言的 DOM 形状） */
    {
        const sweeping = renderToString(
            <LyricsLineView line="第一句歌词" progress={0.4} sweep scale={1}/>,
        );
        check(
            'desktop lyrics: 逐字展开时渲染两层文字，上层按进度裁切',
            sweeping.includes('第一句歌词') &&
                (sweeping.match(/第一句歌词/g) ?? []).length === 2 &&
                sweeping.includes('clip-path:inset(0 60% 0 0)'),
            sweeping,
        );
        const plain = renderToString(<LyricsLineView line="第一句歌词" progress={0.4} sweep={false} scale={1}/>);
        check(
            'desktop lyrics: 关闭逐字展开时只有一层文字',
            (plain.match(/第一句歌词/g) ?? []).length === 1 && !plain.includes('clip-path'),
            plain,
        );
    }

    /* 逐字展开的进度（纯函数）：越界夹紧、退化区间不产生负宽度 */
    {
        check('lyrics: 行进度在区间内按比例', lyricLineProgress(10, 20, 15) === 0.5);
        check('lyrics: 行进度在开始前为 0、结束后为 1', lyricLineProgress(10, 20, 5) === 0 && lyricLineProgress(10, 20, 25) === 1);
        check('lyrics: 退化区间（同一时间戳）不会算出负数', lyricLineProgress(10, 10, 9) === 0 && lyricLineProgress(10, 10, 11) === 1);
        check('lyrics: 非法输入一律 0', lyricLineProgress(Number.NaN, 20, 15) === 0);
    }

    /* 歌词搜索结果的会话级缓存：切走再回来不用重新搜（用户报的「回来还得再搜一遍」） */
    {
        const result = {
            items: [
                {
                    source: 'src-a',
                    sourceName: '源 A',
                    track: {id: 'src-a:1', source: 'src-a', title: '探针歌', artist: '探针', album: '', durationSec: 100},
                    lyrics: {format: 'lrc', content: '[00:01.00]第一句'},
                },
            ],
            searchedSources: ['src-a'],
            failedSources: [],
            skippedSources: [],
            timedOutSources: [],
        };
        clearCachedLyricSearch();
        check('lyrics search cache: 没搜过时取不到', readCachedLyricSearch('src-a:1') === null);
        saveCachedLyricSearch('src-a:1', result);
        check(
            'lyrics search cache: 存进去能原样取回（含歌词正文）',
            readCachedLyricSearch('src-a:1')?.items[0]?.lyrics.content === '[00:01.00]第一句',
            JSON.stringify(readCachedLyricSearch('src-a:1')?.items.length),
        );
        check(
            'lyrics search cache: 别的曲目不受影响',
            readCachedLyricSearch('src-a:2') === null,
        );
        for (let i = 0; i < 10; i += 1) saveCachedLyricSearch(`src-a:extra-${i}`, result);
        check(
            'lyrics search cache: 只留最近 8 首（不会无限涨）',
            cachedLyricSearchCount() === 8,
            String(cachedLyricSearchCount()),
        );
        check(
            'lyrics search cache: 超上限时丢最早写入的',
            readCachedLyricSearch('src-a:1') === null && readCachedLyricSearch('src-a:extra-9') !== null,
        );
        clearCachedLyricSearch();

        /* 抽屉打开时的初始状态 = 关键词 + 上次的搜索结果 */
        const track = {
            id: 'src-a:refresh',
            source: 'src-a',
            title: '探针歌',
            artist: '探针',
            album: '',
            durationSec: 100,
        } as unknown as Track;
        saveCachedLyricSearch(track.id, result);
        const seeded = initialSearchState(track);
        check(
            'lyrics drawer: 回到这首曲目时带出上次的搜索状态',
            seeded.result?.items.length === 1 && seeded.query.includes('探针歌'),
            JSON.stringify({items: seeded.result?.items.length, query: seeded.query}),
        );
        clearCachedLyricSearch();
    }

    /* 封面优先级（R73）：同一首歌多个源时，封面要取第一个非空的候选，
       不能只看「排在最前面的源」——音乐站的搜索接口常常不给封面 */
    {
        const base = {title: '封面测试曲', artist: '歌手', album: '', durationSec: 100};
        const withoutCover = {...base, id: 'music-src:1', source: 'music-src', artwork: ''};
        const withCover = {...base, id: 'video-src:1', source: 'video-src', artwork: 'https://example.com/a.jpg'};
        const grouped = groupTracks([withoutCover, withCover]);
        check(
            'cover: 分组时封面取候选里第一个非空值',
            grouped.length === 1 && grouped[0].artwork === 'https://example.com/a.jpg',
            JSON.stringify(grouped.map((item) => item.artwork)),
        );
        check(
            'cover: 主条目本来就有封面时保持原样',
            groupTracks([withCover, withoutCover])[0].artwork === 'https://example.com/a.jpg',
        );
        check(
            'cover: 全都没有封面时留空（界面退回渐变，不显示破图）',
            groupTracks([withoutCover, {...withoutCover, source: 'other', id: 'other:1'}])[0].artwork === undefined,
            JSON.stringify(groupTracks([withoutCover, {...withoutCover, source: 'other', id: 'other:1'}])[0].artwork),
        );

        /* 协议相对地址必须补 https：桌面端页面在 tauri:// 下，`//host/x.jpg` 会被解析成
           `tauri://host/x.jpg` 直接加载失败——一整批封面会静默变成色块 */
        const protocolRelative = coverStyle('//i0.example.com/a.jpg', 'seed');
        check(
            'cover: 协议相对地址补成 https',
            protocolRelative.backgroundImage === 'url("https://i0.example.com/a.jpg")',
            JSON.stringify(protocolRelative),
        );
        const httpsCover = coverStyle('https://i0.example.com/b.jpg', 'seed');
        check(
            'cover: https 地址原样使用',
            httpsCover.backgroundImage === 'url("https://i0.example.com/b.jpg")',
            JSON.stringify(httpsCover),
        );
        const httpCover = coverStyle('http://i2.example.com/c.jpg', 'seed');
        check(
            'cover: http 地址升到 https（桌面端是安全上下文，http 图会被当混合内容拦掉）',
            httpCover.backgroundImage === 'url("https://i2.example.com/c.jpg")',
            JSON.stringify(httpCover),
        );
        const gradientFallback = coverStyle('', 'seed');
        check(
            'cover: 没有地址时才用哈希渐变兜底',
            typeof gradientFallback.background === 'string' && !gradientFallback.backgroundImage,
            JSON.stringify(gradientFallback),
        );
    }

    /* 封面用 <img> 而不是背景图：要能显式声明 no-referrer（图床对陌生 Referer 回 403） */
    {
        const withImage = renderToString(
            <Cover artwork="http://i2.example.com/a.jpg" title="歌" artist="人"/>,
        );
        check(
            'cover: 有地址时渲染 <img> 并声明 no-referrer（http 同时升到 https）',
            withImage.includes('<img') &&
                withImage.includes('src="https://i2.example.com/a.jpg"') &&
                withImage.includes('referrerPolicy="no-referrer"'),
            withImage,
        );
        const gradientOnly = renderToString(<Cover title="歌" artist="人"/>);
        check(
            'cover: 没有地址时不渲染 <img>（退回渐变，不留破图）',
            !gradientOnly.includes('<img'),
            gradientOnly,
        );
    }

    /* 二维码登录：插件给的是「要编码的字符串」，画图在前端 */
    {
        const url = qrSvgDataUrl('https://example.com/login?codekey=abc');
        check(
            'qr: 生成 SVG data URL（二维码由前端画，插件只给内容）',
            url.startsWith('data:image/svg+xml;charset=utf-8,') && decodeURIComponent(url).includes('<svg'),
            url.slice(0, 48),
        );
        const other = qrSvgDataUrl('https://example.com/login?codekey=zzz');
        check('qr: 不同内容生成不同图', other !== url);
    }

    /* 收藏夹选择器：收起时只有一个触发器（上千个收藏夹也不会铺开） */
    {
        const many = Array.from({length: 1000}, (_, index) => ({
            id: `fav-${index}`,
            title: `收藏夹 ${index}`,
            count: index,
        }));
        const html = renderToString(
            <MemoryRouter>
                <ThemeProvider>
                    <CollectionPicker options={many} value="fav-42" onChange={() => undefined}/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        const t = i18n.getFixedT('zh');
        check(
            'favorites: 收藏夹选择器收起时只显示当前收藏夹与总数',
            html.includes('收藏夹 42') &&
                html.includes(t('page.favorites.collectionTotal', {count: 1000})) &&
                !html.includes('收藏夹 43'),
            html.length.toString(),
        );
        check(
            'favorites: 上千个收藏夹也不会一次性渲染（抽屉未展开时列表不在 DOM 里）',
            (html.match(/收藏夹 \d+/g) ?? []).length <= 2,
            String((html.match(/收藏夹 \d+/g) ?? []).length),
        );
    }

    /* 本机路径导入的形态默认值：按扩展名猜（R68 之前默认「压缩包」，导入单文件直接报格式不合法） */
    {
        check(
            'plugin: 路径形态按扩展名猜（.zip → 压缩包，其余 → 单文件）',
            kindFromPath('C:\\x\\bili-audio.js') === 'file' &&
                kindFromPath('D:/a/Plugin.ZIP') === 'archive' &&
                kindFromPath('  release\\plugins\\x.js  ') === 'file',
            `${kindFromPath('a.zip')},${kindFromPath('a.js')}`,
        );
    }

    /* 歌词工具抽屉：方向键微调（纯函数）+ 同步参数缓存 */
    {
        check(
            'lyrics: 方向键微调（→ 更晚 / ← 更早，Shift 粗调，其它键不接管）',
            lyricsOffsetForKey('ArrowRight', false) === LYRICS_OFFSET_FINE_STEP_SEC &&
                lyricsOffsetForKey('ArrowLeft', false) === -LYRICS_OFFSET_FINE_STEP_SEC &&
                lyricsOffsetForKey('ArrowRight', true) === LYRICS_OFFSET_STEP_SEC &&
                lyricsOffsetForKey('ArrowUp', false) === null &&
                lyricsOffsetForKey('a', true) === null,
        );

        const globalScope = globalThis as unknown as {localStorage?: Storage};
        const backup = globalScope.localStorage;
        const values = new Map<string, string>();
        globalScope.localStorage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, String(value)),
            removeItem: (key: string) => void values.delete(key),
            clear: () => values.clear(),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        } as Storage;

        const choice = {
            source: 'src-a',
            trackId: '42',
            sourceName: '源 A',
            title: '那首歌',
            artist: '那个人',
        };
        saveLyricsChoice('local:42', choice);
        check(
            'lyrics sync: 记住手动挑的歌词来路',
            readLyricsSync('local:42').applied?.sourceName === '源 A' &&
                readLyricsSync('local:42').applied?.trackId === '42',
            JSON.stringify(readLyricsSync('local:42')),
        );
        check('lyrics sync: 来路能拼成歌词引用', appliedLyricsRef(choice) === 'src-a:42');
        /* 核心给的 `track.id` 已经是 `source:rawId`：原样存进来也必须拼成同一条引用，
           否则会拼出 `src-a:src-a:42` 这种永远取不到词的引用（R68 实测踩过） */
        check(
            'lyrics sync: 完整引用形态也能拼对（不重复加前缀）',
            appliedLyricsRef({...choice, trackId: 'src-a:42'}) === 'src-a:42' &&
                rawTrackIdOf('src-a', 'src-a:42') === '42' &&
                rawTrackIdOf('src-a', '42') === '42',
            appliedLyricsRef({...choice, trackId: 'src-a:42'}),
        );

        saveLyricsQuery('local:42', '  海阔天空  ');
        check(
            'lyrics sync: 关键词去掉首尾空白后记住，且不覆盖来路',
            readLyricsSync('local:42').query === '海阔天空' && readLyricsSync('local:42').applied?.source === 'src-a',
            JSON.stringify(readLyricsSync('local:42')),
        );

        clearLyricsChoice('local:42');
        check(
            'lyrics sync: 忘掉来路但保留关键词',
            readLyricsSync('local:42').applied === undefined && readLyricsSync('local:42').query === '海阔天空',
            JSON.stringify(readLyricsSync('local:42')),
        );

        values.set('gently:lyrics-sync', '{坏的 JSON');
        check('lyrics sync: 坏数据按空处理（不抛异常）', Object.keys(readLyricsSync('local:42')).length === 0);
        values.set(
            'gently:lyrics-sync',
            JSON.stringify({'local:42': {applied: {source: 'x'}, query: '  '}}),
        );
        check(
            'lyrics sync: 字段不全的来路与空关键词被丢弃',
            readLyricsSync('local:42').applied === undefined && readLyricsSync('local:42').query === undefined,
        );

        if (backup === undefined) delete globalScope.localStorage;
        else globalScope.localStorage = backup;
    }

    /* 记住的来路要真的用上：播放同一首时先按这条来路取词，而不是源自动给的词 */
    {
        const cached = {...s().library.local[0], id: 'zz-cached:777', source: 'zz-cached'};
        const refs: string[] = [];
        const globalScope = globalThis as unknown as {localStorage?: Storage};
        const backup = globalScope.localStorage;
        const values = new Map<string, string>();
        globalScope.localStorage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, String(value)),
            removeItem: (key: string) => void values.delete(key),
            clear: () => values.clear(),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        } as Storage;
        saveLyricsChoice('zz-cached:777', {
            source: 'remembered-src',
            /* 故意用**完整引用**形态：核心给的 `item.track.id` 就是这样，必须归一化后再拼 */
            trackId: 'remembered-src:remembered-track',
            sourceName: '记住的源',
            title: '记住的标题',
            artist: '记住的歌手',
        });
        /* 让「自动歌词」这条路真的会问核心：核心要认得这个源（`isCoreSource` 的判定依据） */
        rememberCoreSourceList([{id: 'zz-cached', enabled: true} as unknown as PluginSummary]);

        await withFakeCore(
            (command, params) => {
                if (command === 'catalog.lyrics') {
                    refs.push(String((params as {ref?: string}).ref ?? ''));
                    return envelope({format: 'lrc', content: '[00:01.00]记住的那一句'});
                }
                return failure('common.not_found', `未预置：${command}`);
            },
            async () => {
                actions.player.play(cached, [cached]);
                await new Promise((resolve) => setTimeout(resolve, 60));
                check(
                    'store: 播放时先按记住的来路取词（而不是源自动的词）',
                    refs.includes('remembered-src:remembered-track') &&
                        s().player.lyrics[0]?.text === '记住的那一句' &&
                        s().player.lyricsSource?.sourceName === '记住的源',
                    JSON.stringify({refs, lines: s().player.lyrics, source: s().player.lyricsSource}),
                );

                actions.player.restoreAutoLyrics();
                await new Promise((resolve) => setTimeout(resolve, 60));
                check(
                    'store: 「改回源歌词」清掉缓存并回到源自动的词',
                    readLyricsSync('zz-cached:777').applied === undefined &&
                        refs.some((ref) => ref === 'zz-cached:777'),
                    JSON.stringify(refs),
                );
                actions.player.stop();
            },
        );

        /* 撤离时把「核心认识的源」也清掉，后面的用例仍按浏览器模式跑 */
        rememberCoreSourceList(null);
        if (backup === undefined) delete globalScope.localStorage;
        else globalScope.localStorage = backup;
    }

    /* 歌词页（R144）：桌面「居中歌词 + 右上角图标栏」；移动「居中歌词 + 底部操作/进度/传输」 */
    {
        actions.player.play(first, s().library.local);
        const page = renderToString(
            <MemoryRouter>
                <ThemeProvider>
                    <NowPlayingView/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            'now-playing(桌面): 歌词工具 / 更多 / 定时关闭，播放条已有功能不重复',
            page.includes(first.title) &&
                (page.match(/aria-expanded="false"/g) ?? []).length >= 1 &&
                page.includes('aria-label="歌词工具"') &&
                page.includes('aria-label="更多功能"') &&
                page.includes('aria-label="定时关闭"') &&
                !page.includes('data-tool-tab=') &&
                !page.includes('type="text"'),
            String((page.match(/aria-expanded="false"/g) ?? []).length),
        );

        const mobile = renderToString(
            <MemoryRouter>
                <ThemeProvider>
                    <MobileNowPlaying/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            'now-playing(移动): 底部只放收藏 / 播放模式 / 音质 / 更多',
            mobile.includes('role="slider"') &&
                (mobile.match(/aria-label=/g) ?? []).length >= 6 &&
                mobile.includes('aria-label="收藏"') &&
                mobile.includes('音质：') &&
                !mobile.includes('aria-label="下载"') &&
                !mobile.includes('data-tool-tab='),
            String((mobile.match(/aria-label=/g) ?? []).length),
        );

        const centeredLyrics = renderToString(
            <Lyrics
                lines={[{time: 0, text: '第一句'}, {time: 5, text: '第二句'}]}
                elapsed={1}
                onSeek={() => undefined}
                centered
            />,
        );
        const leftLyrics = renderToString(
            <Lyrics
                lines={[{time: 0, text: '第一句'}]}
                elapsed={0}
                onSeek={() => undefined}
            />,
        );
        check(
            'now-playing: 歌词页用居中排版，桌面歌词窗口仍保持左对齐',
            centeredLyrics.includes('data-align="center"') &&
                leftLyrics.includes('data-align="left"'),
            `${centeredLyrics.length}/${leftLyrics.length}`,
        );

        const lyrics = renderToString(<LyricsTools active/>);
        check(
            'now-playing: 歌词格同时有细调与粗调按钮，且搜索框在同一层',
            lyrics.includes(`aria-label="-${LYRICS_OFFSET_FINE_STEP_SEC}"`) &&
                lyrics.includes(`aria-label="+${LYRICS_OFFSET_STEP_SEC}"`) &&
                lyrics.includes('type="text"'),
            lyrics.length.toString(),
        );

        const playback = renderToString(
            <MemoryRouter>
                <ThemeProvider>
                    <PlaybackTools onCollapse={() => undefined}/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            'now-playing: 播放格组合了播放模式、歌曲操作与音源音质',
            playback.includes('aria-pressed') && playback.includes('role="dialog"'),
            playback.length.toString(),
        );
    }

    /* 桌面歌词显示设置：默认值保守（不透明 / 关闭逐字），坏数据退回默认 */
    {
        const globalScope = globalThis as unknown as {localStorage?: Storage};
        const backup = globalScope.localStorage;
        const values = new Map<string, string>();
        globalScope.localStorage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, String(value)),
            removeItem: (key: string) => void values.delete(key),
            clear: () => values.clear(),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        } as Storage;

        const defaults = readLyricsWindowSettings();
        check(
            'lyrics settings: 默认不透明背景且不开启逐字展开',
            defaults.background === 'solid' && defaults.sweep === false,
            JSON.stringify(defaults),
        );
        const written = writeLyricsWindowSettings({background: 'transparent', sweep: true});
        check(
            'lyrics settings: 写入后可读回',
            written.background === 'transparent' &&
                written.sweep === true &&
                readLyricsWindowSettings().background === 'transparent',
            JSON.stringify(written),
        );
        values.set(LYRICS_SETTINGS_KEY, '{"background":"bogus","sweep":"yes"}');
        const repaired = readLyricsWindowSettings();
        check(
            'lyrics settings: 坏数据退回默认值（不把非法背景传给窗口）',
            repaired.background === 'solid' && repaired.sweep === false,
            JSON.stringify(repaired),
        );

        if (backup === undefined) delete globalScope.localStorage;
        else globalScope.localStorage = backup;
    }

    /* 桌面歌词窗口的摆放规则（纯函数）：记得的位置可用就用，不可见就回到底部居中 */
    {
        const monitor = {position: {x: 0, y: 0}, size: {width: 1920, height: 1080}};
        const size = {width: 760, height: 160};
        const fallback = defaultLyricsPosition([monitor], size);
        check(
            'desktop lyrics: 没记过位置时底部居中（留出底边距）',
            fallback.x === Math.round((1920 - 760) / 2) &&
                fallback.y === 1080 - 160 - LYRICS_BOTTOM_MARGIN,
            JSON.stringify(fallback),
        );

        const remembered = {x: 120, y: 300};
        check(
            'desktop lyrics: 记得的位置可用就原样使用',
            JSON.stringify(placeLyrics(remembered, [monitor], size)) === JSON.stringify(remembered),
            JSON.stringify(placeLyrics(remembered, [monitor], size)),
        );

        // 副屏被拔 / 换分辨率：旧坐标不在任何屏幕里 → 回到底部居中，不能放到看不见的地方
        const offscreen = {x: 4000, y: 2600};
        check(
            'desktop lyrics: 记住的位置已经不在屏幕里时回退到底部居中',
            JSON.stringify(placeLyrics(offscreen, [monitor], size)) === JSON.stringify(fallback),
            JSON.stringify(placeLyrics(offscreen, [monitor], size)),
        );

        // 大部分还在屏幕里、但右边/下边露出去一点：夹回屏幕内，保证整条歌词可见
        const halfOff = {x: 1220, y: 980};
        const clamped = placeLyrics(halfOff, [monitor], size);
        check(
            'desktop lyrics: 大半可见的位置被夹回屏幕内',
            clamped.x === 1920 - 760 && clamped.y === 1080 - 160,
            JSON.stringify(clamped),
        );

        // 大半已经出屏（拖出去太多）：宁可回退到底部居中，也不要露出半条看不见的歌词
        const mostlyOff = {x: 1500, y: 1020};
        check(
            'desktop lyrics: 大半出屏时回退到底部居中',
            JSON.stringify(placeLyrics(mostlyOff, [monitor], size)) === JSON.stringify(fallback),
            JSON.stringify(placeLyrics(mostlyOff, [monitor], size)),
        );

        // 第二块屏幕：落在它上面的位置也算「可见」
        const second = {position: {x: 1920, y: 0}, size: {width: 1280, height: 720}};
        const onSecond = {x: 2100, y: 200};
        check(
            'desktop lyrics: 副屏上的位置同样被认可',
            JSON.stringify(placeLyrics(onSecond, [monitor, second], size)) === JSON.stringify(onSecond),
            JSON.stringify(placeLyrics(onSecond, [monitor, second], size)),
        );
    }

    /* 桌面歌词「锁定（点击穿透）」：浏览器里没有窗口，但状态必须如实保存与回读，
       否则设置页会显示一个永远打不开的开关 */
    {
        // Node 里没有 localStorage：装一个最小实现（与浏览器同名同形），用完删掉
        const globalScope = globalThis as unknown as {localStorage?: Storage};
        const backup = globalScope.localStorage;
        const values = new Map<string, string>();
        globalScope.localStorage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, String(value)),
            removeItem: (key: string) => void values.delete(key),
            clear: () => values.clear(),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        } as Storage;

        check('desktop lyrics: 默认未锁定', windowService.desktopLyricsLocked() === false);
        const locked = await windowService.setDesktopLyricsLocked(true);
        check(
            'desktop lyrics: 锁定状态被持久化',
            locked === true && windowService.desktopLyricsLocked() === true,
            String(windowService.desktopLyricsLocked()),
        );
        await windowService.setDesktopLyricsLocked(false);
        check('desktop lyrics: 可以再解锁（解锁入口在设置页）', windowService.desktopLyricsLocked() === false);

        if (backup === undefined) delete globalScope.localStorage;
        else globalScope.localStorage = backup;
    }

    /* 2.x 宠物接口（当前无内置宠物）：宿主零成本、注册表与只读快照可用 */
    {
        check('pet: 未注册宠物时宿主不渲染任何东西', renderToString(<PetHost/>) === '');

        const pet = {
            id: 'smoke-pet',
            name: '冒烟宠物',
            version: '0.1.0',
            mount: () => ({dispose: () => undefined}),
        };
        const unregister = registerPet(pet);
        check(
            'pet: 注册后宿主出现容器',
            listPets().length === 1 && renderToString(<PetHost/>).includes('data-pet-host'),
        );
        const unregisterReplacement = registerPet({...pet, name: '冒烟宠物（覆盖）'});
        check('pet: 同 id 覆盖而不是重复', listPets().length === 1 && listPets()[0].name === '冒烟宠物（覆盖）');
        // 旧注册返回的注销函数不应误删「覆盖后」的新宠物
        unregister();
        check('pet: 旧的注销函数不会删掉覆盖后的注册', listPets().length === 1);
        unregisterReplacement();
        check('pet: 注销后注册表清空', listPets().length === 0);

        actions.player.play(first, s().library.local);
        await new Promise((resolve) => setTimeout(resolve, 220));
        actions.player.setProgress(20, 200);
        const snapshot = petPlaybackSnapshot();
        check(
            'pet: 只读快照含曲目 / 播放态 / 歌词行 / 主题',
            snapshot.track?.title === first.title &&
                snapshot.playing &&
                snapshot.duration === 200 &&
                snapshot.lyric !== null &&
                (snapshot.theme === 'light' || snapshot.theme === 'dark'),
            JSON.stringify(snapshot),
        );
        actions.player.stop();
        clearPets();

        /* ---------------- 宠物 M1：内置宠物 + 独立服务门面 ---------------- */
        // 宠物默认关（2.x 形态，1.x 阶段只做预开发）；设置页的开关是显式 opt-in
        check('pet: 实验开关默认关闭', s().ui.petEnabled === false);
        actions.ui.setPetEnabled(true);
        check('pet: 实验开关可打开', s().ui.petEnabled === true);
        actions.ui.setPetEnabled(false);

        // 浏览器预览没有 pet 引擎：门面必须如实报「不支持」，而不是装作成功
        const petState = await petService.state();
        check(
            'pet: 浏览器下宠物命令如实报 unsupported_platform',
            petState.ok === false && petState.error?.code === 'common.unsupported_platform',
            JSON.stringify(petState),
        );

        // 内置宠物的规格必须是**自洽**的（前端不预解析，但写错同样要到运行时才炸）
        const builtinSpec = JSON.parse(BUILTIN_PET_SPEC) as {
            id: string;
            animations: {name: string}[];
            behaviors: {then: {kind: string; animation?: string}}[];
        };
        const animationNames = builtinSpec.animations.map((animation) => animation.name);
        check(
            'pet: 内置宠物规格自洽（动画存在、行为只引用已有动画）',
            builtinSpec.id === 'gently-mascot' &&
                animationNames.length > 0 &&
                builtinSpec.behaviors.every(
                    (behavior) =>
                        behavior.then.kind !== 'play' ||
                        (behavior.then.animation !== undefined &&
                            animationNames.includes(behavior.then.animation)),
                ),
            JSON.stringify(builtinSpec.behaviors),
        );
        check(
            'pet: 渲染器注册后宿主出现容器（M2 统一渲染器）',
            (() => {
                const unregisterBuiltin = registerCorePet();
                const html = renderToString(<PetHost/>);
                unregisterBuiltin();
                return html.includes('data-pet-host') && listPets().length === 0;
            })(),
        );

        /* ---------------- 宠物图集布局：网格与单行帧条 ---------------- */
        // 网格：192×208 的格子、8 列 9 行，整图 1536×1872，显示高 = 208/2 = 104（整数倍，像素画才不糊）
        const gridPlan = planAtlas(
            {
                atlasLayout: {frameWidth: 192, frameHeight: 208, columns: 8, rows: 9},
                animations: [
                    {name: 'idle', frames: 6, row: 0},
                    {name: 'runLeft', frames: 8, row: 1},
                    {name: 'inspect', frames: 6, row: 8},
                ],
            },
            1536,
            1872,
        );
        check(
            'pet: 网格图集按整数倍缩放（0.5x：96×104 的格子、偏移都落在整像素）',
            gridPlan !== null &&
                gridPlan.height === 104 &&
                gridPlan.width === 96 &&
                gridPlan.backgroundSize === '768px 936px' &&
                gridPlan.frames.length === 3 &&
                gridPlan.frames[0].length === 6 &&
                gridPlan.frames[1].length === 8 &&
                gridPlan.frames[2][0].y === 8 * 104 &&
                gridPlan.frames[1][5].x === 5 * 96 &&
                gridPlan.frames.every((animation) =>
                    animation.every((frame) =>
                        Number.isInteger(frame.x) && Number.isInteger(frame.y),
                    ),
                ),
            JSON.stringify(gridPlan?.frames[2]), // eslint-disable-line
        );
        // 非整数倍高度也要把偏移取整（否则背景偏移落在半像素上，浏览器会重采样出毛边）
        const oddPlan = planAtlas(
            {atlasLayout: {frameWidth: 192, frameHeight: 208, columns: 8, rows: 9}, animations: [{name: 'idle', frames: 3, row: 0}]},
            1536,
            1872,
            96,
        );
        check(
            'pet: 非整数倍缩放的偏移会被取整（不留半像素）',
            oddPlan !== null &&
                oddPlan.frames[0].every((frame) => Number.isInteger(frame.x)) &&
                Number.isInteger(oddPlan.width) &&
                oddPlan.backgroundSize.split(' ').every((part) => Number.isInteger(parseFloat(part))),
            String(oddPlan?.backgroundSize),
        );

        /* ---------------- 每行的显示适配（fit）：修「切动画时宠物突然变大」 ---------------- */
        // 素材各行角色画得大小不一（实测内置素材差到 ~20%）：fit.scale 把整行等比缩放，
        // 盒子取所有行里最大的那一格（放大不裁切），每行底部对齐（脚底不动）。
        const fitPlan = planAtlas(
            {
                atlasLayout: {frameWidth: 192, frameHeight: 208, columns: 8, rows: 9},
                animations: [
                    {name: 'idle', frames: 6, row: 0},
                    {name: 'runLeft', frames: 8, row: 1, fit: {scale: 0.84}},
                    {name: 'run', frames: 6, row: 7, fit: {scale: 1.16}},
                ],
            },
            1536,
            1872,
        );
        check(
            'pet: 每行可以有自己的缩放（盒子取最大那一格，放大不留裁切）',
            fitPlan !== null &&
                fitPlan.width === 111 &&
                fitPlan.height === 121 &&
                fitPlan.frameSizes[0].width === 96 &&
                fitPlan.frameSizes[0].height === 104 &&
                fitPlan.frameSizes[1].width === 81 &&
                fitPlan.frameSizes[2].height === 121,
            JSON.stringify(fitPlan?.frameSizes), // eslint-disable-line
        );
        check(
            'pet: 缩放后的行按「水平居中 + 底部对齐」摆好（切动画时脚底不动）',
            fitPlan !== null &&
                fitPlan.anchors[0].x === 8 &&
                fitPlan.anchors[0].y === 17 &&
                fitPlan.anchors[1].x === 15 &&
                fitPlan.anchors[1].y === 34 &&
                fitPlan.anchors[2].x === 0 &&
                fitPlan.anchors[2].y === 0,
            JSON.stringify(fitPlan?.anchors), // eslint-disable-line
        );
        // 每帧真的按各自的行缩放取偏移（0.84 的行第 5 帧 = 5 × 96 × 0.84 ≈ 403）
        // 窗口比名义格子小 0~1px（起点 ceil、终点 floor）：背景落在半像素上时不会采到相邻格的像素
        check(
            'pet: 帧偏移按各自行的缩放算（不是整张图一个倍率）',
            fitPlan !== null &&
                frameBox(fitPlan, 1, 5).offsetX === 404 &&
                frameBox(fitPlan, 2, 5).offsetX === Math.round(5 * 96 * 1.16) &&
                frameBox(fitPlan, 1, 5).width === 111 &&
                frameBox(fitPlan, 1, 5).left === 16 &&
                frameBox(fitPlan, 1, 5).top === 35 &&
                frameBox(fitPlan, 1, 5).frameWidth === 79 &&
                frameBox(fitPlan, 1, 5).frameHeight === 86 &&
                fitPlan.frames[1].every((frame) => Number.isInteger(frame.x)),
            JSON.stringify(frameBox(fitPlan!, 1, 5)), // eslint-disable-line
        );
        /* 这条是「上一帧的线段」的回归守卫：1.08 倍时格子实际是 207.375×224.666px，
           偏移取整后可能落到格子外面 0.6px，pixelated 就会把上一行/列的最后一像素带出来。 */
        const fractionalPlan = planAtlas(
            {
                atlasLayout: {frameWidth: 192, frameHeight: 208, columns: 8, rows: 9},
                animations: [{name: 'run', frames: 6, row: 7, fit: {scale: 1.08}}],
            },
            1536,
            1872,
            208,
        );
        const fractionalBox = fractionalPlan ? frameBox(fractionalPlan, 0, 5) : null;
        const fractionalCell = {
            width: (192 * Math.round(1536 * 1.08)) / 1536,
            height: (208 * Math.round(1872 * 1.08)) / 1872,
        };
        check(
            'pet: 非整数倍缩放的帧窗口严格落在格子里（不会带出相邻帧的线段）',
            fractionalBox !== null &&
                fractionalBox.offsetX >= 5 * fractionalCell.width &&
                fractionalBox.offsetX + fractionalBox.frameWidth <= 6 * fractionalCell.width &&
                fractionalBox.offsetY >= 7 * fractionalCell.height &&
                fractionalBox.offsetY + fractionalBox.frameHeight <= 8 * fractionalCell.height,
            JSON.stringify(fractionalBox), // eslint-disable-line
        );
        // 没有 fit 的包：尺寸与从前一模一样（老宠物包不受影响）
        check(
            'pet: 没写 fit 的包尺寸不变（96×104、盒子 = 一格）',
            gridPlan !== null && gridPlan.width === 96 && gridPlan.height === 104,
            `${gridPlan?.width}×${gridPlan?.height}`,
        );
        // look 两行永远是「同一张脸」：不参与 fit，按基础缩放摆
        const fitLookPlan = planAtlas(
            {
                atlasLayout: {frameWidth: 192, frameHeight: 208, columns: 8, rows: 11},
                animations: [{name: 'idle', frames: 6, row: 0, fit: {scale: 0.84}}],
                lookRows: [9, 10],
            },
            1536,
            2288,
        );
        check(
            'pet: look 格子不参与 fit（按基础缩放摆，方向不会缩小一圈）',
            fitLookPlan !== null &&
                lookBox(fitLookPlan, 0)?.left === Math.round((fitLookPlan.width - 96) / 2) &&
                lookBox(fitLookPlan, 0)?.offsetX === 0 &&
                lookBox(fitLookPlan, 15)?.offsetY === 10 * 104 &&
                lookBox(fitLookPlan, 0)?.frameHeight === 104 &&
                fitLookPlan.frames[0][0].y === 0,
            JSON.stringify(lookBox(fitLookPlan!, 15)), // eslint-disable-line
        );
        /* ---------------- 白底图集去底（社区包常见没有 alpha） ---------------- */
        // 2×2 白底 + 一个彩色像素：没有透明像素 → 判定「要去底」，底色取左上角
        const opaqueSheet = new Uint8ClampedArray([
            255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 240, 180, 200, 255,
        ]);
        const matte = backgroundToStrip(opaqueSheet, 2, 2);
        check(
            'pet: 没有透明通道的图集会判定为「需要去底」（取角落底色）',
            matte !== null && matte.r === 255 && matte.g === 255 && matte.b === 255,
            JSON.stringify(matte),
        );
        const stripped = new Uint8ClampedArray(opaqueSheet);
        const cleared = stripBackground(stripped, matte ?? {r: 255, g: 255, b: 255});
        check(
            'pet: 去底只清底色像素，角色像素保留',
            cleared === 3 &&
                stripped[3] === 0 &&
                stripped[15] === 255,
            `${cleared} / ${[...stripped].join(',')}`,
        );
        // 已经有透明像素的图集不动它（我们的内置图集就是这种）
        const alphaSheet = new Uint8ClampedArray([
            255, 255, 255, 255, 200, 120, 160, 255, 255, 255, 255, 255, 0, 0, 0, 0,
        ]);
        check(
            'pet: 本来带 alpha 的图集不会被误抠',
            backgroundToStrip(alphaSheet, 2, 2) === null,
        );
        // 全不透明的深色满幅图（比如一整张夜景）不该被抠成透明
        const darkSheet = new Uint8ClampedArray([10, 10, 10, 255, 10, 10, 10, 255]);
        check(
            'pet: 深色满幅图不会被当成「白底」抠掉',
            backgroundToStrip(darkSheet, 2, 1) === null,
        );
        // 图集 MIME 必须按文件类型给：写死 png 会让 webp 图集（Codex Pet 全是 webp）解码失败
        check(
            'pet: 图集 MIME 按文件类型给（webp 不会被标成 png）',
            atlasMime('spritesheet.webp') === 'image/webp' &&
                atlasMime('SPRITESHEET.WEBP') === 'image/webp' &&
                atlasMime('atlas.png') === 'image/png' &&
                atlasDataUrl('AAAA', 'spritesheet.webp').startsWith('data:image/webp;base64,'),
            atlasMime('spritesheet.webp'),
        );
        // 缩略图取源矩形：plan 里的偏移是「缩放后」的像素，折算回原图坐标才是 192×208 的格子
        const previewSource = frameSourceRect(
            {image: {naturalWidth: 1536, naturalHeight: 1872} as HTMLImageElement, plan: gridPlan!},
            1,
            2,
        );
        check(
            'pet: 缩略图按原图格子取帧（0.5 缩放要折回去）',
            previewSource !== null &&
                previewSource.x === 384 &&
                previewSource.y === 208 &&
                previewSource.w === 192 &&
                previewSource.h === 208,
            JSON.stringify(previewSource),
        );

        /* ---------------- look 两行（Codex v2）：16 个方向怎么落在格子里 ---------------- */
        const lookPlan = planAtlas(
            {
                atlasLayout: {frameWidth: 192, frameHeight: 208, columns: 8, rows: 11},
                lookRows: [9, 10],
                animations: [{name: 'idle', frames: 6, row: 0}],
            },
            1536,
            2288,
        );
        check(
            'pet: 16 个 look 方向按 8 格一行铺满两行（0 = 正上）',
            lookPlan?.lookFrames !== null &&
                lookPlan?.lookFrames?.length === 16 &&
                lookPlan?.lookFrames?.[0].x === 0 &&
                lookPlan?.lookFrames?.[0].y === 9 * 104 &&
                lookPlan?.lookFrames?.[7].x === 7 * 96 &&
                lookPlan?.lookFrames?.[8].y === 10 * 104,
            JSON.stringify(lookPlan?.lookFrames?.slice(7, 9)),
        );
        check(
            'pet: 没有 lookRows 的包不生成 look 偏移（v1 图集不会画错）',
            gridPlan?.lookFrames === null,
        );

        // 单行帧条（老格式）：400×100 的图，4+2 帧 → 每帧 400/6 宽，第二个动画从第 5 格开始
        const stripPlan = planAtlas(
            {animations: [{name: 'idle', frames: 4}, {name: 'happy', frames: 2}]},
            400,
            100,
            96,
        );
        check(
            'pet: 单行帧条仍按总帧数等分（老宠物包不被新格式挤掉）',
            stripPlan !== null &&
                stripPlan.width === Math.round((400 / 6) * 0.96) &&
                stripPlan.frames[0][1].x === stripPlan.width &&
                stripPlan.frames[1][0].x === stripPlan.width * 4 &&
                stripPlan.frames.every((animation) => animation.every((frame) => frame.y === 0)),
            JSON.stringify(stripPlan),
        );
        check(
            'pet: 布局参数不成立时不画（退回程序化渲染，而不是画半个头）',
            planAtlas({atlasLayout: {frameWidth: 0, frameHeight: 208, columns: 8, rows: 9}, animations: [{name: 'idle', frames: 1}]}, 1536, 1872, 96) === null &&
                planAtlas({animations: []}, 100, 100, 96) === null &&
                planAtlas({animations: [{name: 'idle', frames: 1}]}, 0, 100, 96) === null,
        );

        // 内置宠物的网格必须与图集自洽（帧数不超过列数、行号落在图里）
        const builtinLayout = (
            JSON.parse(BUILTIN_PET_SPEC) as {
                atlasLayout?: {columns: number; rows: number};
                animations: {name: string; frames: number; row?: number}[];
            }
        ).atlasLayout;
        const builtinAnimations = (
            JSON.parse(BUILTIN_PET_SPEC) as {
                animations: {name: string; frames: number; row?: number; motion?: string}[];
            }
        ).animations;
        check(
            'pet: 内置宠物用网格图集且每个动画都落在图里',
            builtinLayout !== undefined &&
                builtinAnimations.length === 9 &&
                builtinAnimations.every(
                    (animation, index) =>
                        animation.frames <= builtinLayout.columns &&
                        (animation.row ?? index) < builtinLayout.rows,
                ),
            JSON.stringify(builtinLayout),
        );
        check(
            'pet: 内置宠物的 9 个动作名就是素材的那 9 个',
            builtinAnimations.map((animation) => animation.name).join(',') ===
                'idle,runLeft,runRight,wave,jump,fail,wait,run,inspect',
            builtinAnimations.map((animation) => animation.name).join(','),
        );
        check(
            'pet: 只有 runLeft/runRight 可位移，其余动作必须原地（R139）',
            builtinAnimations.every((animation) =>
                animation.name === 'runLeft' || animation.name === 'runRight'
                    ? animation.motion === 'walk'
                    : animation.motion === 'none',
            ),
            builtinAnimations.map((animation) => `${animation.name}:${animation.motion}`).join(','),
        );

        check(
            'pet: 尺寸是 min–max 的连续值（旧三档仍能读回）',
            DEFAULT_PET_SIZE === 208 &&
                PET_DISPLAY_HEIGHT.small === 104 &&
                PET_DISPLAY_HEIGHT.medium === 208 &&
                PET_DISPLAY_HEIGHT.large === 312 &&
                parsePetSize('large') === 312 &&
                parsePetSize('120') === 120 &&
                parsePetSize('broken') === DEFAULT_PET_SIZE &&
                parsePetSize(9999) === PET_SIZE_MAX &&
                parsePetSize(1) === PET_SIZE_MIN &&
                clampPetSize(160.4) === 160 &&
                nextPetSize(312) === 104,
        );

        /* 右键先开卡片，卡片里的入口才进完整面板：单值状态机保证两者互斥。
           浏览器里跑不到这条交互分支，所以状态机必须是纯函数（见 core-pet.ts）。 */
        check(
            'pet: 右键先开卡片、点入口才进控制面板（卡片与面板互斥）',
            nextPetSurface('none', 'contextmenu') === 'card' &&
                nextPetSurface('card', 'openPanel') === 'panel' &&
                nextPetSurface('card', 'contextmenu') === 'none' &&
                nextPetSurface('panel', 'contextmenu') === 'none' &&
                nextPetSurface('panel', 'dismiss') === 'none' &&
                isPetSurfaceOpen('card') &&
                isPetSurfaceOpen('panel') &&
                !isPetSurfaceOpen('none'),
        );
        check(
            'pet: 卡片只放喂食 / 摸摸与「控制面板」入口（尺寸 / 走动 / 隐藏留在面板里）',
            PET_CARD_ACTIONS.join(',') === 'feed,touch',
            PET_CARD_ACTIONS.join(','),
        );
        check(
            'pet: 控制面板分区为 快捷 / 外观 / 行为（后续功能有落点）',
            PET_PANEL_SECTIONS.join(',') === 'quick,appearance,behavior',
            PET_PANEL_SECTIONS.join(','),
        );
        /* 大小只有滑杆 + 数字输入：三档预设按钮已从面板里删除，不再有两套尺寸控件 */
        check(
            'pet: 大小只有滑杆 + 数字输入（面板里没有预设按钮）',
            PET_SIZE_CONTROLS.join(',') === 'slider,number',
            PET_SIZE_CONTROLS.join(','),
        );
        const petPad = PET_HUD_RESERVE + PET_HUD_GAP;
        const petLargeWindow = petWindowDimensions({width: 288, height: 312});
        const petSmallWindow = petWindowDimensions({width: 104, height: 112});
        check(
            'pet: 窗口是以本体为中心的对称画布（四边各留一份 HUD 槽位）',
            petLargeWindow.width === 288 + petPad * 2 &&
                petLargeWindow.height === 312 + petPad * 2 &&
                petSmallWindow.width === 104 + petPad * 2 &&
                petSmallWindow.height === 112 + petPad * 2,
            JSON.stringify({petLargeWindow, petSmallWindow}),
        );

        /* 控制面板是普通窗口（R150）：记得的位置要可见才沿用，否则回主屏居中；
           位置与尺寸分开存，副屏拔掉后不会把面板放到看不见的地方。 */
        const panelMonitor = [{x: 0, y: 0, width: 1920, height: 1080}];
        const panelSize = {width: 720, height: 1040};
        check(
            'pet: 控制面板位置记忆（可见才沿用，越界回居中并被夹进屏幕）',
            JSON.stringify(placePetPanel(null, panelMonitor, panelSize)) === JSON.stringify({x: 600, y: 20}) &&
                JSON.stringify(placePetPanel({x: 100, y: 120}, panelMonitor, panelSize)) ===
                    JSON.stringify({x: 100, y: 40}) &&
                JSON.stringify(placePetPanel({x: -1500, y: -900}, panelMonitor, panelSize)) ===
                    JSON.stringify({x: 600, y: 20}),
            JSON.stringify({
                fallback: placePetPanel(null, panelMonitor, panelSize),
                saved: placePetPanel({x: 100, y: 120}, panelMonitor, panelSize),
                offscreen: placePetPanel({x: -1500, y: -900}, panelMonitor, panelSize),
            }),
        );

        /* 宠物窗口的事件名：Tauri 只认字母数字与 `- / : _`，带点号的事件会整条丢失
           （命令照常返回、只是收不到——见 GOTCHAS §31）。这里把常量全量守一遍。 */
        check(
            'pet: 宠物窗口事件名都在 Tauri 接受的字符集内',
            [
                PET_HITBOX_EVENT,
                PET_LOCK_EVENT,
                PET_ROAM_EVENT,
                PET_SIZE_EVENT,
                PET_MENU_EVENT,
                PET_PROFILE_EVENT,
                PET_LOOK_EVENT,
                PET_WALK_EVENT,
                PET_DRAGGING_EVENT,
                PET_WINDOW_EVENTS.update,
                PET_WINDOW_EVENTS.ready,
                PET_WINDOW_EVENTS.closed,
                PET_WINDOW_EVENTS.reset,
            ].every((name) => EVENT_NAME_PATTERN.test(name)),
            [
                PET_HITBOX_EVENT,
                PET_LOCK_EVENT,
                PET_ROAM_EVENT,
                PET_SIZE_EVENT,
                PET_MENU_EVENT,
                PET_PROFILE_EVENT,
                PET_LOOK_EVENT,
                PET_WALK_EVENT,
                PET_DRAGGING_EVENT,
            ].join(','),
        );

        /* ---------------- 宠物窗口（独立置顶小窗） ---------------- */
        const monitor = [{x: 0, y: 0, width: 1920, height: 1080}];
        const petBody = {width: 200, height: 200};
        const petHud = {width: PET_HUD_RESERVE, height: PET_HUD_RESERVE, gap: PET_HUD_GAP};
        const petWindow = {
            width: petBody.width + petPad * 2,
            height: petBody.height + petPad * 2,
        };
        const screenAnchor = (layout: {window: {x: number; y: number}; anchor: {x: number; y: number}}) => ({
            x: layout.window.x + layout.anchor.x,
            y: layout.window.y + layout.anchor.y,
        });
        const screenHud = (layout: {
            window: {x: number; y: number};
            hudRect: {x: number; y: number; width: number; height: number};
        }) => ({
            x: layout.window.x + layout.hudRect.x,
            y: layout.window.y + layout.hudRect.y,
            width: layout.hudRect.width,
            height: layout.hudRect.height,
        });
        const rectInside = (
            rect: {x: number; y: number; width: number; height: number},
            bounds: {x: number; y: number; width: number; height: number},
        ): boolean =>
            rect.width <= bounds.width &&
            rect.height <= bounds.height &&
            rect.x >= bounds.x &&
            rect.y >= bounds.y &&
            rect.x + rect.width <= bounds.x + bounds.width &&
            rect.y + rect.height <= bounds.y + bounds.height;
        const bodyInside = (
            layout: {window: {x: number; y: number}; anchor: {x: number; y: number}},
            bounds: {x: number; y: number; width: number; height: number} = monitor[0],
        ): boolean => {
            const anchor = screenAnchor(layout);
            return rectInside(
                {
                    x: anchor.x - petBody.width / 2,
                    y: anchor.y - petBody.height,
                    width: petBody.width,
                    height: petBody.height,
                },
                bounds,
            );
        };
        const hudInside = (
            layout: Parameters<typeof screenHud>[0],
            bounds: {x: number; y: number; width: number; height: number} = monitor[0],
        ): boolean => rectInside(screenHud(layout), bounds);
        /* 槽位不仅要在屏幕里，还得在**窗口画布**里：窗口外的 DOM 会被直接裁掉，
           上方菜单被截断的旧问题就出在画布上沿留白不够。 */
        const hudInCanvas = (layout: {
            hudRect: {x: number; y: number; width: number; height: number};
        }): boolean =>
            rectInside(layout.hudRect, {x: 0, y: 0, width: petWindow.width, height: petWindow.height});

        // 默认位置：本体在主屏右下角；贴右边 → 面板放左侧。窗口允许越界（透明画布）
        const petPlacement = placePet(null, monitor, petBody, petHud, petWindow);
        const defaultAnchor = screenAnchor(petPlacement);
        check(
            'pet: 默认把本体摆在主屏右下角（贴右边 → 面板在左侧，窗口可越界）',
            defaultAnchor.x === 1920 - PET_WINDOW_MARGIN - petBody.width / 2 &&
                defaultAnchor.y === 1080 - PET_WINDOW_MARGIN &&
                petPlacement.hud === 'left' &&
                bodyInside(petPlacement) &&
                hudInside(petPlacement) &&
                petPlacement.window.y + petWindow.height > 1080,
            JSON.stringify(petPlacement),
        );
        // 用户拖动过就尊重脚底锚点（贴近左边时面板放右侧）
        const savedPet = placePet({x: 300, y: 260}, monitor, petBody, petHud, petWindow);
        const savedAnchor = screenAnchor(savedPet);
        check(
            'pet: 记住的脚底锚点优先于默认位置（贴近左边 → 面板在右侧）',
            savedAnchor.x === 300 && savedAnchor.y === 260 && savedPet.hud === 'right' && hudInside(savedPet),
            JSON.stringify(savedPet),
        );
        // 本体四个角都到得了：本体贴边、面板换到屏幕内侧，槽位永远整块可见
        const corners = [
            {name: '左上', x: petBody.width / 2, y: petBody.height, hud: 'right'},
            {name: '右上', x: 1920 - petBody.width / 2, y: petBody.height, hud: 'left'},
            {name: '左下', x: petBody.width / 2, y: 1080, hud: 'right'},
            {name: '右下', x: 1920 - petBody.width / 2, y: 1080, hud: 'left'},
        ] as const;
        const cornersOk = corners.every((corner) => {
            const layout = layoutPetWindow(
                {x: corner.x, y: corner.y},
                petBody,
                petHud,
                petWindow,
                monitor,
            );
            const anchor = screenAnchor(layout);
            return (
                anchor.x === corner.x &&
                anchor.y === corner.y &&
                layout.hud === corner.hud &&
                bodyInside(layout) &&
                hudInside(layout) &&
                hudInCanvas(layout)
            );
        });
        check('pet: 本体能到屏幕四个角（面板换到内侧，不限制本体）', cornersOk, JSON.stringify(corners));

        // 上方差 1px 放不下就翻到下方：菜单不会再被屏幕/窗口上沿裁掉
        const roomAbove = PET_HUD_RESERVE + PET_HUD_GAP;
        const justFits = layoutPetWindow(
            {x: 500, y: roomAbove + petBody.height},
            petBody,
            petHud,
            petWindow,
            monitor,
        );
        const justMisses = layoutPetWindow(
            {x: 500, y: roomAbove + petBody.height - 1},
            petBody,
            petHud,
            petWindow,
            monitor,
        );
        check(
            'pet: HUD 在上/在下按屏幕空间自动翻转（差 1px 也不硬塞），上方也完整落在画布里',
            justFits.hud === 'above' &&
                justMisses.hud === 'below' &&
                hudInside(justMisses) &&
                hudInCanvas(justFits) &&
                hudInCanvas(justMisses),
            JSON.stringify({justFits, justMisses}),
        );

        /* ---------------- 本体尺寸 vs 精灵尺寸（R142 反馈 #1 的机制澄清） ---------------- */
        // frameBox 返回的是「所有动画里最大的格子」（plan.width/height）：逐帧不变；
        // 变的只有精灵图层的 frameWidth/frameHeight。所以「紫底大小逐帧不同」不可能来自
        // body 的 width/height，只能是元素底色漏出来了（旧版靠 `.sprite` 类覆盖，漏一次就露）。
        const boxSizes = gridPlan
            ? gridPlan.frames.map((frames, animation) =>
                  frames.map((_frame, frame) => frameBox(gridPlan!, animation, frame)),
              )
            : [];
        check(
            'pet: 本体盒子尺寸只由 plan 决定（逐帧不变，变的是精灵图层的格宽/格高）',
            gridPlan !== null &&
                boxSizes.length > 0 &&
                boxSizes.every((boxes) =>
                    boxes.every(
                        (box) => box.width === gridPlan.width && box.height === gridPlan.height,
                    ),
                ) &&
                boxSizes[0][0].frameWidth === 96 &&
                boxSizes[0][0].frameHeight === 104,
            JSON.stringify(boxSizes[0]?.[0]),
        );

        /* ---------------- 命中区域：只认角色真正占的像素（R142 反馈 #3） ---------------- */
        // 扫 alpha：只有透明像素时没有包围盒；阈值以下的噪声不算角色像素；块状像素得到紧包围盒
        const scanPixels = new Uint8ClampedArray(10 * 10 * 4);
        for (let y = 3; y < 6; y += 1) {
            for (let x = 2; x < 5; x += 1) scanPixels[(y * 10 + x) * 4 + 3] = 255;
        }
        scanPixels[(8 * 10 + 8) * 4 + 3] = 4;
        const scanned = opaqueBoundsInRect(scanPixels, 10, 10, {x: 0, y: 0, width: 10, height: 10});
        check(
            'pet: 逐帧扫描 alpha 得到紧包围盒（低阈值噪声不算、全透明帧为 null）',
            scanned !== null &&
                scanned.x === 2 &&
                scanned.y === 3 &&
                scanned.width === 3 &&
                scanned.height === 3 &&
                opaqueBoundsInRect(new Uint8ClampedArray(16), 2, 2, {x: 0, y: 0, width: 2, height: 2}) === null,
            JSON.stringify(scanned),
        );

        // 原图包围盒 → 本体盒子内坐标：必须和精灵图层的背景缩放/偏移完全一致
        const mappedBounds = gridPlan
            ? atlasBoundsToBox(frameBox(gridPlan, 0, 0), gridPlan, {x: 100, y: 200, width: 50, height: 60})
            : null;
        check(
            'pet: 不透明包围盒按背景缩放/偏移换算到本体盒子（和精灵图层同一套坐标）',
            mappedBounds !== null &&
                mappedBounds.x === 50 &&
                mappedBounds.y === 100 &&
                mappedBounds.width === 25 &&
                mappedBounds.height === 30,
            JSON.stringify(mappedBounds),
        );

        // 合成包围盒（每帧都在自己的格子里）：命中矩形应比整个格子小——
        // 这正是「鼠标没碰到宠物也能交互」的根因。
        const syntheticBounds: FrameAlphaBounds = (gridPlan?.frames ?? []).map((animation) =>
            animation.map((_offset, frame) => ({
                x: 40 + frame * 192,
                y: 60,
                width: 100,
                height: 100,
            })),
        );
        const syntheticRect = gridPlan ? animationOpaqueRect(gridPlan, syntheticBounds, 0) : null;
        const syntheticHit = syntheticRect
            ? bodyHitRect({x: 20, y: 10, width: 96, height: 104}, syntheticRect, 2)
            : null;
        check(
            'pet: 命中矩形只覆盖当前动画的不透明像素（不再上报整个图集格子）',
            syntheticRect !== null &&
                syntheticRect.x === 20 &&
                syntheticRect.y === 30 &&
                syntheticRect.width === 50 &&
                syntheticRect.height === 50 &&
                syntheticHit !== null &&
                syntheticHit.x === 38 &&
                syntheticHit.y === 38 &&
                syntheticHit.width === 54 &&
                syntheticHit.height === 54,
            JSON.stringify({syntheticRect, syntheticHit}),
        );
        // 算不出包围盒（旧包 / 画布不可用）时退回整个本体盒子，不能让宠物点不到
        check(
            'pet: 算不出包围盒时命中区域退回整个本体（宁可多算，不能点不到）',
            bodyHitRect({x: 1, y: 2, width: 3, height: 4}, null).width === 3 &&
                unionRect(null, null) === null,
        );
        // 命中区域清空必须**发空列表**（旧版 `rects.length === 0` 直接 return，宿主会留下幽灵热区）
        check(
            'pet: 可交互区域为空时上报空列表（窗口隐藏/关闭不会留下陈旧热区）',
            hitAreaKey([]) === 'empty' &&
                hitAreaKey([{x: 1, y: 2, width: 3, height: 4}]) !== 'empty' &&
                hitAreaPayload([]).rects.length === 0 &&
                hitAreaPayload([]).body === null,
            hitAreaKey([]),
        );
        // 一次降采样扫描出每帧包围盒：超界的帧为 null，包围盒不串到相邻格子
        const samplePlan = planAtlas(
            {
                atlasLayout: {frameWidth: 8, frameHeight: 8, columns: 2, rows: 1},
                animations: [{name: 'idle', frames: 2, row: 0}],
            },
            16,
            8,
            8,
        );
        const samplePixels = new Uint8ClampedArray(16 * 8 * 4);
        for (let y = 2; y < 5; y += 1) {
            for (let x = 2; x < 5; x += 1) samplePixels[(y * 16 + x) * 4 + 3] = 255;
        }
        const sampleBounds = samplePlan
            ? measureAtlasAlpha({data: samplePixels, width: 16, height: 8, scale: 1}, samplePlan)
            : null;
        const firstSample = sampleBounds?.frames[0]?.[0] ?? null;
        check(
            'pet: 降采样一次扫出每帧包围盒（无像素的帧为 null，不会串格）',
            sampleBounds !== null &&
                firstSample !== null &&
                firstSample.x >= 0 &&
                firstSample.x + firstSample.width <= 8 &&
                sampleBounds.frames[0]?.[1] === null,
            JSON.stringify(sampleBounds?.frames),
        );
        // look 朝向也有自己的格子：命中矩形必须按 look 的绘制参数换算（不能沿用 idle 帧）
        const lookBounds: (PixelRect | null)[] = Array.from({length: 16}, () => null);
        lookBounds[0] = {x: 0, y: 9 * 208, width: 192, height: 208};
        const lookRect = fitLookPlan ? lookOpaqueRect(fitLookPlan, lookBounds, 0) : null;
        const lookBox0 = fitLookPlan ? lookBox(fitLookPlan, 0) : null;
        check(
            'pet: look 朝向的命中矩形按 look 格子换算（和 look 的绘制参数一致）',
            lookRect !== null &&
                lookBox0 !== null &&
                lookRect.x === lookBox0.left &&
                lookRect.y === lookBox0.top &&
                lookRect.width === lookBox0.frameWidth &&
                lookRect.height === lookBox0.frameHeight,
            JSON.stringify({lookRect, lookBox0}),
        );

        /* ---------------- 气泡锚点与尾巴（R142 反馈 #2） ---------------- */
        const tailAbove = bubbleTailOffset(
            {x: 100, y: 200, width: 96, height: 104},
            {x: 90, y: 100, width: 120, height: 60},
        );
        const tailPushed = bubbleTailOffset(
            {x: 100, y: 200, width: 96, height: 104},
            {x: 0, y: 100, width: 60, height: 40},
        );
        check(
            'pet: 气泡尾巴指向本体中心，并被夹在气泡圆角内',
            tailAbove.x === 58 &&
                tailAbove.y === 42 &&
                tailPushed.x === 42 &&
                tailPushed.y === 40 - PET_BUBBLE_TAIL_INSET,
            JSON.stringify({tailAbove, tailPushed}),
        );
        // 气泡挂在 HUD 槽位「朝本体那一侧」的边上：槽位到本体恰好 PET_HUD_GAP，
        // 气泡是独立的一层（绝对定位），状态卡/菜单显隐都推不动它。
        const bubbleAnchorLayout = layoutPetWindow({x: 960, y: 700}, petBody, petHud, petWindow, monitor);
        const anchorBodyTop = bubbleAnchorLayout.anchor.y - petBody.height;
        check(
            'pet: 气泡锚定在槽位朝本体的一侧（到本体固定 PET_HUD_GAP，不受状态卡/菜单影响）',
            bubbleAnchorLayout.hud === 'above' &&
                bubbleAnchorLayout.hudRect.y + bubbleAnchorLayout.hudRect.height ===
                    anchorBodyTop - PET_HUD_GAP,
            JSON.stringify({slot: bubbleAnchorLayout.hudRect, anchorBodyTop}),
        );

        // 贴边爬行预备：允许本体伸出屏幕边缘时，HUD 仍然整块留在屏幕里
        const hangingPet = layoutPetWindow(
            {x: 0, y: 400},
            petBody,
            petHud,
            petWindow,
            monitor,
            {edgeOverhang: 60},
        );
        const flushPet = layoutPetWindow({x: 0, y: 400}, petBody, petHud, petWindow, monitor);
        check(
            'pet: edgeOverhang 让本体挂出屏幕边缘（默认 0 = 整只可见），HUD 不受影响',
            screenAnchor(hangingPet).x === 40 &&
                screenAnchor(flushPet).x === petBody.width / 2 &&
                hangingPet.window.x < 0 &&
                hudInside(hangingPet),
            JSON.stringify({hangingPet, flushPet}),
        );

        // 副屏被拔掉：上次的脚底锚点落在屏幕外 → 夹回本体完整可见（贴边而不是回默认位）
        const rescuedPet = layoutPetWindow({x: 2600, y: 900}, petBody, petHud, petWindow, monitor);
        const rescuedAnchor = screenAnchor(rescuedPet);
        check(
            'pet: 屏幕外的记住位置会夹回（本体贴边可见，槽位在屏内）',
            rescuedAnchor.x === 1920 - petBody.width / 2 &&
                rescuedAnchor.y === 900 &&
                bodyInside(rescuedPet) &&
                hudInside(rescuedPet),
            JSON.stringify(rescuedPet),
        );
        // 多屏：按本体所在的那块屏夹（不能因为本体越界就跳到另一块屏）
        const dualMonitors = [
            {x: 0, y: 0, width: 1920, height: 1080},
            {x: 1920, y: 0, width: 1920, height: 1080},
        ];
        const secondScreenPet = layoutPetWindow(
            {x: 3700, y: 900},
            petBody,
            petHud,
            petWindow,
            dualMonitors,
        );
        const secondAnchor = screenAnchor(secondScreenPet);
        check(
            'pet: 多屏时按本体所在屏幕夹（面板也在同一块屏）',
            secondAnchor.x === 3700 &&
                secondAnchor.y === 900 &&
                bodyInside(secondScreenPet, dualMonitors[1]) &&
                hudInside(secondScreenPet, dualMonitors[1]),
            JSON.stringify(secondScreenPet),
        );
        // 屏幕比 HUD 还小：所有坐标有限，槽位至少夹在屏幕原点
        const oversizedPet = layoutPetWindow(
            {x: 75, y: 70},
            petBody,
            petHud,
            petWindow,
            [{x: 0, y: 0, width: 150, height: 140}],
        );
        const oversizedHud = screenHud(oversizedPet);
        check(
            'pet: 屏幕比 HUD 还小时不产生非法坐标（槽位夹在屏幕原点）',
            oversizedHud.x === 0 &&
                oversizedHud.y === 0 &&
                Number.isFinite(oversizedPet.window.x) &&
                Number.isFinite(oversizedPet.window.y) &&
                Number.isFinite(oversizedPet.anchor.x) &&
                Number.isFinite(oversizedPet.anchor.y),
            JSON.stringify(oversizedPet),
        );
        // 载荷 → 只读快照：宠物窗口没有 store，全靠这份映射
        const petSnapshot = payloadToSnapshot({
            active: true,
            playing: true,
            elapsed: 12.5,
            lyricActive: true,
            trackId: 'track-1',
            revision: 3,
            theme: 'dark',
        });
        check(
            'pet: 窗口载荷能还原成宠物读的快照（播放态 / 换歌 / 歌词）',
            petSnapshot.playing === true &&
                petSnapshot.track?.id === 'track-1' &&
                petSnapshot.lyric !== null &&
                petSnapshot.theme === 'dark',
            JSON.stringify(petSnapshot),
        );
        const idleSnapshot = payloadToSnapshot({
            playing: false,
            elapsed: 0,
            lyricActive: false,
            trackId: '',
            revision: 0,
            theme: 'light',
        });
        check(
            'pet: 没在放歌时快照里没有曲目、也没有歌词',
            idleSnapshot.track === null && idleSnapshot.lyric === null,
        );
    }

    /* 歌词解析：核心只交付原文，行数组由前端解析（只有这一份解析器） */
    const lrcLines = toLyricLines({
        format: 'lrc',
        content: '[ti:示例]\n[00:01.50]第一句\n[00:03]第二句\n[00:03]同一时刻的第二行',
        translated: '[00:01.50]first\n[00:03]second',
    });
    check('lyrics: LRC 解析出时间轴并按时间排序', lrcLines.length === 2 && lrcLines[0].time === 1.5);
    check(
        'lyrics: 同一时间戳的多行合并、译文按时间戳对齐',
        lrcLines[1].text.includes('第二句') &&
            lrcLines[1].text.includes('同一时刻的第二行') &&
            lrcLines[0].translation === 'first',
    );
    check(
        'lyrics: 纯文本按行给占位时序（源没给时间轴时也能高亮）',
        toLyricLines({format: 'plain', content: '甲\n乙\n丙'}).map((line) => line.text).join(',') === '甲,乙,丙',
    );
    check(
        'lyrics: 核心已解析好的行直接透传',
        toLyricLines({format: 'lrc', content: '[00:09]忽略', lines: [{time: 5, text: '来自核心'}]})[0].text ===
            '来自核心',
    );
    check(
        'lyrics: 一个时间标签都没有时退回纯文本（不显示空歌词）',
        toLyricLines({format: 'lrc', content: '假格式\n没有时间轴'}).length === 2,
    );

    /* 音源链路：数据源解析地址 → store 标记可播放 → 音频引擎回写进度 */
    const resolvedUrl = await catalogService.resolveUrl(baseTrack, 'high', 'mock');
    check('plugins: 示例源提供可播放地址（内置测试音频）', !!resolvedUrl?.url);

    actions.player.play(baseTrack, [baseTrack]);
    await new Promise((resolve) => setTimeout(resolve, 400));
    check('store: 播放后标记可播放并写入音频地址', s().player.playable && !!s().player.audioUrl);

    actions.player.setProgress(42, 200);
    check(
        'store: 音频引擎回写进度与时长',
        s().player.elapsed === 42 && s().player.duration === 200,
    );

    actions.player.markUnplayable();
    check(
        'store: 音源不可用时退回模拟时钟',
        !s().player.playable && s().player.audioUrl === null,
    );

    actions.player.seek(10);
    check('store: seek 同步更新进度', s().player.elapsed === 10);

    /* ---------------- 音源回退（播放器行为） ---------------- */
    /* 首个候选不可用（未注册源）时应自动切到下一个可用源 */
    const ghostTrack = {...baseTrack, id: 'ghost:1', source: 'ghost'};
    const groupedWithGhost = {
        ...baseTrack,
        id: 'song:fallback-probe',
        candidates: [
            {source: 'ghost', track: ghostTrack, qualities: ['standard' as const]},
            {source: 'mock', track: baseTrack, qualities: ['high' as const, 'standard' as const]},
        ],
        sourceCount: 2,
    };
    actions.player.play(groupedWithGhost, [groupedWithGhost]);
    await new Promise((resolve) => setTimeout(resolve, 600));
    check(
        'source: 首个候选不可用时自动回退到可用音源',
        s().player.activeSource === 'mock' && s().player.playable,
    );
    check('source: 失败的音源被记录', s().player.failedSources.includes('ghost'));

    actions.player.switchSource('mock');
    await new Promise((resolve) => setTimeout(resolve, 400));
    check('source: 可手动切换音源', s().player.activeSource === 'mock' && s().player.playable);

    /* ---------------- 播放列表（队列）控制 ---------------- */
    const q3 = s().library.local.slice(0, 4);
    actions.player.play(q3[0], [...q3]);
    check('queue: 队列与当前索引就绪', s().player.queue.length === 4 && s().player.index === 0);

    actions.player.moveInQueue(q3[2].id, -1);
    check(
        'queue: 上移与相邻条目交换',
        s().player.queue[1].id === q3[2].id && s().player.queue[2].id === q3[1].id,
    );

    actions.player.moveInQueue(q3[3].id, 1);
    check('queue: 末位下移越界不动', s().player.queue[3].id === q3[3].id);

    actions.player.removeFromQueue(q3[1].id);
    check('queue: 可移除队列条目', !s().player.queue.some((track) => track.id === q3[1].id));

    const queueLen = s().player.queue.length;
    actions.player.removeFromQueue(q3[0].id);
    check('queue: 当前曲目不可移除', s().player.queue.length === queueLen);

    actions.player.clearQueue();
    check(
        'queue: 清空后仅保留当前曲目',
        s().player.queue.length === 1 && s().player.queue[0].id === q3[0].id,
    );

    /* UI 切片 */
    actions.ui.setThemeMode('dark');
    check('store: 主题模式写入', s().ui.themeMode === 'dark');
    actions.ui.setSearchQuery('测试');
    check('store: 搜索词写入', s().ui.searchQuery === '测试');
    check('store: 歌词自动搜索默认关闭', s().ui.lyricsAutoSearch === false);
    actions.ui.setLyricsAutoSearch(true);
    check('store: 歌词自动搜索可开启', s().ui.lyricsAutoSearch === true);
    actions.ui.setLyricsAutoSearch(false);
    actions.ui.toggleGroup('playlists');
    check('store: 分组折叠', s().ui.collapsedGroups.includes('playlists'));
    actions.ui.toggleGroup('playlists');
    check('store: 分组展开', !s().ui.collapsedGroups.includes('playlists'));

    /* 榜单切片：按源加载分类树 → 选中首个分类 → 翻页累加 */
    await actions.ranking.load();
    check(
        'store: 榜单分类树与首页已加载',
        s().ranking.loaded && s().ranking.groups.length > 0 && s().ranking.rows.length > 0,
    );
    check('store: 默认选中第一个分类', s().ranking.selectedId === s().ranking.groups[0].items[0].id);
    check('store: 源说还有下一页', s().ranking.hasMore && s().ranking.nextPage === 2);

    const firstPageCount = s().ranking.rows.length;
    await actions.ranking.loadMore();
    check('store: 加载更多是追加而不是替换', s().ranking.rows.length > firstPageCount);
    check(
        'store: 追加的曲目不重复',
        new Set(s().ranking.rows.map((t) => t.id)).size === s().ranking.rows.length,
    );

    const secondItem = s().ranking.groups[0].items[1];
    if (secondItem) {
        await actions.ranking.selectItem(secondItem.id);
        check(
            'store: 切换分类后重新从第一页开始',
            s().ranking.selectedId === secondItem.id && s().ranking.rows.length === firstPageCount,
        );
    }

    /* 下载切片 */
    await actions.download.load();
    const downloading = s().download.tasks.find((task) => task.status === 'downloading');
    check('store: 下载任务已加载', !!downloading);
    if (downloading) {
        actions.download.pause(downloading.id);
        check('store: 暂停下载', s().download.tasks.find((t) => t.id === downloading.id)?.status === 'paused');
        actions.download.resume(downloading.id);
        check('store: 继续下载', s().download.tasks.find((t) => t.id === downloading.id)?.status === 'downloading');
    }
    const doneCount = s().download.tasks.filter((t) => t.status === 'done').length;
    actions.download.clearFinished();
    check('store: 清理已完成', s().download.tasks.every((t) => t.status !== 'done') && doneCount > 0);

    /* 从列表加入下载队列 */
    const dlTrack = s().library.local[3];
    const tasksBefore = s().download.tasks.length;
    actions.download.add(dlTrack);
    check('store: 加入下载队列', s().download.tasks.some((t) => t.track.id === dlTrack.id));
    actions.download.add(dlTrack);
    check('store: 重复加入下载队列不产生重复项', s().download.tasks.length === tasksBefore + 1);

    /* 下载标记（列表里的「已下载 / 下载中」）——用户报「只能在下载页看，业务列表看不出」 */
    {
        const plain = {...s().library.local[5], id: 'no-task-track'};
        check(
            'download-mark: 没有任务时不渲染任何东西（不写「未下载」那种噪声）',
            renderToString(<DownloadMark track={plain}/>) === '',
        );
        const running = renderToString(<DownloadMark track={dlTrack}/>);
        check(
            'download-mark: 有任务时显示下载中与进度',
            running.includes('下载中') && running.includes('data-status="downloading"'),
            running,
        );
    }

    const addedTask = s().download.tasks.find((t) => t.track.id === dlTrack.id)!;
    /* 有空闲并发槽时直接开始（与桌面端一致；满槽才会显示「等待中」） */
    check('store: 新下载任务有空闲槽时直接开始', addedTask.status === 'downloading');
    actions.download.resume(addedTask.id);
    check(
        'store: 等待中任务可直接开始',
        s().download.tasks.find((t) => t.id === addedTask.id)?.status === 'downloading',
    );
    actions.download.remove(addedTask.id);
    check('store: 可移除下载任务', !s().download.tasks.some((t) => t.id === addedTask.id));

    /* 下载引擎：进度推进 → 完成 */
    const runningTasks = s().download.tasks.filter((t) => t.status === 'downloading');
    check('store: 存在下载中的任务（引擎前置条件）', runningTasks.length > 0);

    const progressBefore = runningTasks[0].progress;
    const sizeBefore = runningTasks[0].sizeText;
    actions.download.tick();
    const ticked = s().download.tasks.find((t) => t.id === runningTasks[0].id)!;
    check(
        'store: 下载引擎推进进度并刷新大小文案',
        ticked.progress > progressBefore && ticked.sizeText !== sizeBefore,
    );

    for (let i = 0; i < 40; i += 1) actions.download.tick();
    check('store: 下载可推进到完成', s().download.tasks.every((t) => t.status !== 'downloading'));
    check(
        'store: 完成后进度为 1 且清空速度',
        s()
            .download.tasks.filter((t) => t.status === 'done')
            .every((t) => t.progress === 1 && !t.speedText),
    );

    /* 插件切片 */
    await actions.plugin.load();
    check('store: 插件列表已加载', s().plugin.list.length > 0);
    const target = s().plugin.list.find((p) => !p.builtin)!;
    actions.plugin.setEnabled(target.id, false);
    check('store: 禁用插件', s().plugin.list.find((p) => p.id === target.id)?.enabled === false);
    const version = target.version;
    /* 桌面端这里会去问核心（`plugin.checkUpdate`）；浏览器预览退回 mock 的版本号占位 */
    await actions.plugin.update(target.id);
    check('store: 更新插件版本', s().plugin.list.find((p) => p.id === target.id)?.version !== version);
    actions.plugin.remove(target.id);
    check('store: 内置插件不可卸载', s().plugin.list.some((p) => p.builtin));
    check('store: 第三方插件可卸载', !s().plugin.list.some((p) => p.id === target.id));

    /* 收藏 / 歌单 */
    await actions.collection.load();
    check(
        'collection: 初始收藏与歌单已加载',
        s().collection.loaded && s().collection.favorites.length > 0 && s().collection.playlists.length > 0,
    );

    const favTrack = s().library.local[1];
    const favBefore = actions.collection.isFavorite(favTrack.id);
    actions.collection.toggleFavorite(favTrack);
    check('collection: 收藏状态可切换', actions.collection.isFavorite(favTrack.id) !== favBefore);
    actions.collection.toggleFavorite(favTrack);
    check('collection: 可恢复原收藏状态', actions.collection.isFavorite(favTrack.id) === favBefore);

    const created = actions.collection.createPlaylist('  单测歌单  ');
    check(
        'collection: 新建歌单并去除首尾空格',
        s().collection.playlists[0]?.id === created.id && created.name === '单测歌单' && created.tracks.length === 0,
    );
    check('collection: 新建歌单名称为空时回落默认名', actions.collection.createPlaylist('   ').name.length > 0);

    actions.collection.addToPlaylist(created.id, favTrack);
    check('collection: 加入歌单', s().collection.playlists.find((p) => p.id === created.id)?.tracks.length === 1);
    actions.collection.addToPlaylist(created.id, favTrack);
    check('collection: 重复加入不产生重复项', s().collection.playlists.find((p) => p.id === created.id)?.tracks.length === 1);
    actions.collection.removeFromPlaylist(created.id, favTrack.id);
    check('collection: 移出歌单', s().collection.playlists.find((p) => p.id === created.id)?.tracks.length === 0);

    actions.collection.renamePlaylist(created.id, '改名后');
    check('collection: 重命名歌单', s().collection.playlists.find((p) => p.id === created.id)?.name === '改名后');
    actions.collection.renamePlaylist(created.id, '   ');
    check('collection: 空名称不覆盖原名称', s().collection.playlists.find((p) => p.id === created.id)?.name === '改名后');

    actions.collection.removePlaylist(created.id);
    check('collection: 删除歌单', !s().collection.playlists.some((p) => p.id === created.id));

    /* 导航：设置只保留右上角入口 */
    const menuPaths = buildMenuRoutes(appRoutes).map((item) => item.path);
    check('nav: 侧边栏不再包含 /setting（避免与右上角重复）', !menuPaths.includes('/setting'));
    check('nav: 主题市场不在侧边栏主菜单', !menuPaths.includes('/theme'));
    /* 开发期页面不进生产：发现页只在 devPagesEnabled 时出现在主菜单 */
    check(
        'nav: 主菜单项数随开发期页面开关变化（生产 5 项 / 开发 6 项）',
        menuPaths.length === (devPagesEnabled ? 6 : 5) &&
            (devPagesEnabled ? menuPaths.includes('/hot') : !menuPaths.includes('/hot')),
    );

    /* ---------------- 二次确认（防误操作） ---------------- */
    let confirmedCount = 0;
    const confirmProbe = {
        titleKey: 'confirm.clearQueueTitle',
        descKey: 'confirm.clearQueueDesc',
        tone: 'danger' as const,
        onConfirm: () => {
            confirmedCount += 1;
        },
    };

    actions.dialog.requestConfirm(confirmProbe);
    check('confirm: 默认进入待确认状态', s().dialog.confirm?.titleKey === confirmProbe.titleKey);
    check('confirm: 未确认前不执行', confirmedCount === 0);
    actions.dialog.resolveConfirm();
    check('confirm: 确认后执行并清空请求', confirmedCount === 1 && s().dialog.confirm === null);

    actions.dialog.requestConfirm(confirmProbe);
    actions.dialog.cancelConfirm();
    check('confirm: 取消不执行', confirmedCount === 1 && s().dialog.confirm === null);

    actions.ui.setConfirmDestructive(false);
    actions.dialog.requestConfirm(confirmProbe);
    check(
        'confirm: 关闭开关后直接执行',
        confirmedCount === 2 && s().dialog.confirm === null,
    );
    actions.ui.setConfirmDestructive(true);

    /* ---------------- 个性化推荐 ---------------- */
    /* 打分算法已经**只在核心实现一份**（浏览器里没有核心），前端这里只验证预置数据的形状
       与「门面安全降级」，真实算法由 `cargo test -p gently-core` 的 recommend 单测覆盖。 */
    check('recommend: 浏览器下推荐门面返回预设数据', (await coreRecommendHome(5)) === null);

    const bundle = await recommendService.suggest({
        recent: s().library.recent,
        favorites: s().collection.favorites,
    });
    check(
        'recommend: 同时给出单曲 / 专辑 / 歌单',
        bundle.tracks.length > 0 && bundle.albums.length > 0 && bundle.playlists.length > 0,
    );
    check('recommend: 专辑带曲目', bundle.albums.every((album) => album.tracks.length > 0));
    check('recommend: 歌单带风格标签', bundle.playlists.every((item) => item.tags.length > 0));
    check('recommend: 推荐理由与画像一致', bundle.tracks.every((item) => item.reason.score >= 0));

    await actions.recommend.load(true);
    check(
        'store: 推荐写入切片',
        s().recommend.loaded && s().recommend.bundle !== null && !s().recommend.loading,
    );

    /* 源侧推荐（`catalog.recommend`）：浏览器里没有核心，演示源必须给出本地实现的结果 */
    await actions.recommend.loadSource();
    check(
        'store: 源侧推荐来自本地演示源（浏览器）',
        s().recommend.sourceLoaded && s().recommend.sourceTracks.length > 0 && !!s().recommend.sourceId,
        `sourceId=${s().recommend.sourceId} count=${s().recommend.sourceTracks.length}`,
    );

    /* 「不感兴趣」：立刻从列表消失（负反馈上报由假宿主那一段断言真实命令） */
    const disliked = s().recommend.bundle?.tracks[0];
    check('recommend: 有可点「不感兴趣」的条目', !!disliked);
    if (disliked) {
        const before = s().recommend.bundle?.tracks.length ?? 0;
        actions.recommend.dislike(disliked);
        check(
            'store: 「不感兴趣」把它从推荐里去掉',
            (s().recommend.bundle?.tracks.length ?? 0) === before - 1 &&
                !s().recommend.bundle?.tracks.some((item) => item.id === disliked.id),
        );
    }

    /* ---------------- 皮肤（复杂主题） ---------------- */
    const roundSkin = resolveSkin(themeConfig, 'round');
    check(
        'skin: 可覆盖圆角与阴影',
        roundSkin.radius.lg !== themeConfig.radius.lg && roundSkin.shadow.md !== themeConfig.shadow.md,
    );
    check('skin: 可覆盖动效与字体度量', roundSkin.motion.base !== themeConfig.motion.base);

    const sharpSkin = resolveSkin(themeConfig, 'sharp');
    check(
        'skin: 未声明的令牌组继承主题配置',
        sharpSkin.spacing['4'] === themeConfig.spacing['4'] &&
            sharpSkin.palette.success === themeConfig.palette.success,
    );
    check(
        'skin: 可覆盖组件度量',
        sharpSkin.components.dataTable.rowMinHeight !== themeConfig.components.dataTable.rowMinHeight,
    );

    const parsedSkin = parseSkin(
        JSON.stringify({id: 'my-skin', name: '我的皮肤', palette: {brand: '#123456'}}),
    );
    check('skin: 合法皮肤可解析', parsedSkin.ok && parsedSkin.skin?.palette?.brand === '#123456');
    const parsedCssSkin = parseSkin(
        JSON.stringify({id: 'css-skin', name: 'CSS 皮肤', css: 'button { color: red; }'}),
    );
    check(
        'skin: CSS 字段随主题文档保留（运行时再过滤）',
        parsedCssSkin.ok && parsedCssSkin.skin?.css === 'button { color: red; }',
    );
    check('skin: 非 JSON 被拒绝', parseSkin('{').ok === false);
    check('skin: 缺少必填字段被拒绝', parseSkin(JSON.stringify({name: 'x'})).ok === false);
    check('skin: 内置预设 id 不能导出后再作为用户皮肤导入', parseSkin(serializeSkin(getThemeSkin('round'))).ok === false);
    const roundCopy = serializeSkin({...getThemeSkin('round'), id: 'round-copy', builtin: false});
    check('skin: 自定义 id 的导出结果仍可再次导入', parseSkin(roundCopy).ok === true);
    const customCollision = {...getThemeSkin('round'), name: '手工同名', builtin: false};
    const mergedWithCollision = allSkins([customCollision, {...customCollision, name: '重复同名'}]);
    check(
        'skin: 内置 id 的旧用户皮肤与重复项不进入合并目录',
        mergedWithCollision.filter((skin) => skin.id === customCollision.id).length === 1 &&
            mergedWithCollision.some((skin) => skin.id === customCollision.id && skin.builtin === true),
    );

    actions.ui.installSkin({
        id: 'smoke-skin',
        name: '冒烟皮肤',
        description: '',
        author: 'test',
        swatches: ['#000000'],
        palette: {brand: '#000000'},
    });
    check(
        'store: 导入皮肤后立即应用',
        s().ui.customSkins.some((item) => item.id === 'smoke-skin') &&
            s().ui.themePresetId === 'smoke-skin',
    );
    check(
        'store: 自定义皮肤参与主题解析',
        resolveSkin(themeConfig, 'smoke-skin', s().ui.customSkins).palette.brand === '#000000',
    );
    actions.ui.removeSkin('smoke-skin');
    check(
        'store: 删除皮肤后回到默认皮肤',
        !s().ui.customSkins.some((item) => item.id === 'smoke-skin') &&
            s().ui.themePresetId !== 'smoke-skin',
    );

    /* 皮肤门面：桌面端由**核心**校验（结构 + 令牌键名白名单）；浏览器预览退回本地解析。
       两条路径返回同一形状，视图因此不需要分支。 */
    check('skin: 浏览器下核心皮肤列表为 null', (await skinService.load()) === null);
    check(
        'skin: 无核心时「导出到文件」返回 null（调用方退回复制 JSON）',
        (await skinService.exportToFile('probe-skin')) === null,
    );
    const imported = await skinService.importFromText(
        JSON.stringify({id: 'facade-skin', name: '门面皮肤', palette: {brand: '#0a0a0a'}}),
    );
    check('skin: 门面导入成功并给出皮肤对象', imported.ok && imported.skin?.id === 'facade-skin');
    const rejected = await skinService.importFromText('{');
    check('skin: 门面把非法文本当作失败而非抛异常', !rejected.ok && !!rejected.reason);

    check(
        'core: 浏览器下播放上报返回信封而非抛异常',
        (await corePlaybackReport(first, {playedSec: 3})).ok === false,
    );

    /* ---------------- 组件渲染 ---------------- */
    render(
        'TitleBar',
        <TitleBar extraActions={<Slot name="shell.titlebar.actions"/>}/>,
    );
    render(
        'TitleBar（紧凑）',
        <TitleBar compact extraActions={<Slot name="shell.titlebar.actions"/>}/>,
    );
    render('Sidebar', <Sidebar mainMenu={buildMenuRoutes(appRoutes)}/>);
    render('Sidebar（紧凑图标栏）', <Sidebar mainMenu={buildMenuRoutes(appRoutes)} compact/>);
    render('PlayerBar', <PlayerBar/>);
    render('MiniPlayer（无播放时的空态）', <MiniPlayer onExpand={() => undefined}/>);
    render('DesktopLyricsApp（无窗口时的空态）', <DesktopLyricsApp/>);

    /* ---------------- 窗口控制（无边框窗口的两个真实 bug） ---------------- */
    {
        /*
         * 标题栏通用性：左侧功能项与右侧 window 控制组都能被调用方整体接管；
         * 主窗口默认动作由 shell.titlebar.actions 槽位提供（App 通过 extraActions 注入）。
         */
        const renderTitleBar = (node: ReactNode) =>
            renderToString(
                <MemoryRouter initialEntries={['/ranking']}>
                    <ThemeProvider>
                        <SlotScope allowed={ALL_SLOT_NAMES}>{node}</SlotScope>
                    </ThemeProvider>
                </MemoryRouter>,
            );
        const slotActions = <Slot name="shell.titlebar.actions"/>;
        const titleBarHtml = renderTitleBar(<TitleBar extraActions={slotActions}/>);
        /* decorations: false 时窗口靠这个属性拖动；丢了它整个窗口就拖不动 */
        check(
            '窗口：标题栏挂载拖动区（无边框窗口可拖动）',
            titleBarHtml.includes('data-tauri-drag-region'),
        );

        const bareTitleHtml = renderTitleBar(<TitleBar/>);
        check(
            '标题栏：默认动作不在组件内，只能经 shell.titlebar.actions 槽位注入',
            !bareTitleHtml.includes(i18n.t('toolbar.settings')) &&
                !bareTitleHtml.includes(i18n.t('toolbar.themeMarket')),
        );

        const customItemsHtml = renderTitleBar(
            <TitleBar
                items={[
                    {key: 'probe-item', label: 'PROBE-ITEM', icon: null, onClick: () => undefined},
                ]}
            />,
        );
        check(
            '标题栏：显式 items 渲染起始区（不自动带上槽位动作、内置三键保留）',
            customItemsHtml.includes('PROBE-ITEM') &&
                !customItemsHtml.includes(i18n.t('toolbar.settings')) &&
                !customItemsHtml.includes(i18n.t('toolbar.desktopLyrics')) &&
                customItemsHtml.includes(i18n.t('toolbar.minimize')),
        );

        const customStartHtml = renderTitleBar(
            <TitleBar
                items={[{key: 'probe-item', label: 'PROBE-ITEM', icon: null}]}
                startSlot={<span>PROBE-SLOT</span>}
            />,
        );
        check(
            '标题栏：startSlot 优先于 items',
            customStartHtml.includes('PROBE-SLOT') && !customStartHtml.includes('PROBE-ITEM'),
        );

        const customWindowHtml = renderTitleBar(
            <TitleBar
                extraActions={slotActions}
                windowControls={[
                    {key: 'probe-window', label: 'PROBE-WINDOW', icon: null, onClick: () => undefined},
                ]}
            />,
        );
        check(
            '标题栏：windowControls 数组接管右侧（默认三键消失、功能项保留）',
            customWindowHtml.includes('PROBE-WINDOW') &&
                !customWindowHtml.includes(i18n.t('toolbar.minimize')) &&
                !customWindowHtml.includes(i18n.t('toolbar.maximize')) &&
                !customWindowHtml.includes(i18n.t('toolbar.close')) &&
                customWindowHtml.includes(i18n.t('toolbar.settings')),
        );

        const noWindowHtml = renderTitleBar(<TitleBar windowControls={false}/>);
        check(
            '标题栏：windowControls=false 隐藏整组',
            !noWindowHtml.includes(i18n.t('toolbar.minimize')) &&
                !noWindowHtml.includes(i18n.t('toolbar.close')),
        );

        check(
            '标题栏：默认形态保留功能组与内置三键',
            titleBarHtml.includes(i18n.t('toolbar.themeMarket')) &&
                titleBarHtml.includes(i18n.t('toolbar.pip')) &&
                titleBarHtml.includes(i18n.t('toolbar.maximize')) &&
                titleBarHtml.includes(i18n.t('toolbar.close')),
        );

        /* 已在歌词页时不再 push：否则返回要点 N 次才回得去 */
        check(
            '窗口：播放条在歌词页不再重复压入历史',
            shouldOpenNowPlaying('/now-playing') === false &&
                shouldOpenNowPlaying('/collection/album/mock/album%3Ax') === true,
        );
        /*
         * 最大化 / 向下还原必须是两个可区分的图标与文案。
         * 新用法：左侧内容用 `items` 显式声明（这里为空），window 三键走内置组。
         */
        const normalTitle = renderToString(<Toolbar items={[]}/>);
        const maximizedTitle = renderToString(<Toolbar items={[]} maximized/>);
        check(
            '窗口：最大化与向下还原使用不同图标 / 文案',
            normalTitle.includes(`title="${i18n.t('toolbar.maximize')}"`) &&
                maximizedTitle.includes(`title="${i18n.t('toolbar.restore')}"`) &&
                !maximizedTitle.includes(`title="${i18n.t('toolbar.maximize')}"`),
        );
        /*
         * 桌面歌词入口现在是 `shell.titlebar.actions` 槽位的内置贡献；
         * 按下态来自 store 的 `desktopLyricsOpen`。
         */
        useActions().ui.setDesktopLyricsOpen(true);
        const lyricsTitle = renderTitleBar(<TitleBar extraActions={slotActions}/>);
        check(
            '窗口：桌面歌词按钮来自槽位贡献且有独立按下态',
            lyricsTitle.includes(i18n.t('toolbar.desktopLyrics')) &&
                lyricsTitle.includes('aria-pressed="true"'),
        );
        useActions().ui.setDesktopLyricsOpen(false);

        /* 尺寸阈值：参考 Netodia 的响应式外壳，完整 / 紧凑 / 迷你三档 */
        const bp = appConfig.window.breakpoints;
        check(
            '窗口：1180×760 是完整界面',
            resolveShellMode(1180, 760, bp) === 'regular',
        );
        check(
            /* R146：紧凑形态（compact）已移除——中等宽度仍是完整界面，
               空间不足改由各组件自己的「收纳」兜底（表格 / 工具条 / 播放条） */
            '窗口：中等宽度仍是完整界面（紧凑形态已移除）',
            resolveShellMode(800, 700, bp) === 'regular' &&
                resolveShellMode(1100, 600, bp) === 'regular',
        );
        check(
            '窗口：小于迷你阈值切换到迷你播放器',
            resolveShellMode(400, 700, bp) === 'mini' &&
                resolveShellMode(1000, 470, bp) === 'mini',
        );
        check(
            '窗口：断点边界与无尺寸兜底',
            resolveShellMode(960, 640, bp) === 'regular' &&
                resolveShellMode(959, 640, bp) === 'regular' &&
                resolveShellMode(480, 480, bp) === 'regular' &&
                resolveShellMode(479, 480, bp) === 'mini' &&
                resolveShellMode(0, 0, bp) === 'regular',
        );
        check(
            /* R149：0×0 不是「窗口很小」，而是「还没量到」——必须沿用上一稳定形态，
               否则恢复窗口时会先整树渲染 regular 再切回 mini，重建与合成层恢复撞车即黑屏 */
            '窗口：无尺寸时沿用上一稳定形态（不再回退 regular）',
            resolveStableShellMode('mini', 0, 0, bp) === 'mini' &&
                resolveStableShellMode('regular', 0, 0, bp) === 'regular' &&
                resolveStableShellMode('mini', 400, 700, bp) === 'mini' &&
                resolveStableShellMode('mini', 1180, 760, bp) === 'regular',
        );

        /* 手机：平台优先于尺寸。412×915 本来会落进 mini（那是「窗口缩小」的桌面语义），
           安卓端要的是第 4 种形态 mobile。 */
        check(
            '窗口：手机竖屏是移动外壳而不是迷你播放器',
            resolveShellMode(412, 915, bp, 'mobile') === 'mobile' &&
                resolveShellMode(412, 915, bp, 'desktop') === 'mini',
        );
        check(
            '窗口：移动端不看尺寸（横屏/大屏同样是 mobile）',
            resolveShellMode(1180, 760, bp, 'mobile') === 'mobile' &&
                resolveShellMode(0, 0, bp, 'mobile') === 'mobile',
        );
        check(
            '窗口：桌面端三档不因新增形态而改变',
            resolveShellMode(1180, 760, bp) === 'regular' &&
                resolveShellMode(800, 700, bp) === 'regular' &&
                resolveShellMode(400, 700, bp) === 'mini',
        );
        check(
            '移动外壳：左侧抽屉 8 个入口，搜索是 home（导航统一在侧边）',
            mobileNavItems.length === 8 &&
                MOBILE_HOME_PATH === '/search' &&
                mobileNavItems[0].path === MOBILE_HOME_PATH &&
                mobileNavItems.map((item) => item.path).join(',') ===
                    '/search,/local,/download,/recent,/favorites,/plugin,/theme,/setting' &&
                !mobileNavItems.some((item) => item.path === '/ranking' || item.path === '/hot'),
        );
        check(
            '移动外壳：抽屉高亮按前缀匹配（子路由不丢高亮）',
            activeNavKey('/download') === 'download' &&
                activeNavKey('/download/downloading') === 'download' &&
                activeNavKey('/setting') === 'setting' &&
                activeNavKey('/ranking') === null,
        );
        /* 抽屉顶部要让出状态栏（R120 走查发现）：它是 `position:absolute; inset:0` 的覆盖层，
           `top: 0` 落在 shell 的 padding box 上，不会继承那 30px 让位——不让的话品牌行与 ✕
           会被状态栏的时钟盖住。让位值来自 `app.config`，不写死在 CSS 里。 */
        const drawerHtml = renderToString(
            <MemoryRouter initialEntries={['/local']}>
                <ThemeProvider>
                    <MobileNavDrawer open dragOffset={null} drawerWidth={280} onClose={() => undefined}/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '移动外壳：抽屉面板顶部使用安全区变量（不再各算一遍 app.config 的近似值）',
            drawerHtml.includes(
                'padding-top:calc(var(--space-3) + var(--mobile-safe-top, 0px))',
            ),
            drawerHtml,
        );

        /* 横滑打开抽屉（R137 用户反馈）：起手点要离开系统返回手势的边缘区，
           位移要够长、且明显是横向；否则会把「滚列表」当成「开抽屉」。 */
        {
            const {ignoreEdgePx, distancePx, slopeRatio} = appConfig.mobile.drawerSwipe;
            check(
                '移动外壳：横滑打开抽屉的阈值自洽（避开系统边缘 / 够长 / 只认横向）',
                ignoreEdgePx > 0 &&
                    distancePx > ignoreEdgePx &&
                    slopeRatio > 1,
                JSON.stringify(appConfig.mobile.drawerSwipe),
            );
            const shellSrc = readFileSync('src/components/shell/mobile/MobileShell.tsx', 'utf8');
            check(
                '移动外壳：外壳挂了横滑手势，播放条与表单控件被排除在外',
                shellSrc.includes('onPointerMove={onPointerMove}') &&
                    shellSrc.includes('input, textarea, select') &&
                    shellSrc.includes('[data-drawer-swipe="off"]') &&
                    shellSrc.includes('appConfig.mobile.drawerSwipe.ignoreEdgePx'),
            );
            const barSrc = readFileSync('src/components/shell/mobile/MobilePlayerBar.tsx', 'utf8');
            check(
                '移动播放条：标记了 data-drawer-swipe="off"（否则拖进度会拉出抽屉）',
                barSrc.includes('data-drawer-swipe="off"'),
            );

            /* R141：播放条在歌词页常驻，已在歌词页时再 navigate 会多压一条同路径历史 */
            check(
                '移动播放条：已在歌词页时不再重复压入历史',
                barSrc.includes('shouldOpenNowPlaying'),
            );
            check(
                '移动播放条：只保留上一首 / 播放暂停 / 下一首三个功能位（其余在歌词页工具面板）',
                (barSrc.match(/className=\{styles\.control\}/g) ?? []).length === 3 &&
                    barSrc.includes('IconPrev') &&
                    !barSrc.includes('MobilePlayerSheet'),
            );
            check(
                '移动外壳：歌词页隐藏外壳顶栏，并把内容区改成不滚动的 flex（沉浸式）',
                shellSrc.includes('NOW_PLAYING_PATH') &&
                    shellSrc.includes('data-immersive') &&
                    shellSrc.includes('scrollTop !== 0'),
            );
            const queueSrc = readFileSync('src/components/shell/player-bar/QueuePanel.tsx', 'utf8');
            check(
                '队列：打开时只滚自己的列表（scrollIntoView 会连带滚走歌词页顶栏）',
                !queueSrc.includes('.scrollIntoView(') &&
                    queueSrc.includes('list.scrollTop') &&
                    queueSrc.includes('ref={listRef}'),
            );
        }

        /* 抽屉里点导航项 = 收起 + 换页：必须把历史里那条同 URL 的标记 `replace` 掉，
           否则每点一次就多一条「按了没反应」的历史（R137，R121 的老问题换了张皮）。 */
        {
            const drawerSrc = readFileSync('src/components/shell/mobile/MobileNavDrawer.tsx', 'utf8');
            const hookSrc = readFileSync('src/hooks/useBackToClose.ts', 'utf8');
            check(
                '移动外壳：抽屉换页用 replace 顶掉历史标记（不多留一条）',
                drawerSrc.includes('replace: hasMarker') &&
                    drawerSrc.includes('gentlyOverlay') &&
                    /* 必须告诉 hook「历史我自己处理了」，否则它收起时再 back 一次会把异步导航弹回去 */
                    drawerSrc.includes('handledHistory()'),
            );
            check(
                '移动外壳：关闭浮层时延后一拍再收标记（不与 navigate 抢同一条历史）',
                /window\.setTimeout\(\(\) => \{[\s\S]*gentlyOverlay[\s\S]*history\.back\(\);[\s\S]*\}, 0\)/.test(
                    hookSrc,
                ),
            );
        }

        /* 换页过渡与横滑手势并存：内容区只接管纵向滚动（`touch-action: pan-y`），
           否则浏览器先把横向位移吃掉，手势在真机上收不到（R137）。 */
        {
            const shellCss = readFileSync('src/components/shell/mobile/MobileShell.module.css', 'utf8');
            check(
                '移动外壳：内容区 `touch-action: pan-y`（横向留给抽屉手势）',
                /\.content\s*\{[^}]*touch-action:\s*pan-y;/.test(shellCss),
            );
        }

        /* 「切换列表展示方式后白屏 / 页面左偏回不来」的真因（R137 真机定位）：
           长选项标签（如「聚合（同一首歌只显示一条）」）把卡片撑破 → 内容横向溢出 →
           聚焦选项时浏览器把容器横向滚过去，而 `overflow-x: hidden` 只裁剪、**不阻止程序滚动**，
           用户再也滚不回来（实测 `main.scrollLeft=48.5`、卡片左边被顶到 -37px）。
           三处一起守：长标签换行、控件不撑破卡片、外壳把 scrollLeft 掰回 0。 */
        {
            const radioCss = readFileSync(
                'src/components/ui/radio-group/UnderlineRadioGroup.module.css',
                'utf8',
            );
            const fieldCss = readFileSync('src/components/ui/field/Field.module.css', 'utf8');
            const shellSrc = readFileSync('src/components/shell/mobile/MobileShell.tsx', 'utf8');
            const appSrc2 = readFileSync('src/App.tsx', 'utf8');
            const clampHook = readFileSync('src/hooks/useClampedShell.ts', 'utf8');
            check(
                '白屏真因：外壳（.app）被浏览器滚走 → 四个外壳都挂上「滚了就归零」的钳制',
                (appSrc2.match(/ref=\{shellRef\}/g) ?? []).length === 4 &&
                    clampHook.includes('node.scrollTop !== 0') &&
                    clampHook.includes('node.scrollLeft !== 0') &&
                    clampHook.includes("addEventListener('focusin'"),
            );
            check(
                '移动外壳：长选项换行 + 控件不撑破卡片 + 横向滚动归零（白屏/左偏的真因）',
                /\.root\s*\{[^}]*flex-wrap:\s*wrap;/.test(radioCss) &&
                    /\.value\s*\{[^}]*flex-wrap:\s*wrap;/.test(fieldCss) &&
                    /\.value\s*\{[^}]*max-width:\s*100%;/.test(fieldCss) &&
                    shellSrc.includes('element.scrollLeft = 0') &&
                    shellSrc.includes('scrollTo({top: 0, left: 0})'),
            );
        }

        /* 下拉浮层被遮挡（搜索建议 / 播放顺序）：先不在祖先上裁剪，再让 z-index 真正处在
           路由内容之上。z-index 不能单独解 clipping；这里钉住两类根因，避免回归。 */
        {
            const titleCss = readFileSync(
                'src/components/shell/title-bar/title-bar.module.css',
                'utf8',
            );
            const playerCss = readFileSync(
                'src/components/shell/player-bar/PlayerBar.module.css',
                'utf8',
            );
            check(
                '下拉浮层：标题栏不裁剪搜索面板',
                !/\.titleBar\s*\{[^}]*overflow:\s*(?:hidden|clip|auto|scroll)\s*;/.test(titleCss),
            );
            check(
                '下拉浮层：播放条自身建立高于路由内容的层级',
                /\.player\s*\{[^}]*position:\s*relative;/.test(playerCss) &&
                    /\.player\s*\{[^}]*z-index:\s*var\(--z-dropdown\);/.test(playerCss),
            );
            check(
                '下拉浮层：播放条右栏与选择器不裁剪弹出菜单',
                !/\.right\s*\{[^}]*overflow:\s*(?:hidden|clip|auto|scroll)\s*;/.test(playerCss) &&
                    !/\.pickers\s*\{[^}]*overflow:\s*(?:hidden|clip|auto|scroll)\s*;/.test(
                        playerCss,
                    ),
            );
        }

        /* 白屏的替代品（R137）：路由内容外包一层错误边界——渲染抛错时只坏内容区，
           导航与播放条还在，并且能重试。桌面 / 手机两个外壳都要有。 */
        {
            const boundaryHtml = renderToString(
                <ThemeProvider>
                    <RouteError>
                        <span>内容正常</span>
                    </RouteError>
                </ThemeProvider>,
            );
            check(
                '错误边界：没有异常时原样渲染内容',
                boundaryHtml.includes('内容正常'),
                boundaryHtml.slice(0, 120),
            );
            const mobileShellSrc = readFileSync('src/components/shell/mobile/MobileShell.tsx', 'utf8');
            const appSrc = readFileSync('src/App.tsx', 'utf8');
            check(
                '错误边界：手机外壳与桌面外壳都把路由内容包在里面',
                mobileShellSrc.includes('<RouteError key={location.pathname}>') &&
                    appSrc.includes('<RouteError key={location.pathname}>'),
            );

            /* 白屏兜底（R137 第二轮）：整棵树外再加一层 + 未捕获错误/未处理拒绝的原生面板。
               走到这一步时主题变量可能没注入，所以面板必须自带配色（内联），不能读 token。 */
            const mainSrc = readFileSync('src/main.tsx', 'utf8');
            const overlaySrc = readFileSync('src/utils/errorOverlay.ts', 'utf8');
            check(
                '白屏兜底：入口挂了未捕获错误面板，且整棵树包在 RootError 里',
                mainSrc.includes('installErrorOverlay()') &&
                    mainSrc.includes('<RootError>') &&
                    overlaySrc.includes("addEventListener('error'") &&
                    overlaySrc.includes("addEventListener('unhandledrejection'"),
            );
            check(
                '白屏兜底：面板自带内联配色（不读主题 token，否则可能白字白底）',
                overlaySrc.includes('background:#ffffff') &&
                    overlaySrc.includes('color:#111111') &&
                    overlaySrc.includes('data-action="copy"') &&
                    overlaySrc.includes('data-action="reload"'),
            );

            /* 「白屏但没有报错」：异常钩子抓不到，只能**主动检测**。
               三类都要认：没内容 / 内容看不见（同色） / 布局塌了。 */
            const watchdogSrc = readFileSync('src/utils/blankScreenWatchdog.ts', 'utf8');
            check(
                '白屏看门狗：主窗口装上，且没有异常也会判定（没内容 / 同色 / 塌陷）',
                mainSrc.includes('installBlankScreenWatchdog()') &&
                    watchdogSrc.includes('可见文本只有') &&
                    watchdogSrc.includes('文字与背景几乎同色') &&
                    watchdogSrc.includes('main 高度只有') &&
                    watchdogSrc.includes('复制诊断信息'),
            );
        }
        /* 「在文件夹中显示」是桌面能力：安卓上没有文件管理器定位，私有目录外部也看不到。
           手机形态下不给这一项，而不是给一个点了没反应的入口（GOTCHAS §46）。 */
        check(
            '移动端能力： 「在文件夹中显示」只在桌面成立',
            revealInDirAvailable(false) === true && revealInDirAvailable(true) === false,
        );
        /* 手机上的「数据目录」只留一句说明：没有可迁移的路径，也没有「打开文件夹」
           （R121 用户反馈「大量 desktop 专有名词与设置项」） */
        const mobileDataDir = renderToString(
            <MemoryRouter>
                <ThemeProvider><DataDirCard mobile/></ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '移动端：数据目录卡片只说一句「系统管理、不能迁移」，没有路径输入与打开按钮',
            mobileDataDir.includes(i18n.t('page.setting.dataDirMobileHint')) &&
                !mobileDataDir.includes('<input') &&
                !mobileDataDir.includes(i18n.t('page.setting.dataDirOpen')),
            mobileDataDir.slice(0, 200),
        );

        /* ---------- P1-5：手机列表换一份列定义（两行式 + ⋯），不是把 7 列压窄 ---------- */
        {
            const t = i18n.getFixedT('zh');
            const actions = (track: Track) => [
                {key: 'play', label: '播放', onClick: () => void track},
            ];
            const desktop: ColumnDef<Track>[] = [
                indexColumn<Track>(),
                titleColumn<Track>(t),
                artistColumn<Track>(t),
                albumColumn<Track>(t),
                durationColumn<Track>(t),
                actionsColumn<Track>(t, actions),
            ];
            const compact = mobileTrackColumns<Track>(t, {actions});

            check(
                '移动列表：手机列只有「主信息 / 时长 / ⋯」三列（不再有 7 列）',
                compact.map((col) => col.key).join(',') === 'title,trailing,actions' &&
                    compact.filter((col) => !!col.render).length === 3,
            );
            check(
                '移动列表：桌面的 7 列定义没有被改动',
                desktop.map((col) => col.key).join(',') ===
                    'index,title,artist,album,duration,actions',
            );
            check(
                '移动列表：只有 mobile 形态换列（桌面 / 紧凑不回归）',
                resolveColumns('mobile', desktop, compact) === compact &&
                    resolveColumns('desktop', desktop, compact) === desktop &&
                    resolveColumns('compact', desktop, compact) === desktop &&
                    resolveColumns('mini', desktop, compact) === desktop &&
                    /* 没给手机列的表格（如没有适配的第三方列表）照旧用桌面列 */
                    resolveColumns('mobile', desktop) === desktop,
            );

            /* ---------- R146：空间不足的兜底（列优先级 + 行尾 ⋯） ---------- */
            {
                const columns: ColumnDef<Track>[] = [
                    indexColumn<Track>(),
                    titleColumn<Track>(t),
                    artistColumn<Track>(t),
                    albumColumn<Track>(t),
                    sourceColumn<Track>(t),
                    actionsColumn<Track>(t, (track) => [
                        {key: 'play', label: '播放', onClick: () => void track},
                        {key: 'fav', label: '收藏', onClick: () => void track},
                        {key: 'download', label: '下载', onClick: () => void track},
                        {key: 'remove', label: '移除', onClick: () => void track},
                    ]),
                ];
                const actionWidths = [[44, 44, 44, 44]];
                const base = {
                    actionWidths,
                    actionFontSize: 12,
                    actionPaddingX: 8,
                    actionGap: 4,
                    triggerWidth: 30,
                    inlineLimit: 3,
                };

                const unknown = resolveTableLayout(columns, {...base, width: 0});
                check(
                    '表格收纳：量不到宽度时全量渲染（不误判成「要收起来」）',
                    unknown.visible.length === columns.length &&
                        unknown.hidden.length === 0 &&
                        !unknown.overflow &&
                        unknown.inlineActions === 3,
                );

                const wide = resolveTableLayout(columns, {...base, width: 1400});
                check(
                    '表格收纳：宽度充足时列全显示、最多内联 3 个操作',
                    wide.visible.length === columns.length &&
                        wide.hidden.length === 0 &&
                        wide.inlineActions === 3 &&
                        wide.overflow,
                );

                const narrow = resolveTableLayout(columns, {...base, width: 480});
                check(
                    '表格收纳：窄窗口先收序号 / 音源，标题与操作永在',
                    narrow.hidden.map((col) => col.key).join(',') === 'index,source' &&
                        narrow.visible.map((col) => col.key).join(',') ===
                            'title,artist,album,actions' &&
                        narrow.inlineActions >= 1 &&
                        narrow.overflow,
                );

                const tiny = resolveTableLayout(columns, {...base, width: 300});
                check(
                    '表格收纳：极窄时只剩标题与操作（其余全部进 ⋯）',
                    tiny.visible.map((col) => col.key).join(',') === 'title,actions' &&
                        tiny.hidden.map((col) => col.key).join(',') === 'index,artist,album,source' &&
                        tiny.inlineActions === 1,
                );

                check(
                    '表格收纳：优先级按语义排（序号最先收，专辑/音源其次）',
                    columnPriority(indexColumn<Track>()) === 4 &&
                        columnPriority(titleColumn<Track>(t)) === 0 &&
                        columnPriority(albumColumn<Track>(t)) === 3 &&
                        columnPriority(sourceColumn<Track>(t)) === 3 &&
                        /* 视图自己拼的列没写 priority 时按 key 的默认口径 */
                        columnPriority({key: 'sizeText', title: '大小'}) === 2 &&
                        columnPriority({key: 'playCount', title: '次数'}) === 4,
                );

                check(
                    '表格收纳：列下限与主题长度的解析',
                    parseColumnMinWidth('minmax(124px, 1.6fr)') === 124 &&
                        parseColumnMinWidth('36px') === 36 &&
                        parseColumnMinWidth('var(--mobile-list-trailing-width)', 56) === 56 &&
                        parseColumnMinWidth(undefined, 96) === 96 &&
                        parseCssLength('0.75rem') === 12 &&
                        parseCssLength(14) === 14 &&
                        /* 中文两个字 12px ≈ 26px（含字体回退余量）；只用来估算，不要求像素级 */
                        estimateTextWidth('播放', 12) === 26 &&
                        estimateTextWidth('', 12) === 0,
                );

                /* 操作列声明了 actions 访问器：DataTable 才能按宽度收动作 */
                const actionsDef = actionsColumn<Track>(t, () => [
                    {key: 'play', label: '播放', onClick: () => undefined},
                ]);
                check(
                    '表格收纳：操作列声明了 actions 访问器且永不隐藏',
                    typeof actionsDef.actions === 'function' &&
                        actionsDef.priority === 0 &&
                        actionsDef.width === 'max-content',
                );

                /* ⋯ 触发器：没有可收纳内容时不渲染（不留点了没反应的入口） */
                const emptyMenu = renderToString(
                    <OverflowMenu label="更多"/>,
                );
                const filledMenu = renderToString(
                    <ThemeProvider>
                        <OverflowMenu
                            label="更多操作"
                            title="示例歌曲"
                            actions={[{key: 'play', label: '播放', onClick: () => undefined}]}
                        />
                    </ThemeProvider>,
                );
                check(
                    '收纳菜单：没有动作/信息时不渲染触发器，有内容时给出无障碍入口',
                    emptyMenu === '' &&
                        filledMenu.includes('aria-haspopup="menu"') &&
                        filledMenu.includes('更多操作'),
                );
            }

            /* ---------- R146：路径输入（粘贴清理 / 面包屑 / 本机埋点） ---------- */
            {
                check(
                    '路径输入：粘贴清理去引号与 file:// 前缀',
                    sanitizePath('  "C:\\path\\to\\music"  ') === 'C:\\path\\to\\music' &&
                        sanitizePath("'D:\\path\\to\\music'") === 'D:\\path\\to\\music' &&
                        sanitizePath('file:///C:/path/to/music%20Room') === 'C:/path/to/music Room',
                );

                check(
                    '路径输入：一行多个带引号的路径也能拆开（资源管理器「复制为路径」）',
                    parsePathList('"C:\\A" "C:\\B"').join('|') === 'C:\\A|C:\\B' &&
                        /* 路径里的空格是合法的，不能按空格拆 */
                        parsePathList('C:\\My Music\nD:\\B').join('|') === 'C:\\My Music|D:\\B' &&
                        parsePathList('C:\\A\r\nC:\\A\n D:\\B ').join('|') === 'C:\\A|D:\\B' &&
                        parsePathList('').length === 0,
                );

                const winCrumbs = breadcrumbSegments('C:\\Users\\x\\Music');
                check(
                    '路径输入：Windows 面包屑从盘符开始、逐级可点',
                    winCrumbs.map((segment) => segment.name).join('|') === 'C:\\|Users|x|Music' &&
                        winCrumbs[winCrumbs.length - 1].path === 'C:\\Users\\x\\Music',
                );
                check(
                    '路径输入：UNC 把「服务器\\共享」合成一段根，不把服务器当目录',
                    breadcrumbSegments('\\\\server\\share\\dir')
                        .map((segment) => segment.path)
                        .join('|') === '\\\\server\\share|\\\\server\\share\\dir',
                );
                check(
                    '路径输入：过长的面包屑折叠中间层（根 + 最后三级），当前层永远在',
                    (() => {
                        const deep = collapseBreadcrumb(breadcrumbSegments('C:\\a\\b\\c\\d\\e\\f'), 3);
                        return (
                            deep.head.length === 1 &&
                            deep.tail.length === 3 &&
                            deep.tail[deep.tail.length - 1].name === 'f' &&
                            deep.hidden.map((segment) => segment.name).join(',') === 'a,b,c'
                        );
                    })(),
                );
                check(
                    '路径输入：上级目录与子目录拼接',
                    parentPath('C:\\Users\\x') === 'C:\\Users' &&
                        parentPath('C:\\') === null &&
                        childPath('C:\\Users', 'x') === 'C:\\Users\\x' &&
                        childPath('C:\\', 'x') === 'C:\\x',
                );

                /* 无 localStorage 的环境（Node 冒烟 / SSR）：统计函数必须是安全空操作 */
                const snapshot = pathMetricsSnapshot();
                check(
                    '路径埋点：无存储时不抛错、派生指标在合法区间（不上报，只记本机）',
                    (() => {
                        recordPathMetric('pickerOpen');
                        recordPathMetric('manualSubmit');
                        const after = pathMetricsSnapshot();
                        return (
                            snapshot.manualRatio >= 0 &&
                            snapshot.manualRatio <= 1 &&
                            snapshot.pickerSuccessRate >= 0 &&
                            snapshot.pickerSuccessRate <= 1 &&
                            snapshot.fallbackRate >= 0 &&
                            after.avgPickMs >= 0 &&
                            after.avgManualMs >= 0
                        );
                    })(),
                );
            }

            /* 行尾 ⋯：没有面板宿主时**退回行内按钮**，不留一个点了没反应的入口 */
            const bare = renderToString(
                <ThemeProvider>
                    <MobileRowActions title="测试曲目" actions={actions({} as Track)}/>
                </ThemeProvider>,
            );
            check(
                '移动列表：没有面板宿主时退回行内按钮（不渲染死入口）',
                bare.includes('播放') && !bare.includes('aria-haspopup'),
            );

            const hosted = renderToString(
                <ThemeProvider>
                    <RowActionsProvider>
                        <MobileRowActions title="测试曲目" actions={actions({} as Track)}/>
                    </RowActionsProvider>
                </ThemeProvider>,
            );
            check(
                '移动列表：有宿主时行内只剩一个 ⋯，动作进底部面板',
                hosted.includes('aria-haspopup="dialog"') &&
                    hosted.includes('aria-label="测试曲目的操作"') &&
                    /* 面板关着时动作不在 DOM 里 —— 行内不再铺一排按钮 */
                    !hosted.includes('>播放<'),
                hosted.slice(0, 240),
            );

            /* 手机列表要**连续列表**而不是「一张大卡片」（R137 用户反馈）：
               外层容器在 mobile 下必须去掉边框 / 圆角 / 底色，行只留分隔线。 */
            const tableCss = readFileSync('src/components/ui/data-table/DataTable.module.css', 'utf8');
            check(
                '移动列表：拆掉外层卡片（无边框 / 无圆角 / 透明底），行只留分隔线',
                tableCss.includes(".container[data-layout='mobile']") &&
                    /\.container\[data-layout='mobile'\]\s*\{[^}]*border:\s*0;[^}]*border-radius:\s*0;/.test(tableCss) &&
                    /\.container\[data-layout='mobile'\]\s*\{[^}]*background:\s*transparent;/.test(tableCss) &&
                    /* 播放中的行仍要有底色：补回去的那条规则不能丢 */
                    tableCss.includes(".container[data-layout='mobile'] .row.active"),
            );
        }

        /* ---------- P1-4：触屏语义（热区 / 常显焦点 / hover→active） ---------- */
        check(
            '触屏：进度条热区与 ⋯ 触控尺寸都来自主题 token 且够大',
            light['--mobile-progress-hit-height'] ===
                `${themeConfig.components.mobile.progressHitHeight}px` &&
                Number(themeConfig.components.mobile.progressHitHeight) >= 24 &&
                light['--mobile-row-action-size'] ===
                    `${themeConfig.components.mobile.rowActionSize}px` &&
                Number(themeConfig.components.mobile.rowActionSize) >= 44,
        );
        {
            const css = readCssText();
            check(
                '触屏：手机形态下进度条焦点常显、热区贴着进度线（不靠 hover）',
                css.includes(":global([data-shell='mobile']) .thumb") &&
                    /* 热区必须**以进度线为中心往上伸**：手机播放条的按钮就在进度线下面 11px 处，
                        往下的热区会把按钮上半截的点击抢走（R120 真机实测过） */
                    /\[data-shell='mobile'\]\) \.root::before\s*\{[^}]*top: calc\(/.test(css),
            );
            check(
                '触屏：手机形态下行点击有按下反馈（hover 退化为 active）',
                css.includes(".table[data-layout='mobile'] .row:active"),
            );
            /* SeekBar 自己是 absolute + top:0，锚点必须是**播放条**本身。
               少了它，进度条会跑到整个应用的顶边（R109 真机复现过）。 */
            const barBlock =
                /\.bar\s*\{([^}]*)\}/.exec(
                    readFileSync('src/components/shell/mobile/MobilePlayerBar.module.css', 'utf8'),
                )?.[1] ?? '';
            check(
                '移动播放条：进度条锚在播放条顶边，并给热区让出一条带',
                barBlock.includes('position: relative') &&
                    barBlock.includes('padding-top: var(--space-3)'),
            );
        }

        /* ---------- P1-6：窗口能力在移动端 no-op ---------- */
        check(
            '主题：模态遮罩两种方案都压暗（对话框与手机底部面板共用 --modal-scrim）',
            light['--modal-scrim'] === 'rgba(0, 0, 0, 0.45)' &&
                dark['--modal-scrim'] === 'rgba(0, 0, 0, 0.45)',
            `${light['--modal-scrim']} / ${dark['--modal-scrim']}`,
        );        check(
            '窗口：最小化/最大化/置顶/悬浮小窗在移动端一律 no-op',
            desktopWindowActionsAvailable(true, true) === false &&
                desktopWindowActionsAvailable(true, false) === true &&
                desktopWindowActionsAvailable(false, false) === false,
        );

        const compactTitle = renderToString(
            <MemoryRouter>
                <ThemeProvider><TitleBar compact/></ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '窗口：紧凑标题栏只保留品牌图形标',
            compactTitle.includes('data-compact="true"') &&
                !compactTitle.includes('>Gently<'),
        );
        const compactSidebar = renderToString(
            <MemoryRouter>
                <ThemeProvider>
                    <Sidebar mainMenu={buildMenuRoutes(appRoutes)} compact/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '窗口：紧凑侧栏带图标栏标记与悬浮提示',
            compactSidebar.includes('data-compact="true"') &&
                compactSidebar.includes('title="'),
        );
    }
    render('RankingView', <RankingView/>);
    render('HotView', <HotView/>);

    /* ---------- R147：沉浸页（独立整页 + 唱盘舞台 + SAO 系统窗口） ---------- */
    {
        const immersionHtml = renderToString(
            <MemoryRouter initialEntries={['/immersion']}>
                <ThemeProvider>
                    <ImmersionView/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '沉浸页：独占整页（顶栏 + 舞台 + 传输兜底都在），不是套在普通外壳里的空壳',
            immersionHtml.includes(i18n.t('page.immersion.eyebrow')) &&
                immersionHtml.includes(i18n.t('page.immersion.exit')) &&
                immersionHtml.includes('data-discover-demo=') &&
                immersionHtml.includes(i18n.t('common.play')),
            immersionHtml.slice(0, 160),
        );
        check(
            '沉浸页：功能项收进 3D 系统窗口，HTML 只留无障碍兜底与 system 状态标记',
            immersionHtml.includes('data-system="closed"') &&
                immersionHtml.includes(`aria-label="${i18n.t('page.immersion.transportLabel')}"`),
        );
        check(
            '开发期页面：只有 devPagesEnabled 才注册 /hot 与 /immersion（生产不含）',
            devPagesEnabled
                ? appRoutes.some((route) => route.path === 'hot') &&
                      appRoutes.some((route) => route.path === 'immersion')
                : !appRoutes.some((route) => route.path === 'hot' || route.path === 'immersion'),
        );
        check(
            '开发内容：pet 已并入开发名单，宠物运行时与 Studio 共用同一个构建门',
            DEV_FEATURES.includes('pet') &&
                !(DEV_FEATURES as readonly string[]).includes('petDev') &&
                petProductEnabled === petDevToolsEnabled,
        );

        /* 舞台：沉浸页不显示图片背板、不显示演示文案；发现页仍然要 */
        const stageImmersion = renderToString(
            <ThemeProvider>
                <VinylStage
                    backgroundUrl="https://example.com/cover.png"
                    coverUrl="https://example.com/cover.png"
                    chrome={false}
                    backdrop={false}
                />
            </ThemeProvider>,
        );
        const stageDiscover = renderToString(
            <ThemeProvider>
                <VinylStage backgroundUrl="https://example.com/cover.png" coverUrl="https://example.com/cover.png"/>
            </ThemeProvider>,
        );
        check(
            '唱盘舞台：沉浸页去掉图片背景与演示文案，发现页保留',
            !stageImmersion.includes('artworkBackdrop') &&
                !stageImmersion.includes(i18n.t('page.discoverDemo.title')) &&
                stageImmersion.includes('data-chrome="false"') &&
                stageDiscover.includes('artworkBackdrop') &&
                stageDiscover.includes(i18n.t('page.discoverDemo.title')),
        );
    }

    /* Tab 由 URL 决定（`?tab=discover`）：直接给带参数的路径，断言渲染的是发现子视图 */
    {
        const discoverHtml = renderToString(
            <MemoryRouter initialEntries={['/hot?tab=discover']}>
                <ThemeProvider>
                    <HotView/>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            'hot: ?tab=discover 直接渲染发现子视图（URL 即状态）',
            discoverHtml.includes('data-discover-demo='),
            discoverHtml.slice(0, 120),
        );
    }
    /* 发现子视图单独渲染一次：它自己管书架/试听，不依赖 HotView 的 tab 状态 */
    render(
        'DiscoverPanel',
        <DiscoverPanel
            tracks={[
                {
                    id: 'discover:1',
                    title: '侧脊很长的一首歌名用来验证省略',
                    artist: '测试歌手',
                    album: '测试专辑',
                    duration: '04:00',
                    durationSec: 240,
                    source: 'mock',
                    gradient: 'linear-gradient(#111, #333)',
                    tags: [],
                },
                {
                    id: 'discover:2',
                    title: '第二首',
                    artist: '测试歌手',
                    album: '',
                    duration: '03:00',
                    durationSec: 180,
                    source: 'mock',
                    gradient: 'linear-gradient(#222, #444)',
                    tags: [],
                },
            ]}
        />,
    );
    render('DownloadView', <DownloadView/>);
    render('DownloadingView', <DownloadingView/>);
    render('DownloadedView', <DownloadedView/>);
    render('LocalView', <LocalView/>);
    render('PluginView', <PluginView/>);
    render('RecentView', <RecentView/>);
    render('SettingView', <SettingView/>);
    {
        /* 用一个临时注册项验证：设置页锚点确实从 slots 注册表的 meta.titleKey 生成，
           而不是页面内另一份手写清单。 */
        const disposeProbe = register(
            {
                name: 'settings.sections',
                id: 'probe-nav',
                order: 999,
                meta: {titleKey: 'nav.ranking'},
            },
            () => null,
        );
        let settingHtml = '';
        try {
            settingHtml = renderToString(
                <MemoryRouter initialEntries={['/setting']}>
                    <ThemeProvider>
                        <SlotScope allowed={ALL_SLOT_NAMES}>
                            <SettingView/>
                        </SlotScope>
                    </ThemeProvider>
                </MemoryRouter>,
            );
        } finally {
            disposeProbe();
        }
        check(
            '设置页：已迁移分区按锚点顺序经槽位渲染',
            settingHtml.includes('id="lyrics"') &&
                settingHtml.includes('data-theme-component="page"') &&
                settingHtml.includes('data-theme-component="section"') &&
                settingHtml.includes('data-theme-component="field"') &&
                settingHtml.includes(i18n.t('page.setting.lyricsAutoSearch')) &&
                settingHtml.includes(i18n.t('nav.ranking')) &&
                settingHtml.includes(i18n.t('page.setting.generalGroup')) &&
                settingHtml.includes(i18n.t('page.setting.themeMode')) &&
                settingHtml.includes(i18n.t('page.background.reducedMotionSetting')) &&
                !settingHtml.includes(i18n.t('page.theme.presetsTitle')) &&
                settingHtml.indexOf('id="general"') < settingHtml.indexOf('id="lyrics"') &&
                settingHtml.indexOf('id="lyrics"') < settingHtml.indexOf('id="playback"') &&
                settingHtml.indexOf('id="playback"') < settingHtml.indexOf('id="source"') &&
                settingHtml.indexOf('id="source"') < settingHtml.indexOf('id="download"') &&
                settingHtml.indexOf('id="download"') < settingHtml.indexOf('id="background"') &&
                settingHtml.indexOf('id="background"') < settingHtml.indexOf('id="storage"') &&
                settingHtml.indexOf('id="storage"') < settingHtml.indexOf('id="about"') &&
                settingHtml.indexOf('id="about"') < settingHtml.indexOf('id="developer"') &&
                !settingHtml.includes(i18n.t('page.setting.debugLog')),
        );
    }

    /* ---------------- 设计系统槽位注册表 ---------------- */
    {
        const registry = new SlotRegistry();
        registry.register(
            {
                name: 'root',
                children: ['shell.titlebar.actions', 'settings.sections', 'shell.overlays'],
            },
            function SlotProbeRoot() {
                return (
                    <div data-slot-probe="root">
                        <Slot name="shell.titlebar.actions"/>
                    </div>
                );
            },
        );
        const FirstProbe = () => <span data-probe="first">FIRST</span>;
        const SecondProbe = () => <span data-probe="second">SECOND</span>;
        registry.register({name: 'shell.titlebar.actions', id: 'second', order: 20}, SecondProbe);
        registry.register({name: 'shell.titlebar.actions', id: 'first', order: 10}, FirstProbe);
        const probeHtml = renderToString(<SlotRoot registry={registry}/>);
        check(
            'slots: root 由宿主渲染，list 按 order 排序',
            probeHtml.includes('data-slot-probe="root"') &&
                probeHtml.includes('data-probe="first"') &&
                probeHtml.includes('data-probe="second"') &&
                probeHtml.indexOf('FIRST') < probeHtml.indexOf('SECOND'),
        );

        const SettingsProbe = ({mobile}: {mobile: boolean}) => (
            <span data-mobile={String(mobile)}>SETTINGS</span>
        );
        registry.register({name: 'settings.sections', id: 'probe'}, SettingsProbe);
        const settingsHtml = renderToString(
            <SlotScope registry={registry} allowed={['settings.sections']}>
                <Slot name="settings.sections" props={{mobile: true}}/>
            </SlotScope>,
        );
        check(
            'slots: owner props 透传给 occupant',
            settingsHtml.includes('data-mobile="true"'),
        );

        let duplicateIdError = '';
        try {
            registry.register({name: 'shell.titlebar.actions', id: 'first'}, FirstProbe);
        } catch (error) {
            duplicateIdError = (error as Error).message;
        }
        check('slots: 同一槽位重复 id 注册被拒绝', duplicateIdError.includes('first'));

        let duplicateDeclarationError = '';
        try {
            registry.register(
                {name: 'shell.overlays', id: 'dup-child', children: ['shell.overlays']},
                () => null,
            );
        } catch (error) {
            duplicateDeclarationError = (error as Error).message;
        }
        check(
            'slots: 子槽位重复声明被拒绝',
            duplicateDeclarationError.includes('shell.overlays'),
        );

        let undeclaredError = '';
        try {
            new SlotRegistry().register({name: 'shell.overlays', id: 'nope'}, () => null);
        } catch (error) {
            undeclaredError = (error as Error).message;
        }
        check('slots: 向未声明槽位注册被拒绝', undeclaredError.includes('尚未'));

        let unauthorizedError = '';
        try {
            renderToString(
                <SlotScope registry={registry} allowed={['shell.overlays']}>
                    <Slot name="shell.titlebar.actions"/>
                </SlotScope>,
            );
        } catch (error) {
            unauthorizedError = (error as Error).message;
        }
        check(
            'slots: 渲染未授权槽位被拒绝',
            unauthorizedError.includes('shell.titlebar.actions'),
        );

        let noScopeError = '';
        try {
            renderToString(<Slot name="settings.sections" props={{mobile: false}}/>);
        } catch (error) {
            noScopeError = (error as Error).message;
        }
        check('slots: 作用域外渲染被拒绝', noScopeError.includes('不在槽位作用域内'));

        let rootDuplicateError = '';
        try {
            registry.register({name: 'root', children: []}, () => null);
        } catch (error) {
            rootDuplicateError = (error as Error).message;
        }
        check('slots: root 只能注册一个', rootDuplicateError.includes('root'));

        let missingRootError = '';
        try {
            renderToString(<SlotRoot registry={new SlotRegistry()}/>);
        } catch (error) {
            missingRootError = (error as Error).message;
        }
        check('slots: 未注册 root 时宿主渲染失败', missingRootError.includes('root'));
    }
    render('ThemeView', <ThemeView/>);
    {
        const themeHtml = renderToString(
            <MemoryRouter initialEntries={['/theme']}>
                <ThemeProvider>
                    <SlotScope allowed={ALL_SLOT_NAMES}>
                        <ThemeView/>
                    </SlotScope>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '主题市场：显示主题包与自定义入口，不再内嵌背景/歌词编辑',
            themeHtml.includes('id="theme-customize-entry"') &&
                themeHtml.includes('id="theme-presets"') &&
                themeHtml.includes(i18n.t('page.theme.customizeEntryAction')) &&
                themeHtml.includes(i18n.t('page.theme.presetsTitle')) &&
                !themeHtml.includes('id="theme-background"') &&
                !themeHtml.includes('id="theme-lyrics"') &&
                !themeHtml.includes(i18n.t('page.background.enabled')) &&
                !themeHtml.includes(i18n.t('page.setting.lyricsBackground')),
        );
    }
    render('ThemeCustomizeView', <ThemeCustomizeView/>);
    {
        const customizeHtml = renderToString(
            <MemoryRouter initialEntries={['/theme/customize']}>
                <ThemeProvider>
                    <SlotScope allowed={ALL_SLOT_NAMES}>
                        <ThemeCustomizeView/>
                    </SlotScope>
                </ThemeProvider>
            </MemoryRouter>,
        );
        check(
            '自定义主题页：独立页面分组默认折叠，背景/歌词控件延迟挂载',
            customizeHtml.includes(i18n.t('page.theme.customizeTitle')) &&
                customizeHtml.includes(i18n.t('page.theme.layersTitle')) &&
                customizeHtml.includes(i18n.t('page.theme.backgroundTitle')) &&
                customizeHtml.includes(i18n.t('page.theme.lyricsTitle')) &&
                customizeHtml.includes(i18n.t('page.theme.customizeBack')) &&
                !customizeHtml.includes(i18n.t('page.background.enabled')) &&
                !customizeHtml.includes(i18n.t('page.setting.lyricsBackground')),
        );
    }
    render('FavoritesView', <FavoritesView/>);
    /* 源收藏：浏览器里没有核心 → 不出现任何源，只给一句说明（不拿演示数据冒充收藏夹） */
    render('SourceFavorites（浏览器模式）', <SourceFavorites/>);
    check(
        'favorites: 非核心源没有源收藏入口（返回 null 而不是空列表）',
        (await catalogService.fetchFavoritesFrom('demo-source')) === null,
    );
    render('PlaylistView', <PlaylistView/>);
    /* 专辑 / 精选歌单详情：路由参数来自 mock 的 id（含 `:`，所以路径里要编码） */
    render('CollectionView（专辑）', <CollectionView/>, '/collection/album/mock/album%3A%E6%9E%97%E6%B8%85%E9%87%8E');
    render('CollectionView（歌单）', <CollectionView/>, '/collection/curated/mock/curated%3Amidnight');
    render('CollectionView（未知类型）', <CollectionView/>, '/collection/nope/mock/x');
    /* 相似推荐：核心才算得出来，浏览器下必须是空数组（视图因此不渲染这一块） */
    check(
        'recommend: 浏览器下相似推荐为空（没有核心就没有这套算法）',
        (await recommendService.similar({id: 'demo:1', source: 'demo', sourceTrackId: '1'} as never)).length === 0,
    );
    check(
        'recommend: 专辑种子同样返回空',
        (await recommendService.similar({albumId: 'album-x'})).length === 0,
    );

    /* 插件管理面板（凭据 + 配置）：浏览器模式下所有核心门面返回空，
       面板必须照常渲染并给出「没有声明凭据」的说明，而不是崩掉或显示空壳 */
    render(
        'PluginSettings（浏览器模式）',
        <PluginSettings
            plugin={{
                id: 'smoke-plugin',
                name: '冒烟插件',
                version: '1.0.0',
                author: 'test',
                description: 'render only',
                builtin: false,
                enabled: true,
                priority: 10,
                compat: false,
                origin: {kind: 'paste'},
                manifest: {
                    id: 'smoke-plugin',
                    name: '冒烟插件',
                    version: '1.0.0',
                    author: 'test',
                    description: 'render only',
                    qualities: ['standard'],
                    permissions: [],
                    hosts: [],
                    credentials: [],
                    tags: [],
                    capabilities: ['search'],
                },
            }}
        />,
    );

    /* 第三方授权（浏览器模式）：没有核心 → 状态未知、发起授权直接失败，
       而不是挂在那里等一个永远不来的回调 */
    {
        check('auth: 浏览器下状态为 null（不伪造「已授权」）', (await oauthStatus('smoke-oauth')) === null);
        const begin = await oauthBegin('smoke-oauth');
        check(
            'auth: 浏览器下发起授权如实失败（unsupported_platform）',
            !begin.ok && begin.error.code === 'common.unsupported_platform',
            begin.ok ? '意外成功' : begin.error.code,
        );

        /* 声明了 @oauth 的插件：授权卡片出现；没声明的面板里不该有它 */
        const oauthPlugin = {
            id: 'smoke-oauth',
            name: '授权源',
            version: '1.0.0',
            author: 'test',
            description: 'oauth render',
            builtin: false,
            enabled: true,
            priority: 10,
            compat: false,
            origin: {kind: 'paste' as const},
            manifest: {
                id: 'smoke-oauth',
                name: '授权源',
                version: '1.0.0',
                author: 'test',
                description: 'oauth render',
                qualities: ['standard' as const],
                permissions: [],
                hosts: ['id.example.com'],
                credentials: [],
                oauth: {
                    authorizeUrl: 'https://id.example.com/authorize',
                    tokenUrl: 'https://id.example.com/token',
                    clientId: 'demo',
                    scopes: ['fav'],
                    pkce: true,
                    redirectPort: 0,
                },
                tags: [],
                capabilities: ['search' as const],
            },
        };
        const withOauth = renderToString(<PluginSettings plugin={oauthPlugin}/>);
        const withoutOauth = renderToString(
            <PluginSettings plugin={{...oauthPlugin, manifest: {...oauthPlugin.manifest, oauth: undefined}}}/>,
        );
        check(
            'auth: 声明 @oauth 的插件出现授权入口（含声明的 scope）',
            withOauth.includes('OAuth') && withOauth.includes('fav'),
        );
        check(
            'auth: 没声明 @oauth 的插件不显示授权入口',
            !withoutOauth.includes('OAuth'),
        );

        /* 声明了 @login 的插件：出现「在登录窗口里登录」入口，并且**域名来自清单**；
           没声明的面板里不该有它。登录窗口本身由宿主开（Node 里没有 webview），
           这里只断言界面这一侧。 */
        const webLoginPlugin = {
            ...oauthPlugin,
            id: 'smoke-weblogin',
            name: '窗口登录源',
            manifest: {
                ...oauthPlugin.manifest,
                id: 'smoke-weblogin',
                name: '窗口登录源',
                hosts: ['music.example.com'],
                credentials: [{key: 'session_cookie', label: '会话', required: true, secret: true}],
                oauth: undefined,
                webLogin: {
                    url: 'https://music.example.com/login',
                    cookieNames: ['SESSION_ID'],
                    credentialKey: 'session_cookie',
                },
            },
        };
        const withWebLogin = renderToString(<PluginSettings plugin={webLoginPlugin}/>);
        const withoutWebLogin = renderToString(
            <PluginSettings plugin={{...webLoginPlugin, manifest: {...webLoginPlugin.manifest, webLogin: undefined}}}/>,
        );
        check(
            /* 域名来自核心返回的计划（异步取），SSR 里拿不到——这里只钉界面这一侧：
               入口出现、文案在；域名/会话读取由宿主命令 + 打包版实测覆盖 */
            'web login: 声明 @login 的插件出现登录窗口入口',
            withWebLogin.includes('在登录窗口里登录') && withWebLogin.includes('打开登录窗口'),
            withWebLogin.slice(0, 120),
        );
        check(
            'web login: 没声明 @login 的插件不显示该入口',
            !withoutWebLogin.includes('打开登录窗口'),
        );
    }

    /* 歌曲详情：先恢复播放，确保歌词面板也有内容可渲染 */
    actions.player.play(s().library.local[2], s().library.local);
    await new Promise((resolve) => setTimeout(resolve, 220));
    render('NowPlayingView（含歌词）', <NowPlayingView/>);
    render('MiniPlayer（含歌词）', <MiniPlayer onExpand={() => undefined}/>);
    check('页面：歌曲详情渲染时歌词已就绪', s().player.lyrics.length > 0);

    /* 歌词跟随的滚动算术（纯函数）：居中 / 顶部夹紧 / 缓动收敛 */
    check(
        '歌词跟随：整行在视口中居中，目标不越过顶部',
        lyricsScrollTarget(1000, 40, 400) === 820 &&
            lyricsScrollTarget(10, 40, 400) === 0,
    );
    check(
        '歌词跟随：每帧按比例靠近，进入 1px 内直接落位',
        Math.abs(lyricsScrollStep(0, 100, 0.2, 1) - 20) < 1e-9 &&
            lyricsScrollStep(99.5, 100, 0.2, 1) === 100,
    );

    /* 僵死判定（R111）：安卓锁屏后元素「以为自己在播」、位置却不动，只判 paused 会漏掉 */
    check(
        '播放僵死：位置在阈值内没变才算僵死（动了/倒退都不算）',
        isStalled({position: 12, at: 1000}, 12, 1000 + STALL_THRESHOLD_MS - 1) === false &&
            isStalled({position: 12, at: 1000}, 12, 1000 + STALL_THRESHOLD_MS) === true &&
            isStalled({position: 12, at: 1000}, 18, 1000 + 60_000) === false &&
            isStalled({position: 12, at: 1000}, 5, 1000 + 60_000) === false &&
            /* 第一次采样（还没有基准）不能判死，否则刚播就被「救」一次 */
            isStalled(null, 12, 999_999) === false,
    );

    /* 进度跳变（R117）：锁屏的进度条要能知道「放到哪」，但不能靠订阅 elapsed（每秒变）。
       约定：只有**被手动改过**（seek / 续播跳位）才 +1，正常回写不算。 */
    {
        const before = s().player;
        const startSeq = before.seekSeq;
        actions.player.seek(30);
        check(
            '进度跳变：seek 留下一个信号，位置真的改了',
            s().player.seekSeq === startSeq + 1 && s().player.elapsed === 30,
            `seekSeq=${s().player.seekSeq} elapsed=${s().player.elapsed}`,
        );
        const afterSeek = s().player.seekSeq;
        actions.player.setProgress(31, s().player.duration);
        check(
            '进度跳变：正常进度回写不算跳变（不会每秒推一次 IPC）',
            s().player.seekSeq === afterSeek && s().player.elapsed === 31,
        );
        /* 恢复播放时媒体元素会先报 0、再跳到续播点；这种**大跨度跳变**必须算跳变，
           否则原生侧的进度条会一直停在 0（R117 真机踩到的） */
        actions.player.setProgress(120, s().player.duration);
        check(
            '进度跳变：媒体元素的大跨度跳变也留信号（续播后进度条能对齐）',
            s().player.seekSeq === afterSeek + 1 && s().player.elapsed === 120,
            `seekSeq=${s().player.seekSeq} elapsed=${s().player.elapsed}`,
        );
        store.setState({player: before});
    }

    /* 播放通知（P2-1）：浏览器/桌面没有宿主，调用必须是**静默空操作**——
       既不能抛（会把一次播放变成失败），也不能在浏览器预览里凭空发 IPC。 */
    {
        let threw: unknown = null;
        try {
            await syncPlaybackBanner(true, '测试曲目', '测试歌手');
            await syncPlaybackBanner(false, '', '');
        } catch (err) {
            threw = err;
        }
        check('播放通知：没有宿主时是静默空操作（不抛、不发 IPC）', threw === null, String(threw));
    }

    /* 媒体动作（P2-2）：通知栏/锁屏的按钮由原生注入到页面里的一个全局函数派发 */
    {
        const scope = globalThis as unknown as {window?: unknown};
        const backup = scope.window;
        scope.window = {__TAURI_INTERNALS__: {}};
        try {
            const seen: string[] = [];
            const uninstall = installMediaActionHandler((action) => seen.push(action));
            const dispatch = (scope.window as Record<string, unknown>).__gentlyMediaAction as
                | ((action: string) => void)
                | undefined;
            check('媒体动作：宿主里装上了页面回调', typeof dispatch === 'function');
            dispatch?.('toggle');
            dispatch?.('next');
            dispatch?.('prev');
            dispatch?.('bogus');
            check(
                '媒体动作：toggle / next / prev 到得了前端，未知动作被忽略',
                seen.join(',') === 'toggle,next,prev',
                seen.join(','),
            );
            uninstall();
            check(
                '媒体动作：卸载后全局函数被移除',
                !('__gentlyMediaAction' in (scope.window as Record<string, unknown>)),
            );
        } finally {
            if (backup === undefined) delete scope.window;
            else scope.window = backup;
        }
        const noop = installMediaActionHandler(() => undefined);
        check(
            '媒体动作：没有宿主时是空操作（不往 globalThis 上装东西）',
            typeof noop === 'function' && !('__gentlyMediaAction' in (globalThis as object)),
        );
    }

    /* 导入音频（P3）：没有宿主时返回「取消」，不能假装导入成功、也不能抛 */
    {
        const result = await importAudioFiles();
        check(
            '导入音频：没有宿主时是空操作（cancelled、无目录、无错误）',
            result.imported === 0 &&
                result.failed === 0 &&
                result.skipped === 0 &&
                result.cancelled === true &&
                result.dir === null &&
                result.error === undefined,
            JSON.stringify(result),
        );
    }

    /* 导入结果文案（P3 · R118）：选择器放开 MIME 之后，用户可能选到非音频文件，
       跳过必须**说出来**——静默丢掉会让人以为「导入坏了」 */
    {
        const base = {imported: 0, failed: 0, skipped: 0, cancelled: false};
        const note = (patch: Partial<typeof base & {error?: string}>) =>
            importNoteText({...base, ...patch}, i18n.t);
        check(
            '导入文案：成功 / 取消 / 打不开选择器 三种基本情形',
            note({imported: 2}) === i18n.t('page.local.imported', {count: 2}) &&
                note({cancelled: true}) === '' &&
                note({error: 'boom'}) === i18n.t('page.local.importFailed'),
        );
        check(
            '导入文案：选中的都不是音频时，说清跳过了几个（而不是「没有可读取的音频」）',
            note({skipped: 3}) === i18n.t('page.local.importSkippedOnly', {count: 3}) &&
                note({}) === i18n.t('page.local.importEmpty'),
        );
        check(
            '导入文案：部分成功 + 跳过时，两件事都说',
            note({imported: 1, skipped: 2}).endsWith(
                i18n.t('page.local.importSkipped', {count: 2}),
            ) && note({imported: 1, skipped: 2}).startsWith(
                i18n.t('page.local.imported', {count: 1}),
            ),
        );
        check(
            '导入文案：只跳过不说失败（跳过不是错误）',
            note({imported: 2, failed: 1, skipped: 0}) ===
                i18n.t('page.local.importedPartial', {imported: 2, failed: 1}),
        );
    }

    /* 导入进度（R136）：拷大文件时界面要能说「到哪了」。两种形态分开：
       读到大小 → 百分比；读不到大小 → 只说第几个 / 共几个，**不编 0%**。 */
    {
        const base = {fileIndex: 2, fileCount: 3, fileName: 'a.m4s', bytesDone: 0, bytesTotal: 0};
        check(
            '导入进度：读到文件大小时给百分比（大文件才看得出在动）',
            importProgressText({...base, bytesDone: 512, bytesTotal: 1024}, i18n.t) ===
                i18n.t('page.local.importProgressPercent', {
                    index: 2,
                    count: 3,
                    name: 'a.m4s',
                    percent: 50,
                }),
        );
        check(
            '导入进度：读不到大小时不编百分比',
            importProgressText(base, i18n.t) ===
                i18n.t('page.local.importProgress', {index: 2, count: 3, name: 'a.m4s'}),
        );
        check(
            '导入进度：越界 / 缺失的序号被夹回 1..总数（不出现 0/3 或 4/3）',
            importProgressText({...base, fileIndex: 0, fileCount: 0}, i18n.t).includes('1/1') &&
                importProgressText({...base, fileIndex: 9}, i18n.t).includes('3/3') &&
                importProgressText({...base, bytesDone: 4096, bytesTotal: 1024}, i18n.t).includes('100%'),
        );
        /* 没有宿主（浏览器 / 桌面端）时**不伪造进度**：返回 null，界面保持原来的「导入中…」 */
        check('导入进度：没有宿主时返回 null（不伪造一条 0%）', (await importProgress()) === null);
    }

    /* 清理导入副本（R119）：只认路径落在导入目录里的曲目——拿不到目录就一条都不删，
       绝不能把用户自己扫描进来的音乐当成副本。 */
    {
        const tracks = [
            {id: 'a', path: '/data/user/0/com.xun.gently/files/music/a.m4s'},
            {id: 'b', path: '/data/user/0/com.xun.gently/music/b.mp3'},
            {id: 'c', path: '/storage/emulated/0/Music/c.flac'},
            {id: 'd', path: '/data/user/0/com.xun.gently/files/music-extra/d.mp3'},
        ];
        const picked = importedTracksOf(tracks, '/data/user/0/com.xun.gently/files/music');
        check(
            '清理副本：只挑导入目录里的（同前缀的兄弟目录不算）',
            picked.map((track) => track.id).join(',') === 'a',
            picked.map((track) => track.id).join(','),
        );
        check(
            '清理副本：没有目录 / 空目录时一条都不挑（不敢删任何东西）',
            importedTracksOf(tracks, null).length === 0 &&
                importedTracksOf(tracks, '').length === 0,
        );
        /* 没有宿主（浏览器预览）时，「清理」必须什么都不做：目录读不到 → 不删 */
        const before = s().library.local;
        const removed = await actions.library.purgeImported();
        check(
            '清理副本：没有宿主时是空操作（曲库一条不少）',
            removed === 0 && s().library.local === before,
            `removed=${removed}`,
        );
    }

    /* 「上次在放什么 / 放到哪」（R113）：手机页面被系统重载后要能从持久化里恢复成暂停态 */
    {
        const raw = JSON.stringify({
            track: {
                id: 'smoke:resume',
                title: '续播用例',
                artist: '测试',
                album: '',
                duration: '03:00',
                durationSec: 180,
                source: 'mock',
                gradient: 'linear-gradient(#111, #333)',
                tags: [],
            },
            position: 42.5,
            at: 1,
        });
        const parsed = parseLastPlayback(raw);
        check(
            '续播：快照能原样读回（曲目 + 位置）',
            parsed?.track.id === 'smoke:resume' && parsed?.position === 42.5,
            JSON.stringify(parsed),
        );
        check(
            '续播：坏数据一律当「没有」（不塞半个曲目进播放条）',
            parseLastPlayback(null) === null &&
                parseLastPlayback('not json') === null &&
                parseLastPlayback(JSON.stringify({track: {id: 'x'}, position: 5})) === null &&
                parseLastPlayback(JSON.stringify({track: {id: 'x', title: 't', artist: 'a'}})) ===
                    null,
        );
        check(
            '续播：位置被夹在时长内（不会一恢复就停在结尾）',
            parseLastPlayback(
                JSON.stringify({
                    track: {
                        id: 'x',
                        title: 't',
                        artist: 'a',
                        album: '',
                        duration: '',
                        durationSec: 100,
                        source: 's',
                        gradient: '',
                        tags: [],
                    },
                    position: 999,
                }),
            )?.position === 99,
        );

        /* store 侧：恢复出来的必须是**暂停态**，并且点播放会去解析地址（而不是把界面翻成在播） */
        const before = store.getState().player;
        const restored = createPlayerSlice(
            {getState: () => store.getState(), setState: (patch) => store.setState(patch), getActions: () => useActions()},
            parsed,
        );
        check(
            '续播：恢复态是暂停的、位置与时长都在',
            restored.state.current?.id === 'smoke:resume' &&
                restored.state.playing === false &&
                restored.state.elapsed === 42.5 &&
                restored.state.duration === 180 &&
                restored.state.audioUrl === null,
        );
        /* 恢复出来的曲目必须带**候选**：点播放靠它去解析地址（R113 真机：候选没恢复 → 点不动） */
        check(
            '续播：恢复的曲目带候选音源（点了才能解析）',
            restored.state.candidates.length === 1 &&
                restored.state.candidates[0].source === 'mock' &&
                restored.state.candidates[0].track.id === 'smoke:resume',
            JSON.stringify(restored.state.candidates.map((candidate) => candidate.source)),
        );
        /* 歌词不随快照持久化：恢复后先挂起，等用户打开歌词页再补（启动时不发外部请求） */
        check('续播：歌词先挂起，打开歌词页才补（启动不联网）', restored.state.lyricsDeferred === true);
        store.setState({player: before});
    }

    /* 手机歌词页下滑关闭（R144）：阈值按「固定下限或视口 18%」，拖动越远越淡但不会先消失 */
    {
        check(
            '歌词页下滑关闭：短拉不关、超过 96px 或 18% 视口才关',
            !shouldDismissNowPlaying(20, 800) &&
                shouldDismissNowPlaying(120, 800) &&
                shouldDismissNowPlaying(150, 700) &&
                shouldDismissNowPlaying(0, 0) === false &&
                shouldDismissNowPlaying(Number.NaN, 800) === false,
        );
        check(
            '歌词页下滑关闭：拖动时透明度单调下降且保留可见内容',
            nowPlayingDragOpacity(0, 800) === 1 &&
                nowPlayingDragOpacity(400, 800) < 1 &&
                nowPlayingDragOpacity(9999, 800) >= 0.35,
        );
    }

    /* 重载恢复（R144）：最后路由只跨 reload / 恢复，不跨冷启动；非法值不恢复 */
    {
        const globalScope = globalThis as unknown as {sessionStorage?: Storage};
        const backup = globalScope.sessionStorage;
        const values = new Map<string, string>();
        globalScope.sessionStorage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, String(value)),
            removeItem: (key: string) => void values.delete(key),
            clear: () => values.clear(),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        };

        rememberLastRoute('/now-playing');
        check('重载恢复：记住并读回最后所在页面', readLastRoute() === '/now-playing');
        rememberLastRoute('https://example.com');
        check(
            '重载恢复：只接受应用内路径（非法值不覆盖上一次）',
            readLastRoute() === '/now-playing',
        );

        if (backup === undefined) delete globalScope.sessionStorage;
        else globalScope.sessionStorage = backup;
    }

    /* 进程被杀后的最近路由快照（R145）：30 分钟内恢复，超时按冷启动 */
    {
        const globalScope = globalThis as unknown as {localStorage?: Storage; sessionStorage?: Storage};
        const backupLocal = globalScope.localStorage;
        const backupSession = globalScope.sessionStorage;
        const values = new Map<string, string>();
        const storage = {
            getItem: (key: string) => values.get(key) ?? null,
            setItem: (key: string, value: string) => void values.set(key, String(value)),
            removeItem: (key: string) => void values.delete(key),
            clear: () => values.clear(),
            key: (index: number) => [...values.keys()][index] ?? null,
            get length() {
                return values.size;
            },
        } as Storage;
        globalScope.localStorage = storage;
        globalScope.sessionStorage = storage;

        rememberLastRoute('/now-playing');
        check('重载恢复：最近路由快照可读回', readRecentRoute() === '/now-playing');
        storage.setItem(
            'gently:last-route-snapshot',
            JSON.stringify({path: '/setting', at: Date.now() - 31 * 60 * 1000}),
        );
        check('重载恢复：超过 30 分钟按冷启动', readRecentRoute() === null);

        if (backupLocal === undefined) delete globalScope.localStorage;
        else globalScope.localStorage = backupLocal;
        if (backupSession === undefined) delete globalScope.sessionStorage;
        else globalScope.sessionStorage = backupSession;
    }

    /* 路由恢复护栏：历史快照可能来自旧版本/开发构建，未知路径必须回退而不是白页 */
    {
        const fallback = '/ranking';
        check(
            '路由校验：已知页面、嵌套页面与参数路由通过',
            isKnownAppPath(appRoutes, '/ranking') &&
                isKnownAppPath(appRoutes, '/download') &&
                isKnownAppPath(appRoutes, '/download/downloading') &&
                isKnownAppPath(appRoutes, '/playlist/42') &&
                isKnownAppPath(appRoutes, '/collection/album/demo/abc'),
        );
        check(
            '路由校验：未知页面与未知子路径拒绝',
            !isKnownAppPath(appRoutes, '/not-a-route') &&
                !isKnownAppPath(appRoutes, '/download/unknown') &&
                !isKnownAppPath(appRoutes, ''),
        );
        check(
            '路由恢复：未知/根路径回退，合法路径保留查询串',
            restorePathOrFallback('/search?q=x', fallback, appRoutes) === '/search?q=x' &&
                restorePathOrFallback('/playlist/42?from=row', fallback, appRoutes) ===
                    '/playlist/42?from=row' &&
                restorePathOrFallback('/not-a-route', fallback, appRoutes) === fallback &&
                restorePathOrFallback('/', fallback, appRoutes) === fallback,
        );
        const hotRegistered = appRoutes.some((route) => route.path === 'hot');
        const immersionRegistered = appRoutes.some((route) => route.path === 'immersion');
        check(
            '路由校验：开发页是否可用跟随当前构建的路由表',
            isKnownAppPath(appRoutes, '/hot') === hotRegistered &&
                isKnownAppPath(appRoutes, '/immersion') === immersionRegistered,
        );
    }

    /* 通知栏歌词（P4）：只取「当前唱到的那一句」，没有就空串（通知第二行退回歌手） */
    {
        const lines = [
            {time: 0, text: '第一句'},
            {time: 5, text: '  第二句  '},
            {time: 9, text: '第三句'},
        ] as never;
        check(
            '通知栏歌词：取当前行的文字（去首尾空白），没有歌词/还没到第一行时为空',
            currentLyricLine(lines, 6) === '第二句' &&
                currentLyricLine(lines, 0) === '第一句' &&
                currentLyricLine(lines, 99) === '第三句' &&
                currentLyricLine([], 10) === '' &&
                currentLyricLine(lines, -5) === '',
        );
        check(
            '通知栏歌词：换行才换键（同一行不重复推 IPC）',
            playbackBannerKey(true, true, '歌', '人', '第一句') ===
                playbackBannerKey(true, true, '歌', '人', '第一句') &&
                playbackBannerKey(true, true, '歌', '人', '第一句') !==
                    playbackBannerKey(true, true, '歌', '人', '第二句'),
        );
        /* 锁屏进度（R117）：位置进了键，所以「拖了进度」一定推得出去（否则会被去重吞掉）；
           反过来时长不变、位置也不变的三次调用仍然只推一次。 */
        check(
            '锁屏进度：位置 / 时长变化会让键变化（拖进度一定推得出去）',
            playbackBannerKey(true, true, '歌', '人', '', 1000, 200_000) !==
                playbackBannerKey(true, true, '歌', '人', '', 30_000, 200_000) &&
                playbackBannerKey(true, true, '歌', '人', '', 1000, 200_000) !==
                    playbackBannerKey(true, true, '歌', '人', '', 1000, 240_000) &&
                playbackBannerKey(false, true, '歌', '人', '', 0, 0) ===
                    playbackBannerKey(false, true, '歌', '人', '', 0, 0),
        );
    }

    /* 播放失败文案：播放条与迷你播放器共用，不能一边只说「无法播放」 */
    check(
        '播放失败：两处共用同一段原因（含失败源数与 detail）',
        playbackFailureText({kind: 'noSource', failedSources: ['a', 'b']}, i18n.t) ===
            i18n.t('player.failureNoSource', {count: 2}) &&
            playbackFailureText(
                {kind: 'media', failedSources: [], detail: 'MEDIA_ERR_SRC_NOT_SUPPORTED'},
                i18n.t,
            ).endsWith('MEDIA_ERR_SRC_NOT_SUPPORTED'),
    );
    /* 第三种失败：系统掐断播放管道（安卓锁屏/后台后 play() 既不成功也不报错）。
       它必须有自己的文案——说成「音频加载失败」会把人引到「换源」上去，而地址是好的。 */
    check(
        '播放失败：被系统中断有独立文案（不误导去换源）',
        playbackFailureText({kind: 'interrupted', failedSources: []}, i18n.t) ===
            i18n.t('player.failureInterrupted') &&
            playbackFailureText({kind: 'interrupted', failedSources: []}, i18n.t) !==
                i18n.t('player.failureMedia'),
    );

    /* 第四种失败：**上游回的根本不是音频**（`HTTP 200 + HTML 错误页`，R110）。
       它必须与「音频加载失败」分开说：一个该换源 / 重新登录，一个可能要等地址恢复。 */
    check(
        '播放失败：上游回的不是音频有独立文案（R110 的遗留）',
        playbackFailureText({kind: 'notAudio', failedSources: []}, i18n.t) ===
            i18n.t('player.failureNotAudio') &&
            playbackFailureText({kind: 'notAudio', failedSources: []}, i18n.t) !==
                i18n.t('player.failureMedia'),
    );

    /* 判定从核心来（`playback.diagnose`）：命令名、参数、返回值都要对得上，
       否则界面会把「解码失败」误说成「源给的不是音频」——那是冤枉源。 */
    {
        rememberCoreSourceList([{id: 'upstream-probe', enabled: true} as unknown as PluginSummary]);
        const asked: Record<string, unknown>[] = [];
        const probed = {id: 'p1', title: '探针', artist: '人', source: 'upstream-probe'} as unknown as Track;
        await withFakeCore(
            (command, params) => {
                if (command === 'playback.diagnose') {
                    asked.push(params);
                    return envelope({
                        reference: 'upstream-probe:p1',
                        verdict: 'notAudio',
                        status: 200,
                        upstreamType: 'text/html; charset=utf-8',
                        atMs: 1,
                    });
                }
                return failure('common.not_found', `未预置：${command}`);
            },
            async () => {
                const verdict = await catalogService.diagnoseUpstream(probed);
                check(
                    '上游判定：读核心结论（verdict=notAudio + 状态码）',
                    verdict?.verdict === 'notAudio' && verdict?.status === 200,
                );
                check(
                    '上游判定：按 `source:rawId` 问核心（引用的唯一口径）',
                    asked.length === 1 && asked[0].ref === 'upstream-probe:p1',
                );
            },
        );
        check('上游判定：没有核心时不伪造结论（null）', (await catalogService.diagnoseUpstream(probed)) === null);
        rememberCoreSourceList([]);
    }

    /* 系统中断后 store 要**如实停表**，并保留曲目（点播放 = 重试，不是重头再来） */
    {
        const actions = useActions();
        const before = store.getState().player;
        actions.player.play({
            id: 'smoke:interrupted',
            title: '中断用例',
            artist: '测试',
            album: '',
            duration: '',
            durationSec: 180,
            source: 'mock',
            gradient: 'linear-gradient(#111, #333)',
            tags: [],
        } as never);
        store.setState({player: {...store.getState().player, playing: true}});
        actions.player.markInterrupted();
        const after = store.getState().player;
        check(
            '播放中断：停表 + 写 interrupted 原因 + 曲目还在',
            after.playing === false &&
                after.playbackError?.kind === 'interrupted' &&
                after.current?.id === 'smoke:interrupted',
            JSON.stringify(after.playbackError),
        );
        // 复原现场：后面的 SourcePicker / QualityPicker 依赖当前曲目的候选列表
        store.setState({player: before});
    }

    /* 播放条的两块抽屉 + 独立搜索视图 */
    render('QueuePanel', <QueuePanel onClose={() => undefined}/>);
    render('ActionsPanel', <ActionsPanel onClose={() => undefined}/>);
    render('SourcePicker（有候选音源）', <SourcePicker/>);
    render('QualityPicker（有候选音源）', <QualityPicker/>);
    render('SearchView（无关键词）', <SearchView/>, '/search');
    render('SearchView（带关键词）', <SearchView/>, '/search?q=晚风');
    render(
        'ConfirmDialog',
        <ConfirmDialog
            title="title"
            description="description"
            tone="danger"
            cancelLabel="cancel"
            confirmLabel="ok"
            onConfirm={() => undefined}
            onCancel={() => undefined}
        />,
    );
    render('AlbumGrid', <AlbumGrid albums={[]} onSelect={() => undefined} onPlay={() => undefined}/>);
    render(
        'PlaylistGrid',
        <PlaylistGrid playlists={[]} onSelect={() => undefined} onPlay={() => undefined}/>,
    );
    render('ReasonChip', <ReasonChip reason={{kind: 'tag', value: '深夜', score: 0.8}}/>);

    /* 主题市场：切换预设写入 ui 切片，ThemeProvider 会据此重算 CSS 变量 */
    actions.ui.setThemePreset('sakura');
    check('store: 主题市场预设写入 ui 切片', s().ui.themePresetId === 'sakura');
    actions.ui.setThemePreset(themePresets[0].id);
    check('store: 预设可切回默认', s().ui.themePresetId === themePresets[0].id);

    actions.ui.setThemeLayer('overlay', {opacity: 0.25});
    check('store: 层级覆盖写入 ui 切片', s().ui.themeLayers.overlay?.opacity === 0.25);
    actions.ui.resetThemeLayers();
    check('store: 层级覆盖可恢复当前主题默认', Object.keys(s().ui.themeLayers).length === 0);

    /* ---------------- 背景：外部预设映射 + 归一化 + store ---------------- */
    {
        const parsed = parseExternalBackgroundPreset(
            '{"playbackrate": 2, "alignment": "contain", "opacity": 40, "camera": 1}',
        );
        check(
            'background: 外部 JSON 只映射已知键，未知键保留',
            parsed.ok &&
                parsed.preset.options.playbackRate === 2 &&
                parsed.preset.options.fit === 'contain' &&
                parsed.preset.options.opacity === 0.4 &&
                parsed.preset.unmapped.includes('camera'),
        );
        check(
            'background: 没有可映射参数时不伪造预设',
            parseExternalBackgroundPreset('{"camera": 1}').ok === false,
        );
        {
            const exported = exportExternalBackgroundPreset(
                '导出测试',
                {fit: 'contain', playbackRate: 0.75, opacity: null, blurPx: null},
                {opacity: 0.6, blurPx: 4},
            );
            const reparsed = parseExternalBackgroundPreset(exported);
            check(
                'background: 导出 JSON 可被自己的解析器完整读回',
                reparsed.ok &&
                    reparsed.preset.options.fit === 'contain' &&
                    reparsed.preset.options.playbackRate === 0.75 &&
                    reparsed.preset.options.opacity === 0.6 &&
                    reparsed.preset.options.blurPx === 4 &&
                    reparsed.preset.unmapped.length === 0,
            );
        }
        {
            const legacyKeys = parseExternalBackgroundPreset(
                '{"contentOpacity": 40, "drawerOpacity": 90, "opacity": 60}',
            );
            check(
                'background: 外部预设的旧表面字段不冒充领域层级，按未映射保留',
                legacyKeys.ok &&
                    legacyKeys.preset.unmapped.includes('contentOpacity') &&
                    legacyKeys.preset.unmapped.includes('drawerOpacity') &&
                    legacyKeys.preset.options.opacity === 0.6,
            );
        }
        {
            const wrapped = wrapWebWallpaper(
                '<meta http-equiv="ref&#114;esh" content="0;url=https://evil.invalid">' +
                    '<base href="https://evil.invalid/">' +
                    '<script>document.body.textContent="ok"</script><div>static</div>',
            );
            check(
                'background: 网页壁纸包装禁脚本/网络并去掉 meta/base',
                wrapped.includes('Content-Security-Policy') &&
                    wrapped.includes("script-src 'none'") &&
                    wrapped.includes("connect-src 'none'") &&
                    wrapped.includes('<div>static</div>') &&
                    !wrapped.includes('https://evil.invalid') &&
                    !wrapped.includes('ref&#114;esh'),
            );
        }

        {
            check(
                'background: 网页目录路径归一化并拒绝越界',
                normalizeWebPath('css/../img/a.png') === 'img/a.png' &&
                    normalizeWebPath('../outside.png') === null &&
                    resolveWebAssetPath('index.html', '../outside.png') === null &&
                    resolveWebAssetPath('css/main.css', '../img/a.png') === 'img/a.png',
            );
            const rewritten = await rewriteCssAssets(
                'a{background:url(../img/a.png)} b{background:url(https://example.com/x.png)}',
                'css/main.css',
                (path) => (path === 'img/a.png' ? 'data:image/png;base64,AA==' : null),
            );
            check(
                'background: 网页 CSS 只内联本机资源，外部引用不留下网络请求',
                rewritten.css.includes('data:image/png;base64,AA==') &&
                    rewritten.css.includes('url("data:,")') &&
                    rewritten.inlined === 1 &&
                    rewritten.removedExternal === 1,
            );
        }

        const normalized = normalizeBackgroundSettings({
            enabled: false,
            playWhenReducedMotion: true,
            asset: {
                id: 'a',
                name: 'v.mp4',
                size: 1024,
                type: 'video/mp4',
                importedAt: 1,
            },
            options: {fit: 'contain', playbackRate: 99, opacity: 2, blurPx: 999},
            presets: [
                createBackgroundPreset('p', {fit: 'cover', playbackRate: 1, opacity: null, blurPx: null}),
                {id: 'bad'},
            ],
            activePresetId: 'missing',
        });
        check(
            'background: 坏数据被钳制，悬空 active 清空',
            normalized.enabled === false &&
                normalized.playWhenReducedMotion === true &&
                normalized.options.playbackRate === 2 &&
                normalized.options.opacity === 1 &&
                normalized.options.blurPx === 24 &&
                normalized.presets.length === 1 &&
                normalized.activePresetId === null,
        );

        {
            const userLayers = normalizeLayerOverrides({
                content: {opacity: 0.4, blurPx: 100},
                overlay: {opacity: 0.9, blurPx: 12},
                junk: {opacity: 'x'},
            });
            check(
                'layers: 覆盖归一化，层间参数独立且坏层被丢弃',
                userLayers.content?.opacity === 0.4 &&
                    userLayers.content?.blurPx === 24 &&
                    userLayers.overlay?.opacity === 0.9 &&
                    userLayers.overlay?.blurPx === 12 &&
                    !('junk' in userLayers),
            );
            const mobileLayers = resolveLayers(themeConfig.layers, userLayers, {
                mobile: true,
                mini: false,
                defaults: themeConfig.layers,
            });
            check(
                'layers: 手机保留显式内容层，浮层不被内容上限连带',
                mobileLayers.content.opacity === 0.4 &&
                    mobileLayers.content.blurPx === 0 &&
                    mobileLayers.overlay.opacity === 0.9 &&
                    mobileLayers.overlay.blurPx === 0,
            );
            const miniLayers = resolveLayers(themeConfig.layers, {}, {
                mobile: false,
                mini: true,
                defaults: themeConfig.layers,
            });
            check(
                'layers: 迷你外壳表面有下限且关闭虚化',
                miniLayers.chrome.opacity === 0.92 &&
                    miniLayers.content.opacity === 0.92 &&
                    miniLayers.overlay.opacity === 0.92 &&
                    miniLayers.overlay.blurPx === 0,
            );
            const themedMobile = resolveLayers(
                {
                    ...themeConfig.layers,
                    content: {...themeConfig.layers.content, opacity: 0.7},
                },
                {},
                {mobile: true, mini: false, defaults: themeConfig.layers},
            );
            check(
                'layers: 主题层显式覆盖在手机上受 50% 上限',
                themedMobile.content.opacity === 0.5,
            );
        }

        /* 主题包（R87）：背景属于皮肤 —— JSON 里带 background 块，素材按皮肤 id 绑定 */
        check(
            'skin package: 读出背景声明（kind + 包内文件名 + 参数）',
            (() => {
                const hint = readSkinBackgroundHint({
                    kind: 'video',
                    file: 'bg.mp4',
                    options: {opacity: 0.4, blurPx: 8, playbackRate: 0.75},
                });
                return (
                    hint?.kind === 'video' &&
                    hint.file === 'bg.mp4' &&
                    hint.options?.opacity === 0.4 &&
                    hint.options?.blurPx === 8 &&
                    hint.options?.playbackRate === 0.75
                );
            })(),
        );
        check(
            'skin package: 没有背景声明 / 不认识 kind 时当作「不带背景」',
            readSkinBackgroundHint(undefined) === null && readSkinBackgroundHint({kind: 'hologram'}) === null,
        );
        check(
            'skin package: 带路径的文件名被丢弃（不允许一份 JSON 让前端读任意路径）',
            readSkinBackgroundHint({kind: 'video', file: '../../etc/passwd'})?.file === undefined,
        );
        check(
            'skin package: 背景素材按皮肤 id 固定绑定（换素材覆盖同一个键）',
            skinBackgroundAssetId('demo-skin') === 'skin:demo-skin',
        );
        check(
            'skin package: 从选中的文件里挑出 JSON 与背景素材',
            (() => {
                const picked = pickSkinPackageFiles(['theme/skin.json', 'theme/bg.mp4']);
                return picked.json === 'skin.json' && picked.background === 'bg.mp4';
            })(),
        );
        check(
            'skin package: 只有一个 JSON 也能导入（背景非必须）',
            (() => {
                const picked = pickSkinPackageFiles(['my-theme.json']);
                return picked.json === 'my-theme.json' && picked.background === undefined;
            })(),
        );
        check(
            'skin package: 没有 JSON 时给出明确原因',
            pickSkinPackageFiles(['bg.mp4']).reason === 'no-json',
        );
        check(
            'skin package: 多个 JSON 且没有 skin.json 时要求用户只选一个',
            pickSkinPackageFiles(['a.json', 'b.json']).reason === 'ambiguous-json',
        );
        check(
            'skin package: 背景文件类型按扩展名判定',
            backgroundKindOfFile('bg.MP4') === 'video' &&
                backgroundKindOfFile('page.html') === 'web' &&
                backgroundKindOfFile('cover.png') === null,
        );
        check(
            'skin package: theme.css 合并进主题文档，坏 JSON 不伪造成功',
            (() => {
                const attached = attachThemeCss(
                    JSON.stringify({id: 'css-theme', name: 'CSS 主题'}),
                    '[data-theme-component="button"] { color: red; }',
                );
                const document = attached.ok ? (JSON.parse(attached.json) as {css?: string}) : null;
                return (
                    attached.ok &&
                    document?.css === '[data-theme-component="button"] { color: red; }' &&
                    attachThemeCss('{', 'x').ok === false &&
                    attachThemeCss('[]', 'x').ok === false
                );
            })(),
        );
        check(
            'skin package: 图片清单按 basename 去重并写入主题文档',
            (() => {
                const attached = attachThemeImages(
                    JSON.stringify({id: 'img-theme', name: '图片主题'}),
                    ['assets/thumb.png', 'thumb.png', 'panel.webp'],
                );
                const document = attached.ok
                    ? (JSON.parse(attached.json) as {assets?: string[]})
                    : null;
                return (
                    attached.ok &&
                    JSON.stringify(document?.assets) === JSON.stringify(['thumb.png', 'panel.webp']) &&
                    themeAssetBasename('theme/assets/x.jpg') === 'x.jpg' &&
                    isThemeImageFile('THUMB.PNG') &&
                    !isThemeImageFile('thumb.svg')
                );
            })(),
        );
        check(
            'theme css: 包内图片路径改写为 CSS 变量，外部 URL 留给过滤器拒绝',
            (() => {
                const rewritten = rewriteThemeAssetUrls(
                    'a { background: url("assets/thumb.png"); } b { background: url("https://example.com/x.png"); }',
                );
                return (
                    rewritten.assets.length === 1 &&
                    rewritten.assets[0] === 'thumb.png' &&
                    rewritten.css.includes(`var(${themeAssetVarName('thumb.png')})`) &&
                    rewritten.css.includes('https://example.com/x.png')
                );
            })(),
        );
        check(
            'skin package: 皮肤参数只覆盖它显式给了值的项（用户微调不被抹掉）',
            (() => {
                const current = normalizeBackgroundOptions({opacity: 0.33, blurPx: 4, fit: 'contain'});
                const merged = mergeSkinBackgroundOptions({kind: 'video', options: {opacity: 0.5}}, current);
                return merged.opacity === 0.5 && merged.blurPx === 4 && merged.fit === 'contain';
            })(),
        );

        /* 发现页（R87）：媒介形态稳定 + 高潮试听片段 */
        check(
            'discover: 同一首歌永远是同一种媒介形态',
            mediaKindOf('core-source:9') === mediaKindOf('core-source:9') &&
                ['vinyl', 'cassette', 'cd'].includes(mediaKindOf('core-source:9')),
        );
        check(
            'discover: 不同歌曲会落到不同形态（三种都被用到）',
            new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((key) => mediaKindOf(`k-${key}`))).size > 1,
        );
        check(
            'discover: 太短的歌不试听（没有高潮可言）',
            previewWindow(30) === null && previewWindow(0) === null && previewWindow(Number.NaN) === null,
        );
        check(
            'discover: 试听从「高潮处」开始且不越过结尾',
            (() => {
                const window_ = previewWindow(240);
                if (!window_) return false;
                const startRatio = window_.start / 240;
                return (
                    startRatio > 0.3 &&
                    startRatio < 0.5 &&
                    Math.abs(window_.end - window_.start - PREVIEW_SECONDS) < 0.01 &&
                    window_.end <= 240
                );
            })(),
        );
        check(
            'discover: 没有时长数据的曲目不试听',
            canPreview({durationSec: 0}) === false && canPreview({durationSec: 200}) === true,
        );
        check('store: 发现页自动试听是显式默认开启项', s().ui.discoverAutoPreview === true);
        actions.ui.setDiscoverAutoPreview(false);
        check('store: 发现页自动试听可关闭', s().ui.discoverAutoPreview === false);
        actions.ui.setDiscoverAutoPreview(true);
        check('store: 开发者模式默认关闭', s().ui.developerMode === false);
        actions.ui.setDeveloperMode(true);
        check('store: 开发者模式可打开', s().ui.developerMode === true);
        actions.ui.setDeveloperMode(false);

        const before = s().ui.background;
        const expectedPresets = before.presets.length + 1;
        actions.ui.setBackgroundOptions({playbackRate: 10, opacity: 2});
        actions.ui.setBackgroundPlayWhenReducedMotion(true);
        const after = s().ui.background;
        check(
            'background: 手动参数越界被钳制；减少动态效果可显式覆盖',
            after.options.playbackRate === 2 &&
                after.options.opacity === 1 &&
                after.playWhenReducedMotion === true,
        );
        actions.ui.saveBackgroundPreset('测试预设');
        const savedPresetId = s().ui.background.presets[s().ui.background.presets.length - 1].id;
        actions.ui.renameBackgroundPreset(savedPresetId, '改名后的预设');
        check(
            'background: 保存预设后标记为使用中，并可重命名',
            s().ui.background.presets.length === expectedPresets &&
                s().ui.background.activePresetId === savedPresetId &&
                s().ui.background.presets.some(
                    (preset) => preset.id === savedPresetId && preset.name === '改名后的预设',
                ),
        );
        actions.ui.resetBackground();
        check(
            'background: 恢复默认保留命名预设',
            s().ui.background.asset === null &&
                s().ui.background.options.playbackRate === 1 &&
                s().ui.background.playWhenReducedMotion === false &&
                s().ui.background.presets.length === expectedPresets,
        );
        const countBeforeImport = s().ui.background.presets.length;
        const importedPreset = createBackgroundPreset('导入重复', s().ui.background.options);
        actions.ui.addBackgroundPreset(importedPreset);
        actions.ui.addBackgroundPreset({...importedPreset, id: `${importedPreset.id}-copy`});
        check(
            'background: 内容相同的预设重复导入不会产生多项',
            s().ui.background.presets.length === countBeforeImport + 1 &&
                s().ui.background.presets.filter((preset) => preset.name === '导入重复').length === 1,
        );
    }

    /* 背景来源 / 预加载决策是纯函数：桌面默认内置视频、手机没有默认、减少动态效果只拦视频/网页。 */
    {
        const asset = {
            id: 'video:1',
            name: 'bg.mp4',
            size: 2,
            type: 'video/mp4',
            importedAt: 1,
        };
        const web = {id: 'web:1', name: 'bg.html', size: 12};
        const empty = {
            enabled: true,
            playWhenReducedMotion: false,
            kind: 'video' as const,
            asset: null,
            web: null,
        };
        check(
            'background: 来源解析——桌面默认内置视频，手机没有默认',
            resolveBackgroundSource(empty, {mobile: false}).kind === 'bundled' &&
                resolveBackgroundSource(empty, {mobile: true}).kind === 'none',
        );
        check(
            'background: 网页壁纸在桌面只认网页素材；手机没有素材时不回退内置视频',
            resolveBackgroundSource({...empty, kind: 'web'}, {mobile: false}).kind === 'none' &&
                resolveBackgroundSource({...empty, kind: 'web'}, {mobile: true}).kind === 'none',
        );
        check(
            'background: 预加载计划尊重开关、减少动态效果和图片例外',
            backgroundPreloadTarget({...empty, enabled: false}, {mobile: false, reduceMotion: false}) ===
                null &&
                backgroundPreloadTarget({...empty, asset}, {mobile: false, reduceMotion: false})
                    ?.kind === 'video' &&
                backgroundPreloadTarget({...empty, asset}, {mobile: false, reduceMotion: true}) ===
                    null &&
                backgroundPreloadTarget(
                    {...empty, asset: {...asset, id: 'image:1', name: 'bg.png', type: 'image/png'}},
                    {mobile: false, reduceMotion: true},
                )?.kind === 'video' &&
                backgroundPreloadTarget({...empty, web}, {mobile: false, reduceMotion: true}) ===
                    null,
        );

        /* 共享媒体缓存：并发同 id 只读一次；失效中的租约等归还后才 revoke；
           有界缓存释放前先归还租约。 */
        let loads = 0;
        const revoked: string[] = [];
        let urlSeq = 0;
        const cache = createBackgroundMediaCache({
            loadVideo: async () => {
                loads += 1;
                return new Blob(['video'], {type: 'video/mp4'});
            },
            loadWeb: async () => null,
            createObjectUrl: () => `blob:smoke-${(urlSeq += 1)}`,
            revokeObjectUrl: (url) => void revoked.push(url),
        });
        const [first, second] = await Promise.all([
            cache.prefetchVideo('same'),
            cache.prefetchVideo('same'),
        ]);
        check(
            'background cache: 同 id 并发预取只触发一次完整读取',
            loads === 1 && first !== null && second !== null,
        );
        const lease = await cache.retainVideo('lease');
        const leasedUrl = lease?.url ?? '';
        cache.invalidateVideo('lease');
        const revokedWhileLeased = revoked.includes(leasedUrl);
        lease?.release();
        check(
            'background cache: 失效期间被租用的条目只在该租约归还后释放',
            !!lease && !revokedWhileLeased && revoked.includes(leasedUrl),
        );
    }

    /* 核心桥接：浏览器（无 Tauri）下必须安全降级，且**永远不抛异常** */
    check('core: 浏览器环境判定为不可用', coreAvailable() === false);
    const bridgeResult = await invokeCore('system.status');
    check('core: 不可用时返回信封而非抛异常', bridgeResult.ok === false);
    check(
        'core: 不可用时的错误码为 unsupported_platform',
        bridgeResult.ok === false && bridgeResult.error.code === 'common.unsupported_platform',
        bridgeResult.ok ? 'unexpected ok' : bridgeResult.error.code,
    );
    check('core: 信封始终带 traceId', typeof bridgeResult.traceId === 'string');

    /* 事件名是跨进程 ABI，且必须落在 Tauri 接受的字符集里（点号会让事件整条丢失：
       流式搜索只能等超时、下载进度永远不动）。契约守卫比 Rust ↔ 文档 ↔ 前端三处，
       这里再钉一次前端的运行时常量——以后有人加事件时点号（`x.y`）会立刻失败。 */
    const eventNames = Object.values(CORE_EVENTS);
    check(
        'core: 事件名都在 Tauri 接受的字符集内（无点号）',
        eventNames.length === 9 && eventNames.every((name) => EVENT_NAME_PATTERN.test(name)),
        eventNames.filter((name) => !EVENT_NAME_PATTERN.test(name)).join(', '),
    );

    /* 核心搜索/播放门面：无桌面宿主时必须安全降级（不请求、不抛异常） */
    const searchResult = await coreSearch('夜曲', {handlers: {onPartial: () => undefined}});
    check('core: 浏览器下搜索门面返回 null 而不抛异常', searchResult === null);

    /* 中止的搜索必须立刻收敛为 null（调用方据此忽略结果），不能挂在那里等超时 */
    const abortedSearch = await coreSearch('晚风', {signal: AbortSignal.abort()});
    check('core: 已中止的搜索立即返回 null', abortedSearch === null);

    const controller = new AbortController();
    const aborting = coreSearch('晚风', {signal: controller.signal});
    controller.abort();
    check('core: 中止后搜索 Promise 收敛', (await aborting) === null);
    const resolved = await coreResolveUrl('demo:1', 'standard');
    check('core: 浏览器下播放解析返回 null 而不抛异常', resolved === null);

    /* 详情门面：同样在无宿主时安全降级为 null（UI 据此退回 mock 或隐藏入口） */
    check('core: 浏览器下曲目详情返回 null', (await coreTrackDetail('demo:1')) === null);
    check('core: 浏览器下专辑详情返回 null', (await coreAlbum('demo', 'a1')) === null);
    check('core: 浏览器下榜单分类树返回 null', (await coreTopLists('demo')) === null);
    check('core: 浏览器下榜单内容返回 null', (await coreTopList('demo', 'hot')) === null);
    check('core: 浏览器下歌词返回 null', (await coreLyrics('demo:1', true)) === null);
    const browserCache = await coreSystem.cacheStatus();
    check(
        'core: 浏览器下缓存状态返回 unsupported_platform（界面据此说明需要桌面端）',
        browserCache.ok === false && browserCache.error.code === 'common.unsupported_platform',
    );
    const browserLyricSearch = await catalogService.searchLyrics('测试');
    check(
        'core: 浏览器下歌词搜索返回空且不抛异常',
        browserLyricSearch.data === null && !browserLyricSearch.error,
    );

    /* 本机库门面：读返回 null（调用方退回 mock），写是安全空操作（不抛异常） */
    check('core: 浏览器下收藏列表返回 null', (await coreLoadFavorites()) === null);
    check('core: 浏览器下歌单列表返回 null', (await coreLoadPlaylists()) === null);
    check('core: 浏览器下最近播放返回 null', (await coreLoadRecent()) === null);
    check('core: 浏览器下本地曲库返回 null', (await coreLoadLocal()) === null);
    const browserTrack = s().library.local[0] ?? s().collection.favorites[0];
    if (browserTrack) {
        const write = await coreSetFavorite(browserTrack, true);
        check('core: 浏览器下收藏写入返回信封而非抛异常', write.ok === false);
        check('core: 浏览器下新建歌单返回 null', (await coreSavePlaylist({name: 'x', tracks: []})) === null);

        /* 下载：命令返回信封、事件订阅是安全空操作（mock 进度由 store 定时器推进） */
        const created = await coreCreateDownload(browserTrack);
        check(
            'core: 浏览器下创建下载返回 unsupported_platform 信封（调用方据此走模拟）',
            created.ok === false && created.error.code === 'common.unsupported_platform',
        );
        const paused = await corePauseDownload('dl-x');
        check('core: 浏览器下下载命令返回信封而非抛异常', paused.ok === false);
        const unsubscribe = await coreListenDownloads({});
        check('core: 浏览器下下载事件订阅返回空退订函数', typeof unsubscribe === 'function');
        unsubscribe();
    }

    /* ---------------- 假宿主：把「桌面端才走得到」的分支也测掉 ----------------
       冒烟跑在 Node（没有 Tauri），因此 `coreAvailable()` 恒为 false，
       「核心优先读」与「核心报错如实呈现」这些分支从来没被执行过——
       而它们正是 `ui.loadSkins` 的 active 纠正、榜单错误提示这类逻辑的所在。
       这里临时装一个假宿主：只替换 `window.__TAURI_INTERNALS__.invoke`，用完立刻恢复现场。 */
    let downloadCreateAttempts = 0;
    /** 核心侧收到的 `download.create` 参数（设置页的目录 / 音质是否真的生效） */
    const downloadCreateCalls: Record<string, unknown>[] = [];
    const fakeDownloadSeed = s().library.local[0] ?? s().collection.favorites[0] ?? s().player.queue[0];
    /* 假宿主里核心会「读失败」，本地曲库因此为空（R28 的策略）——播放类断言要用这里预抓的曲目 */
    const fakeTrackSeeds = [...s().library.local, ...s().collection.favorites, ...s().player.queue];
    /** 记录核心侧收到的推荐类命令，用于断言「按源路由」与「反馈动作」 */
    const recommendCalls: Record<string, unknown>[] = [];
    const feedbackCalls: Record<string, unknown>[] = [];
    const detailCalls: Record<string, unknown>[] = [];
    const lyricsCalls: Record<string, unknown>[] = [];
    const lyricSearchCalls: Record<string, unknown>[] = [];
    const favoritesCalls: Record<string, unknown>[] = [];
    const favoriteCollectionCalls: Record<string, unknown>[] = [];
    const cacheConfigCalls: Record<string, unknown>[] = [];
    const savePlaylistCalls: Record<string, unknown>[] = [];
    const skinExportCalls: Record<string, unknown>[] = [];
    const skinImportCalls: Record<string, unknown>[] = [];
    const cacheClearCalls: Record<string, unknown>[] = [];
    /** `system.reveal` 收到的路径（导出皮肤后要在资源管理器里定位它） */
    const revealCalls: string[] = [];
    const resolveCalls: Record<string, unknown>[] = [];
    const reportCalls: Record<string, unknown>[] = [];
    /** 这些源在假宿主里「解析不到地址」（R71 的停表 / 换源断言用它） */
    let resolveFailFor: string[] = [];
    /**
     * 假宿主里 `playback.diagnose` 的结论（R135）：默认 `null` = 代理没看到任何响应，
     * 与真实核心「查不到判定」时一致。要测「上游回的不是音频」时把它设成 notAudio。
     */
    let diagnoseVerdict: Record<string, unknown> | null = null;
    const diagnoseCalls: Record<string, unknown>[] = [];
    /**
     * 假宿主的 `plugin.list`（**可变**）：模拟「导入插件后核心清单变了」。
     * 导入后必须能立刻读到，不需要重启（R87 修的 bug）。
     */
    const fakePlugins: Record<string, unknown>[] = [
        {id: 'core-source', name: '核心音源', version: '9.0.0', enabled: true, builtin: false},
        {id: 'no-favorites-source', name: '没有收藏夹的源', version: '1.0.0', enabled: true, builtin: false},
    ];
    await withFakeCore(
        (command, params, host) => {
            if (command === 'plugin.list') {
                return envelope([...fakePlugins]);
            }
            if (command === 'playback.resolve') {
                resolveCalls.push(params);
                const source = String((params as {source?: unknown}).source ?? 'local');
                if (resolveFailFor.includes(source)) {
                    return failure('source.unavailable', `探针：${source} 解析不到地址`);
                }
                return envelope({streamUrl: 'http://127.0.0.1:1/probe', source, quality: 'standard'});
            }
            if (command === 'playback.report') {
                reportCalls.push(params);
                return envelope(null);
            }
            if (command === 'playback.diagnose') {
                diagnoseCalls.push(params);
                return envelope(diagnoseVerdict);
            }
            if (command === 'catalog.track') {
                // 源侧详情：补一个列表快照里没有的封面（真实插件常这么干）
                detailCalls.push(params);
                return envelope(
                    fakeDownloadSeed
                        ? {...fakeDownloadSeed, artwork: 'https://example.com/detail-cover.jpg', album: '详情专辑'}
                        : null,
                );
            }
            if (command === 'catalog.recommend') {
                recommendCalls.push(params);
                return envelope(fakeDownloadSeed ? [fakeDownloadSeed] : []);
            }
            if (command === 'catalog.lyrics') {
                // 歌词：核心只给原文；这里回 null（= 这个源没有歌词），只看有没有被问
                lyricsCalls.push(params);
                return envelope(null);
            }
            if (command === 'catalog.lyricsSearch') {
                lyricSearchCalls.push(params);
                return envelope({
                    items: fakeDownloadSeed
                        ? [
                              {
                                  source: 'core-source',
                                  sourceName: '核心音源',
                                  track: fakeDownloadSeed,
                                  lyrics: {format: 'lrc', content: '[00:01.00]核心给的歌词'},
                              },
                          ]
                        : [],
                    searchedSources: ['core-source'],
                    failedSources: [],
                    skippedSources: ['search-only'],
                    timedOutSources: [],
                });
            }
            if (command === 'catalog.favoriteCollections') {
                favoriteCollectionCalls.push(params);
                // 多收藏夹的源：界面据此显示选择器；只有一份默认收藏的源返回空数组
                if (params.source !== 'core-source') {
                    return envelope({source: params.source, items: []});
                }
                return envelope({
                    source: params.source,
                    items: [
                        {id: 'default', title: '默认收藏夹', count: 12},
                        {id: 'fav-anime', title: '动画收藏夹'},
                    ],
                });
            }
            if (command === 'catalog.favorites') {
                favoritesCalls.push(params);
                // 源收藏：分页形状来自核心（`hasMore` 由插件的 isEnd 决定），出错走真实错误码
                if (params.source === 'no-favorites-source') {
                    return failure('common.not_implemented', '该源没有 getFavorites');
                }
                return envelope({
                    source: params.source,
                    items: fakeDownloadSeed ? [fakeDownloadSeed] : [],
                    hasMore: params.page === undefined || params.page === 1,
                    nextPage: params.page === undefined || params.page === 1 ? 2 : null,
                });
            }
            if (command === 'recommend.feedback') {
                feedbackCalls.push(params);
                return envelope(null);
            }
            if (command === 'download.list') {
                // `download.list` 返回的是**数组**（不是 Page）；核心报的列表就是列表，
                // 不再是「核心不可用」时那份 mock
                return envelope(
                    fakeDownloadSeed
                        ? [
                              {
                                  id: 'dl-fake-1',
                                  track: fakeDownloadSeed,
                                  status: 'pending',
                                  progress: 0,
                                  totalMb: 4,
                                  sizeText: '0.0 / 4.0 MB',
                              },
                          ]
                        : [],
                );
            }
            if (command === 'library.local.scan') {
                // 与真实核心同形：一次扫描的统计结果；目录不存在 → library.scan_failed。
                // 成功路径**故意慢一点**：真实扫描是长任务，测试要能在「进行中」推一条进度事件
                // （返回得太快的话，订阅在测试推事件之前就退订了——那是测试的错觉，不是产品行为）。
                const dirs = (params.dirs ?? []) as string[];
                if (dirs.some((dir) => dir.includes('nope'))) {
                    return failure('library.scan_failed', '目录不存在');
                }
                return new Promise((resolve) =>
                    setTimeout(
                        () => resolve(envelope({scanned: 12, added: 3, updated: 1, removed: 1, skipped: 7, unreadable: 0, ignored: 2})),
                        50,
                    ),
                );
            }
            if (command === 'library.playlists.save') {
                // 与真实核心同形：**没有 id = 新建**（核心分配 id 并把曲目一起存下来）；
                // **带 id = 整体覆盖**，而这个 id 必须是核心认识的——本地占位 id（`pl:…`）
                // 只会拿到 `common.not_found`（R40 实测：界面提示「已加入」，歌单里却是 0 首）
                savePlaylistCalls.push(params);
                const id = typeof params.id === 'string' ? params.id : '';
                if (id && !id.startsWith('pl-')) {
                    return failure('common.not_found', `歌单不存在：${id}`);
                }
                const tracks = (params.tracks ?? []) as unknown[];
                return envelope({
                    id: id || 'pl-core-1',
                    name: String(params.name ?? ''),
                    createdAt: Date.now(),
                    tracks,
                });
            }
            if (command === 'download.create') {
                // 与真实核心同形：曲目所属的源不在核心里 → not_found（「插件未安装」）
                downloadCreateAttempts += 1;
                downloadCreateCalls.push(params);
                // `ok:` 开头的曲目走成功路径：用它验证并发排队与设置项是否真的带过去
                const refTrackId = String((params.track as {id?: unknown} | undefined)?.id ?? '');
                if (refTrackId.startsWith('ok:')) {
                    return envelope({
                        id: `dl-ok-${downloadCreateAttempts}`,
                        track: params.track ?? null,
                        status: 'pending',
                        progress: 0,
                        totalMb: 0,
                        sizeText: '',
                    });
                }
                return failure('common.not_found', `插件未安装：${String(params.ref ?? '')}`);
            }
            if (command === 'system.reveal') {
                revealCalls.push(String((params as {path?: unknown}).path ?? ''));
                return envelope(null);
            }
            if (command === 'system.cacheStatus') {
                return envelope({
                    mediaBytes: 2048,
                    mediaCount: 2,
                    catalogBytes: 1024,
                    catalogCount: 3,
                    coversBytes: 512,
                    coversCount: 1,
                    limitBytes: 1024 * 1024 * 1024,
                    limitMinBytes: 128 * 1024 * 1024,
                    limitMaxBytes: 32 * 1024 * 1024 * 1024,
                });
            }
            if (command === 'system.cacheClear') {
                cacheClearCalls.push(params);
                return envelope({removedBytes: 2048, removedFiles: 2});
            }
            if (command === 'system.cacheConfig') {
                cacheConfigCalls.push(params);
                const limitBytes = Number(params.limitBytes ?? 0);
                // 越界：核心会拒（界面据此显示错误，而不是以为设置成功）
                if (limitBytes < 128 * 1024 * 1024) {
                    return failure('common.invalid_argument', '缓存上限太小');
                }
                return envelope({
                    mediaBytes: 1024 * 1024,
                    mediaCount: 2,
                    catalogBytes: 4096,
                    catalogCount: 3,
                    coversBytes: 512,
                    coversCount: 1,
                    limitBytes,
                    limitMinBytes: 128 * 1024 * 1024,
                    limitMaxBytes: 32 * 1024 * 1024 * 1024,
                });
            }
            if (command === 'skin.list') {
                return envelope([
                    {
                        id: 'core-skin',
                        name: '核心里的皮肤',
                        description: '',
                        author: 'someone',
                        swatches: ['#123456'],
                        palette: {brand: '#123456'},
                        active: true,
                    },
                ]);
            }
            if (command === 'skin.preview') {
                skinImportCalls.push(params);
                return envelope({
                    skin: {id: 'probe-skin', name: '探针皮肤', description: '', author: 'probe', swatches: ['#ff00ff']},
                    warnings: [],
                });
            }
            if (command === 'skin.install') {
                skinImportCalls.push(params);
                /* 核心**只校验令牌**：`swatches` 这类展示字段可以整块缺失（R68 真机导入
                   一份只有 palette 的皮肤，主题市场在 `swatches.map` 上崩成错误边界）。
                   这里就按核心的真实形状回，逼前端在服务层补齐。 */
                return envelope({
                    id: 'probe-skin',
                    name: '探针皮肤',
                    builtin: false,
                });
            }
            if (command === 'skin.export') {
                skinExportCalls.push(params);
                /* `format:'file'` 时核心写 `<data>/skins/<id>.json` 并回路径（R68 导出按钮走这条） */
                if (params.format === 'file') {
                    return envelope({path: `F:/data/skins/${String(params.id)}.json`});
                }
                return envelope({json: '{"fromCore":true}'});
            }
            if (command === 'catalog.topLists') {
                // 与真实核心同形：清单里没有这个源 → not_found（「插件未安装」），有 → 上游失败
                return params.source === 'core-source'
                    ? failure('source.upstream_failed', '上游 502')
                    : failure('common.not_found', `插件未安装：${String(params.source)}`);
            }
            if (command === 'catalog.topList') {
                return params.source === 'core-source'
                    ? failure('plugin.runtime_error', '插件抛错')
                    : failure('common.not_found', `插件未安装：${String(params.source)}`);
            }
            if (command === 'catalog.search') {
                // 流式搜索用例：用固定 searchId 建搜索，partial/done 由测试自己推（见下面 §9）
                if (params.keyword === STREAM_SEARCH_KEYWORD) {
                    return envelope({searchId: STREAM_SEARCH_ID, sourceCount: 1});
                }
                // **竞态用例**：本地插件几乎瞬时，核心可能在命令返回前就把事件推出来
                if (params.keyword === STREAM_RACE_KEYWORD && fakeDownloadSeed) {
                    host.emit('catalog:search:partial', {
                        searchId: STREAM_SEARCH_ID,
                        source: 'core-source',
                        tracks: [fakeDownloadSeed],
                    });
                    host.emit('catalog:search:done', {
                        searchId: STREAM_SEARCH_ID,
                        items: [
                            {
                                ...fakeDownloadSeed,
                                id: `song:${fakeDownloadSeed.id}`,
                                candidates: [
                                    {source: 'core-source', track: fakeDownloadSeed, qualities: ['standard']},
                                ],
                                sourceCount: 1,
                            },
                        ],
                        sources: ['core-source'],
                        failedSources: [],
                    });
                    return envelope({searchId: STREAM_SEARCH_ID, sourceCount: 1});
                }
                return failure('common.internal', '核心搜索失败（假宿主预设）');
            }
            // 没写到的命令：核心报「未实现」——这正是「预期内失败」的样子
            return failure('common.not_implemented', `未预设：${command}`);
        },
        async (host) => {
            check('fake: 假宿主生效（coreAvailable 应为 true）', coreAvailable());

            /* 桌面端形态的扫描面板（浏览器形态在 LocalView 的渲染里已经覆盖） */
            render('ScanPanel（桌面端形态）', <ScanPanel/>);

            /* 0. mock 只在「没有核心」时才出现：核心在却读失败时，绝不能拿示例数据
               冒充用户的收藏/歌单/本地曲库/下载（那比空列表糟糕得多） */
            check('fake: 核心报错时本地曲库为空而不是 mock 数据', (await libraryService.loadLocal()).length === 0);
            const collectionFallback = await libraryService.loadCollection();
            check(
                'fake: 核心报错时收藏/歌单为空而不是 mock 数据',
                collectionFallback.favorites.length === 0 && collectionFallback.playlists.length === 0,
            );

            /* 1. 插件列表**只有核心那一份**：内置演示源与占位项是前端 mock，
               核心在的时候绝不能被合并进去（否则用户以为装了这些源，点进去什么都没有）。
               注意假宿主是在本文件加载**之后**才装上的，前端注册表里那三个演示源仍在——
               因此这里同时钉住「按注册表列出」与「按核心列出」两条路。 */
            const plugins = await libraryService.loadPlugins();
            const demoIds = ['mock', 'bilibili', 'netease'];
            check(
                'fake: 插件列表只有核心那份（含核心插件、不含内置演示源）',
                plugins.some((plugin) => plugin.id === 'core-source' && !plugin.builtin) &&
                    !plugins.some((plugin) => demoIds.includes(plugin.id)),
                plugins.map((plugin) => plugin.id).join(', '),
            );
            check(
                'fake: 核心在时插件列表不含占位项（qqmusic / kugou）',
                !plugins.some((plugin) => plugin.id === 'qqmusic' || plugin.id === 'kugou'),
            );
            check(
                'fake: 插件列表无重复 id',
                new Set(plugins.map((plugin) => plugin.id)).size === plugins.length,
            );

            /* 1b. **导入插件后不再需要重启**（R87 的 bug）：store 的插件清单是全局唯一一份，
               而 `load()` 有 `loaded` 守卫（启动时已经读过一次）。所以导入/卸载/启停之后
               必须走 `reload()` 强制重读，并把按源路由缓存一起标脏——
               否则界面（插件表格 / 音源筛选 / 播放条音源选择器）会一直停在旧清单上。 */
            await useActions().plugin.reload();
            const beforeImport = store.getState().plugin.list.length;
            fakePlugins.push({
                id: 'freshly-imported',
                name: '刚导入的源',
                version: '1.0.0',
                enabled: true,
                builtin: false,
            });
            await useActions().plugin.reload();
            check(
                'fake: plugin.reload() 立刻读到新导入的插件（不需要重启）',
                store.getState().plugin.list.some((plugin) => plugin.id === 'freshly-imported') &&
                    store.getState().plugin.list.length === beforeImport + 1,
                store.getState().plugin.list.map((plugin) => plugin.id).join(', '),
            );
            check(
                'fake: reload 后按源路由表同步（新源被认作核心源）',
                isCoreSource('freshly-imported'),
            );
            /* 界面的「当前音源」走服务层（AGENTS 第 5 条），且读的是**核心那份清单**：
               前端注册表在桌面上是空的，只读注册表会让设置页误报「还没有安装任何插件」。 */
            check(
                'fake: 当前音源读核心清单（不看前端注册表）',
                catalogService.activeSource(plugins)?.id === 'core-source',
                `active=${catalogService.activeSource(plugins)?.id}`,
            );

            /* 2. 核心认识的源走核心：核心报错如实呈现（R18 的行为），不悄悄退回 mock */
            const tree = await catalogService.fetchTopLists('core-source');
            check(
                'fake: 榜单报错时带上原始错误码',
                tree.groups.length === 0 && tree.error?.code === 'source.upstream_failed',
            );
            const page = await catalogService.fetchTopList('core-source', 'hot', 1);
            check(
                'fake: 榜单内容报错时同样如实带出',
                page.page.items.length === 0 && page.error?.code === 'plugin.runtime_error',
            );

            /* 3. 核心**不认识**的源（内置演示源）根本不问核心：
               以前这里会把 `common.not_found`（插件未安装：mock）当成「源跑挂了」，
               界面上只剩一条故障提示——核心里一个音源都没装是**正常状态**，不是故障。 */
            const demoTree = await catalogService.fetchTopLists('mock');
            check(
                'fake: 演示源不问核心，本地拿得到分类树',
                demoTree.groups.length > 0 && demoTree.error === undefined,
                demoTree.error ? `核心理由 ${demoTree.error.code} 被当成故障` : '无分类树',
            );
            const demoPage = await catalogService.fetchTopList('mock', demoTree.groups[0]?.items[0]?.id ?? '', 1);
            check(
                'fake: 演示源榜单内容也走本地',
                demoPage.page.items.length > 0 && demoPage.error === undefined,
            );

            /* 4. 按源搜索的路由：核心的源绝不能静默变成演示数据 */
            const coreOnly = await catalogService.searchIn('晚风', 'core-source');
            check('fake: 核心源的按源搜索失败时返回空而不是演示数据', coreOnly.length === 0);
            const demoOnly = await catalogService.searchIn('晚风', 'mock');
            check('fake: 演示源的按源搜索照常返回本地结果', demoOnly.length > 0);

            /* 5. **核心在时的诚实空态**（本轮的新规则）：`recommend.home` 报「未实现」
               时必须返回**空 bundle**（画像为空 → 界面显示「多听几首再来」），
               而不是 `src/mock/recommend.mock.ts` 里那批预置曲目——那是别人的假数据。 */
            const emptyBundle = await recommendService.suggest({recent: [], favorites: []});
            check(
                'fake: 核心在时推荐为空 bundle 而不是 mock 预置曲目',
                emptyBundle.tracks.length === 0 &&
                    emptyBundle.albums.length === 0 &&
                    emptyBundle.playlists.length === 0 &&
                    emptyBundle.profile.sampleSize === 0,
                `tracks=${emptyBundle.tracks.length} albums=${emptyBundle.albums.length}`,
            );

            /* 6. 皮肤裁决走完整路径（R24 的修复）：核心标了 active 就用核心那套 */
            await actions.ui.loadSkins();
            check(
                'fake: 启动后采用核心标为 active 的皮肤',
                s().ui.customSkins.some((skin) => skin.id === 'core-skin') &&
                    s().ui.themePresetId === 'core-skin',
            );

            /* 6b. 皮肤导出：**内置预设不问核心**（核心只有用户导入的皮肤，拿 `ocean` 去问只会
               换来一条 `common.not_found 皮肤未安装：ocean` 的误导性告警，R43 在打包版日志里看到），
               用户皮肤才取核心那份原文 */
            skinExportCalls.length = 0;
            const builtinJson = await skinService.exportSkin(themePresets[0]);
            check(
                'fake: 导出内置预设不问核心，照样拿到 JSON',
                skinExportCalls.length === 0 && builtinJson.includes(themePresets[0].id),
                `calls=${skinExportCalls.length} json=${builtinJson.slice(0, 60)}`,
            );
            const userJson = await skinService.exportSkin({...themePresets[0], id: 'user-skin', builtin: false});
            check(
                'fake: 导出用户皮肤取核心原文',
                skinExportCalls.length === 1 && userJson.includes('fromCore'),
                JSON.stringify(skinExportCalls),
            );

            /* 6c. 导出到**文件**：桌面宿主没有下载处理器，必须用核心的 `format:'file'` 落盘，
               再把路径交给 `system.reveal` 定位（R68 用户报的「导出按钮没反应」） */
            skinExportCalls.length = 0;
            const exportedPath = await skinService.exportToFile('user-skin');
            check(
                'fake: 导出到文件用核心 file 格式并带回落盘路径',
                exportedPath === 'F:/data/skins/user-skin.json' &&
                    skinExportCalls.length === 1 &&
                    skinExportCalls[0].format === 'file' &&
                    skinExportCalls[0].id === 'user-skin',
                JSON.stringify({exportedPath, calls: skinExportCalls}),
            );
            revealCalls.length = 0;
            await coreSystem.reveal(exportedPath ?? '');
            check(
                'fake: 导出后能用 system.reveal 在资源管理器里定位该文件',
                revealCalls.includes('F:/data/skins/user-skin.json'),
                JSON.stringify(revealCalls),
            );

            /* 6d. 缓存管理：状态与清理都走核心；清理后界面会重新读一次状态 */
            const cacheStatus = await coreSystem.cacheStatus();
            check(
                'fake: 缓存状态读核心（媒体/歌词/封面分别统计）',
                cacheStatus.ok &&
                    cacheStatus.data.mediaCount === 2 &&
                    cacheStatus.data.catalogCount === 3 &&
                    cacheStatus.data.coversCount === 1 &&
                    cacheStatus.data.limitBytes > 0,
                JSON.stringify(cacheStatus),
            );
            cacheClearCalls.length = 0;
            const cleared = await coreSystem.cacheClear('media');
            check(
                'fake: 清理缓存指定 kind 并带回删除统计',
                cleared.ok &&
                    cacheClearCalls.length === 1 &&
                    cacheClearCalls[0].kind === 'media' &&
                    cleared.data.removedFiles === 2,
                JSON.stringify({calls: cacheClearCalls, cleared}),
            );

            /* 缓存上限：改它是一条独立命令（读用 cacheStatus、写用 cacheConfig），
               越界必须被核心拒绝——界面据此显示错误，而不是以为设置成功 */
            cacheConfigCalls.length = 0;
            const limited = await coreSystem.cacheConfig(2 * 1024 * 1024 * 1024);
            check(
                'fake: 缓存上限走核心并回带新上限',
                limited.ok &&
                    cacheConfigCalls.length === 1 &&
                    cacheConfigCalls[0].limitBytes === 2 * 1024 * 1024 * 1024 &&
                    limited.data.limitBytes === 2 * 1024 * 1024 * 1024,
                JSON.stringify({calls: cacheConfigCalls, limited}),
            );
            const rejected = await coreSystem.cacheConfig(1024);
            check(
                'fake: 越界的缓存上限被核心拒绝（不静默改设置）',
                !rejected.ok && rejected.error.code === 'common.invalid_argument',
                JSON.stringify(rejected),
            );

            /* 6c. 皮肤导入的两条来源（粘贴 JSON / 粘贴本机路径）都要走核心的 `skin.preview` + `skin.install`：
               桌面端没有 Tauri 的 dialog 插件，只靠原生文件选择器会留下一条自动化/受控环境里走不通的路
               （R49 实测：选择器点得开、按钮驱动不了），所以主题市场补了与插件页一致的两种粘贴来源。 */
            skinImportCalls.length = 0;
            const byText = await skinService.importFromText('{"id":"probe-skin","name":"探针皮肤"}');
            check(
                'fake: 粘贴 JSON 导入皮肤走核心（preview + install，来源是 paste）',
                byText.ok &&
                    skinImportCalls.length === 2 &&
                    (skinImportCalls[0].from as {kind?: string}).kind === 'paste',
                JSON.stringify(skinImportCalls.map((call) => call.from)),
            );
            check(
                'fake: 核心回来的皮肤缺展示字段时在服务层补齐（缺 swatches 会崩掉主题市场）',
                Array.isArray(byText.skin?.swatches) &&
                    byText.skin?.swatches.length === 0 &&
                    byText.skin?.description === '' &&
                    byText.skin?.author === 'imported',
                JSON.stringify(byText.skin),
            );

            skinImportCalls.length = 0;
            const byPath = await skinService.importFromPath('C:\\skins\\probe-skin.json');
            check(
                'fake: 按本机路径导入皮肤走核心（来源是 file，路径原样带过去）',
                byPath.ok &&
                    skinImportCalls.length === 2 &&
                    (skinImportCalls[0].from as {kind?: string; path?: string}).kind === 'file' &&
                    (skinImportCalls[0].from as {path?: string}).path === 'C:\\skins\\probe-skin.json',
                JSON.stringify(skinImportCalls.map((call) => call.from)),
            );

            /* 7. 下载：核心拒绝建任务时**必须留下原因**（以前是 `if (!created) return`，
               点了下载什么都不发生）；「重试」对本地兜底项 = 重新向核心建一次 */
            const usedIds = new Set(s().download.tasks.map((task) => task.track.id));
            const dlTrack = [...s().library.local, ...s().collection.favorites, ...s().player.queue].find(
                (track) => !usedIds.has(track.id),
            );
            check('fake: 有可用于下载断言的空闲曲目', !!dlTrack);
            if (dlTrack) {
                actions.download.add(dlTrack);
                await new Promise((resolve) => setTimeout(resolve, 0));
                const refused = s().download.tasks.find((task) => task.track.id === dlTrack.id);
                check(
                    'fake: 核心拒绝建任务时留下带错误码的任务（不是静默无反应）',
                    refused?.status === 'error' && refused.errorCode === 'common.not_found',
                    refused ? `${refused.status}/${refused.errorCode ?? '-'}` : '没有任务',
                );

                if (refused) {
                    actions.download.resume(refused.id);
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    check(
                        'fake: 重试本地失败项会重新向核心建任务（而不是假装在下载）',
                        downloadCreateAttempts === 2 &&
                            s().download.tasks.find((task) => task.track.id === dlTrack.id)?.status === 'error',
                        `建任务次数 ${downloadCreateAttempts}`,
                    );

                    /* 8b. `load()` 不能把本机持有的任务冲掉：核心的 `download.list` 只回它自己的任务，
                       `dl:<track.id>` 这类失败项核心根本不知道。以前 `load` 直接覆盖整个列表，
                       于是「点了下载（核心拒绝）→ 打开下载管理」之后那条失败原因就消失了（R42 实测）。 */
                    await actions.download.load({force: true});
                    check(
                        'fake: 刷新下载列表不会丢掉本机失败任务（否则用户看不到失败原因）',
                        s().download.tasks.some(
                            (task) => task.track.id === dlTrack.id && task.status === 'error',
                        ),
                        JSON.stringify(s().download.tasks.map((task) => `${task.id}:${task.status}`)),
                    );

                    /* 8c. 本地文件不提供「下载」入口：核心对 `local:` 会直接拒绝
                       （`common.invalid_argument` 本地曲目不需要下载），按钮点了必然失败 */
                    check(
                        'fake: 本地曲目不提供下载入口（核心必然拒绝，文件已在本机）',
                        canDownload({source: 'local'}) === false && canDownload({source: 'core-source'}),
                    );

                    /* 8d. **已在队列里的曲目不再给下载入口**（R87）：允许重复提交就会
                       堆出多余任务、把并发槽占满，表现成「点了没反应」。判定用引用精确匹配 +
                       「同源同标题同歌手」兜底（与列表里的下载标记同一套口径）。 */
                    check(
                        'fake: 已入队的曲目判定为「队列中」（引用匹配）',
                        isInDownloadQueue(s().download.tasks, dlTrack),
                    );
                    check(
                        'fake: 已入队的曲目判定为「队列中」（rawId 不同但同源同标题同歌手也认）',
                        isInDownloadQueue(s().download.tasks, {...dlTrack, id: 'another-raw-id'}),
                    );
                    check(
                        'fake: 不在队列里的曲目不误判',
                        !isInDownloadQueue(s().download.tasks, {
                            ...dlTrack,
                            id: 'not-queued',
                            title: '一首还没下载过的歌',
                        }),
                    );
                    check(
                        'queued: 曲目引用归一（已带前缀时不重复拼接）',
                        trackReference({id: 'core-source:9', source: 'core-source'}) === 'core-source:9' &&
                            trackReference({id: '9', source: 'core-source'}) === 'core-source:9',
                    );
                }
            }

            /* 7b. 下载设置真的生效：目录 / 默认音质 / 缺档策略直接进 `download.create`；
               并发上限用「排队占位」实现——第一首没结束时第二首不建任务。 */
            if (fakeTrackSeeds[0]) {
                const base = fakeTrackSeeds[0];
                const makeQueuedTrack = (suffix: string, qualities: TrackQuality[]): Track => {
                    const track = {
                        ...base,
                        id: `ok:${suffix}`,
                        source: 'ok-source',
                        title: `队列曲目 ${suffix}`,
                    };
                    return {
                        ...track,
                        candidates: [{source: 'ok-source', track, qualities}],
                    };
                };

                actions.ui.setDownloadDir('C:\\Downloads\\gently');
                actions.ui.setDownloadQuality('hires');
                actions.ui.setDownloadQualityFallback('lower');
                actions.ui.setDownloadMaxConcurrent(1);

                downloadCreateAttempts = 0;
                downloadCreateCalls.length = 0;

                const queuedA = makeQueuedTrack('a', ['standard', 'high']);
                const queuedB = makeQueuedTrack('b', ['standard', 'high']);
                actions.download.add(queuedA);
                await flushIpc();
                actions.download.add(queuedB);
                await flushIpc();

                const firstCall = downloadCreateCalls[0];
                check(
                    'fake: 下载目录与缺档策略真的进了 download.create',
                    firstCall?.dir === 'C:\\Downloads\\gently' && firstCall?.quality === 'high',
                    JSON.stringify({dir: firstCall?.dir, quality: firstCall?.quality}),
                );
                check(
                    'fake: 并发上限生效（第二首只排队、不超发）',
                    downloadCreateAttempts === 1 &&
                        s().download.tasks.some(
                            (task) => task.track.id === queuedB.id && task.status === 'pending',
                        ),
                    `attempts=${downloadCreateAttempts}`,
                );

                const firstTask = s().download.tasks.find((task) => task.track.id === queuedA.id);
                if (firstTask) {
                    host.emit('download:done', {id: firstTask.id, path: 'C:/tmp/a.mp3', bytes: 1024});
                    await flushIpc();
                    check(
                        'fake: 前一首完成后排队的下一首自动开始',
                        downloadCreateAttempts === 2 &&
                            s().download.tasks.some(
                                (task) =>
                                    task.track.id === queuedB.id && task.id.startsWith('dl-ok-'),
                            ),
                        `attempts=${downloadCreateAttempts}`,
                    );
                }

                // 收尾：恢复默认设置，避免影响后面的断言
                actions.ui.setDownloadDir('');
                actions.ui.setDownloadQuality('high');
                actions.ui.setDownloadQualityFallback('lower');
                actions.ui.setDownloadMaxConcurrent(3);
            }

            /* 8. 事件链路：下载进度/完成/失败都要落到任务上。
               以前只测到「订阅返回一个退订函数」——事件名对不对、载荷映射对不对，全没测。
               R27 的「点号事件名导致所有事件静默丢失」正是从这个缺口溜过去的。 */
            await actions.download.load({force: true});
            const downloadSubscribed = await waitForSubscription(host, 'download:progress');
            check('fake: 下载事件订阅已登记（progress/done/error 三条）', downloadSubscribed);
            const eventTask = s().download.tasks[0];
            check('fake: 有任务可用于事件断言', !!eventTask);
            if (eventTask) {
                host.emit('download:progress', {
                    id: eventTask.id,
                    received: 1024 * 1024,
                    total: 4 * 1024 * 1024,
                    speed: 512 * 1024,
                });
                const progressing = s().download.tasks.find((task) => task.id === eventTask.id);
                check(
                    'fake: 进度事件把任务标成下载中并换算进度',
                    progressing?.status === 'downloading' && Math.abs((progressing?.progress ?? 0) - 0.25) < 0.01,
                    `${progressing?.status}/${progressing?.progress}`,
                );

                host.emit('download:done', {id: eventTask.id, path: 'C:/tmp/gently-test.mp3', bytes: 4 * 1024 * 1024});
                const finished = s().download.tasks.find((task) => task.id === eventTask.id);
                check(
                    'fake: 完成事件写入落盘路径与 100%',
                    finished?.status === 'done' && finished.path === 'C:/tmp/gently-test.mp3',
                    `${finished?.status}/${finished.path ?? '-'}`,
                );

                host.emit('download:error', {id: eventTask.id, code: 'media.blocked_address', message: '内网地址被拒'});
                const broken = s().download.tasks.find((task) => task.id === eventTask.id);
                check(
                    'fake: 失败事件留下错误码（界面按码走 i18n）',
                    broken?.status === 'error' && broken.errorCode === 'media.blocked_address',
                    `${broken?.status}/${broken?.errorCode ?? '-'}`,
                );
            }

            /* 9. 流式搜索：partial 逐源到达、done 收敛 Promise——
               这条链路的唯一纽带就是**事件名必须完全一致**（R27 的 bug 就死在这里）。 */
            const streamTrack = s().library.local[0] ?? s().collection.favorites[0];
            check('fake: 有曲目可用于流式搜索断言', !!streamTrack);
            if (streamTrack) {
                let partials = 0;
                const streaming = coreSearch(STREAM_SEARCH_KEYWORD, {
                    timeoutMs: 4000,
                    handlers: {
                        onPartial: () => {
                            partials += 1;
                        },
                    },
                });
                const subscribed =
                    (await waitForSubscription(host, 'catalog:search:partial')) &&
                    (await waitForSubscription(host, 'catalog:search:done'));
                check('fake: 订阅了流式搜索的 partial 与 done', subscribed);

                host.emit('catalog:search:partial', {
                    searchId: STREAM_SEARCH_ID,
                    source: 'core-source',
                    tracks: [streamTrack],
                });
                host.emit('catalog:search:done', {
                    searchId: STREAM_SEARCH_ID,
                    items: [
                        {
                            ...streamTrack,
                            id: `song:${streamTrack.id}`,
                            candidates: [{source: streamTrack.source, track: streamTrack, qualities: ['standard']}],
                            sourceCount: 1,
                        },
                    ],
                    sources: ['core-source'],
                    failedSources: [],
                });
                const merged = await streaming;
                check(
                    'fake: done 事件兑现搜索 Promise（合并结果原样带出）',
                    merged?.items.length === 1 && merged.sources[0] === 'core-source',
                    merged ? `items=${merged.items.length}` : 'null',
                );
                check('fake: partial 逐源到达触发 onPartial', partials === 1, `partials=${partials}`);
            }

            /* 10. 前端订阅过的事件名必须都是契约里那几个，且字符集合法
               （假宿主按 Tauri 的规则拒绝了不合法名字，这里再断言一次覆盖面） */
            const contractEvents = new Set<string>(Object.values(CORE_EVENTS));
            check(
                'fake: 前端只订阅契约内且传输合法的事件名',
                host.invalidEvents.length === 0 &&
                    host.subscribedEvents.every((event) => contractEvents.has(event)),
                host.invalidEvents.length > 0
                    ? `非法事件名 ${host.invalidEvents.join(', ')}`
                    : host.subscribedEvents.filter((event) => !contractEvents.has(event)).join(', '),
            );

            /* 11. 本地扫描：这是**唯一**的入库入口，走完整链路
               （命令 + `library:scan.progress` 事件 + 强制重读列表） */
            const scanPromise = actions.library.scan({dirs: ['C:/path/to/music']});
            const scanSubscribed = await waitForSubscription(host, 'library:scan:progress');
            check('fake: 扫描进行中订阅了进度事件', scanSubscribed && s().library.scanning);
            host.emit('library:scan:progress', {dir: 'C:/path/to/music', found: 5, percent: 40});
            check(
                'fake: 扫描进度写进 state（目录 / 已发现 / 百分比）',
                s().library.scanProgress?.dir === 'C:/path/to/music' &&
                    s().library.scanProgress?.found === 5 &&
                    s().library.scanProgress?.percent === 40,
                JSON.stringify(s().library.scanProgress),
            );
            await scanPromise;

            const libraryAfterScan = s().library;
            check(
                'fake: 扫描结束后清空进度（不再显示进行中）',
                libraryAfterScan.scanProgress === null && libraryAfterScan.scanning === false,
                JSON.stringify(libraryAfterScan.scanProgress),
            );
            check(
                'fake: 扫描结果留下统计（新增/更新/移除/跳过）',
                libraryAfterScan.scanSummary?.added === 3 &&
                    libraryAfterScan.scanSummary?.removed === 1 &&
                    libraryAfterScan.scanSummary?.skipped === 7,
                JSON.stringify(libraryAfterScan.scanSummary),
            );
            /* 非音频文件数（R53）：`scanned=0` 与「目录是空的」必须能分辨——
               用户的 `C:\path\to\music` 里只有一个 `.m4s`，旧版界面只能显示「还没有本地音乐」 */
            check(
                'fake: 扫描统计带上非音频文件数（不再把「有文件但都不是音频」显示成空目录）',
                libraryAfterScan.scanSummary?.ignored === 2,
                JSON.stringify(libraryAfterScan.scanSummary),
            );
            check('fake: 扫描结束后不再显示进行中', libraryAfterScan.scanning === false);

            /* 空输入不发请求；扫描失败把错误留下（界面按错误码说明原因，不静默） */
            await actions.library.scan({dirs: ['   ']});
            check('fake: 空目录不发起扫描', s().library.scanError === null && s().library.scanning === false);

            await actions.library.scan({dirs: ['D:/nope']});
            check(
                'fake: 扫描失败时留下错误码而不是静默',
                s().library.scanError?.code === 'library.scan_failed' && s().library.scanning === false,
                s().library.scanError?.code ?? '没有错误',
            );

            /* 12. 源侧推荐按源路由：核心里有源 → 走 `catalog.recommend`，且带的是核心的源 id */
            await actions.recommend.loadSource(true);
            check(
                'fake: 源侧推荐走核心并带上核心的源',
                recommendCalls.length === 1 &&
                    recommendCalls[0].source === 'core-source' &&
                    s().recommend.sourceId === 'core-source' &&
                    s().recommend.sourceTracks.length === 1,
                JSON.stringify({calls: recommendCalls, sourceId: s().recommend.sourceId}),
            );

            /* 13. 「不感兴趣」→ 核心收到 skip + progress 0（画像下次打分就会压低这类标签） */
            const dislikeTarget = s().recommend.sourceTracks[0];
            check('fake: 有可点「不感兴趣」的源侧推荐', !!dislikeTarget);
            if (dislikeTarget) {
                feedbackCalls.length = 0;
                actions.recommend.dislike(dislikeTarget);
                await new Promise((resolve) => setTimeout(resolve, 0));
                check(
                    'fake: 「不感兴趣」上报 skip 负反馈（progress 0）',
                    feedbackCalls.length === 1 &&
                        feedbackCalls[0].action === 'skip' &&
                        feedbackCalls[0].progress === 0,
                    JSON.stringify(feedbackCalls),
                );
                check('fake: 「不感兴趣」立刻从列表移除', s().recommend.sourceTracks.length === 0);
            }

            /* 14. 播放结算 → 推荐弱信号：切歌时按进度报 skip / complete
               （核心的画像只消费次数与时间，不报这两条，「听 5 秒就切」与「完整听完」没区别） */
            const [first, second] = [fakeTrackSeeds[0], fakeTrackSeeds[1]];
            check('fake: 有曲目可用于播放反馈断言', !!first && !!second);
            if (first && second) {
                feedbackCalls.length = 0;
                actions.player.play(first, [first, second]);
                actions.player.setProgress(5, 100); // 听 5%
                actions.player.play(second, [first, second]);
                await new Promise((resolve) => setTimeout(resolve, 0));
                check(
                    'fake: 听到 5% 就切走 → 报 skip（带真实进度）',
                    feedbackCalls.some(
                        (call) =>
                            call.action === 'skip' &&
                            typeof call.progress === 'number' &&
                            Math.abs(Number(call.progress) - 0.05) < 0.001,
                    ),
                    JSON.stringify(feedbackCalls),
                );

                feedbackCalls.length = 0;
                actions.player.play(first, [first, second]);
                actions.player.setProgress(100, 100); // 听完
                actions.player.play(second, [first, second]);
                await new Promise((resolve) => setTimeout(resolve, 0));
                check(
                    'fake: 播完 → 报 complete（progress 1）',
                    feedbackCalls.some((call) => call.action === 'complete' && call.progress === 1),
                    JSON.stringify(feedbackCalls),
                );
            }

            /* 15. 暂停**不算**倾向：不该产生任何反馈（去接个电话不该压低这首歌的权重） */
            if (first) {
                actions.player.play(first, [first]);
                /* 先等上一次会话的结算落地并清空，只看暂停本身 */
                await flushIpc();
                feedbackCalls.length = 0;
                actions.player.setProgress(10, 100);
                actions.player.toggle(); // 暂停
                await flushIpc();
                check(
                    'fake: 暂停不产生推荐反馈',
                    feedbackCalls.length === 0,
                    `count=${feedbackCalls.length} first=${first?.id} second=${second?.id} current=${s().player.current?.id} playing=${s().player.playing}`,
                );
            }
            /* 16. 曲目详情（`catalog.track`）：列表快照缺封面时，播放时问一次源补上 */
            if (first) {
                const coreTrack = {...first, id: 'core-source:1', source: 'core-source', artwork: undefined};
                detailCalls.length = 0;
                actions.player.play(coreTrack, [coreTrack]);
                await flushIpc();
                check(
                    'fake: 播放核心源的曲目会问一次源侧详情（并带 source:trackId 引用）',
                    detailCalls.length === 1 && detailCalls[0].ref === 'core-source:1',
                    JSON.stringify(detailCalls),
                );
                check(
                    'fake: 详情里的封面写进 player.detail（界面用它渲染封面）',
                    s().player.detail?.artwork === 'https://example.com/detail-cover.jpg',
                    String(s().player.detail?.artwork),
                );

                /* 演示源（核心不认识）不该问核心；切歌后也不能留着上一首的详情 */
                detailCalls.length = 0;
                actions.player.play(first, [first]);
                await flushIpc();
                check(
                    'fake: 演示源曲目不问核心，且切歌后清掉上一首的详情',
                    detailCalls.length === 0 && s().player.detail === null,
                    `calls=${detailCalls.length} detail=${s().player.detail?.id ?? 'null'}`,
                );
            }

            /* 16b. 歌词：只有**核心认识的插件源**才值得问核心。本地文件（`local`）与内置演示源
               都没有插件，问了只会拿到 `not_found`，还在日志里留下误导人的「插件未安装：local」
               ——打包版实测时真的出现过这条告警。 */
            if (first) {
                lyricsCalls.length = 0;
                const coreLyricTrack = {...first, id: 'core-source:2', source: 'core-source'};
                actions.player.play(coreLyricTrack, [coreLyricTrack]);
                await flushIpc();
                check(
                    'fake: 核心源的曲目会问一次歌词（`catalog.lyrics`）',
                    lyricsCalls.length === 1,
                    JSON.stringify(lyricsCalls),
                );

                lyricsCalls.length = 0;
                const localLyricTrack = {...first, id: 'local:lyrics-probe', source: 'local'};
                actions.player.play(localLyricTrack, [localLyricTrack]);
                await flushIpc();
                check(
                    'fake: 本地曲目不问核心要歌词（没有插件，问了只是噪声）',
                    lyricsCalls.length === 0,
                    `calls=${lyricsCalls.length}`,
                );

                /* 歌词搜索：走核心命令，结果带回来源名称与条目信息（用户据此挑一份） */
                lyricSearchCalls.length = 0;
                const outcome = await catalogService.searchLyrics('测试歌词');
                check(
                    'fake: 歌词搜索走核心并带回来源与候选曲目',
                    lyricSearchCalls.length === 1 &&
                        lyricSearchCalls[0].query === '测试歌词' &&
                        outcome.data?.items.length === 1 &&
                        outcome.data.items[0].sourceName === '核心音源' &&
                        outcome.data.items[0].track.id === fakeDownloadSeed?.id,
                    JSON.stringify({calls: lyricSearchCalls, outcome}),
                );

                /* 源收藏：核心命令 `catalog.favorites` + 分页形状 + 「该源没有收藏夹」的错误码 */
                favoritesCalls.length = 0;
                const firstPage = await catalogService.fetchFavoritesFrom('core-source');
                check(
                    'fake: 源收藏走核心并带回分页信息',
                    favoritesCalls.length === 1 &&
                        favoritesCalls[0].source === 'core-source' &&
                        firstPage?.items.length === 1 &&
                        firstPage.hasMore === true &&
                        firstPage.nextPage === 2,
                    JSON.stringify({calls: favoritesCalls, firstPage}),
                );

                const secondPage = await catalogService.fetchFavoritesFrom('core-source', 2);
                check(
                    'fake: 源收藏翻页把页码交给核心，且末页没有下一页',
                    favoritesCalls.length === 2 &&
                        favoritesCalls[1].page === 2 &&
                        secondPage?.hasMore === false &&
                        secondPage.nextPage === null,
                    JSON.stringify({calls: favoritesCalls, secondPage}),
                );

                const noCapability = await catalogService.fetchFavoritesFrom('no-favorites-source');
                check(
                    'fake: 源不支持收藏夹时如实带出 not_implemented（不是空列表）',
                    noCapability?.error?.code === 'common.not_implemented' && noCapability.items.length === 0,
                    JSON.stringify(noCapability),
                );

                /* 收藏夹选择（「不同第三方不同策略」）：先列出来，选中后把 id 交给核心 */
                favoriteCollectionCalls.length = 0;
                const collectionList = await catalogService.fetchFavoriteCollections('core-source');
                check(
                    'fake: 源的可选收藏夹来自核心（含数量）',
                    favoriteCollectionCalls.length === 1 &&
                        collectionList.length === 2 &&
                        collectionList[0].id === 'default' &&
                        collectionList[0].count === 12,
                    JSON.stringify({calls: favoriteCollectionCalls, collectionList}),
                );

                favoritesCalls.length = 0;
                const scopedPage = await catalogService.fetchFavoritesFrom('core-source', 1, 'fav-anime');
                check(
                    'fake: 选中收藏夹时把 collectionId 交给核心',
                    favoritesCalls.length === 1 &&
                        favoritesCalls[0].collectionId === 'fav-anime' &&
                        scopedPage?.items.length === 1,
                    JSON.stringify({calls: favoritesCalls, scopedPage}),
                );

                const noCollections = await catalogService.fetchFavoriteCollections('no-favorites-source');
                check(
                    'fake: 只有一份默认收藏的源返回空收藏夹列表（不报错）',
                    noCollections.length === 0,
                );
            }

            /* 16c. 「新建歌单并加入当前曲目」必须**一次写成**：桌面端歌单 id 由核心分配，
               拿本地占位 id 去补写只会得到 `common.not_found`——R40 在打包版上实测到
               「抽屉提示已加入、侧边栏歌单计数是 0、库里 playlist_tracks 也是 0」。 */
            if (first) {
                savePlaylistCalls.length = 0;
                const seeded = {...first, id: 'local:playlist-seed', source: 'local'};
                const created = actions.collection.createPlaylist('冒烟歌单', [seeded]);
                await flushIpc();
                check(
                    'fake: 新建歌单只写一次，且把初值曲目一起交给核心',
                    savePlaylistCalls.length === 1 &&
                        !('id' in savePlaylistCalls[0]) &&
                        ((savePlaylistCalls[0].tracks ?? []) as unknown[]).length === 1,
                    JSON.stringify(savePlaylistCalls),
                );
                const playlist = s().collection.playlists.find((item) => item.id === 'pl-core-1');
                check(
                    'fake: 核心确认后占位 id 换成核心 id，曲目没丢',
                    !!playlist && playlist.id !== created.id && playlist.tracks.length === 1,
                    JSON.stringify(s().collection.playlists),
                );
                actions.collection.removePlaylist('pl-core-1');
                await flushIpc();
            }

            /* 19. 队列最后一首播完也要**结算**：历史（`playback.report`）与推荐正反馈
               （`recommend.feedback complete`）都不能丢——真实应用里播完一首 3 秒的本地曲目，
               日志里一条都没有才发现（R35 修）。 */
            if (fakeTrackSeeds[0]) {
                const only = {...fakeTrackSeeds[0], id: 'local:solo', source: 'local'};
                reportCalls.length = 0;
                feedbackCalls.length = 0;
                actions.player.play(only, [only]);
                await flushIpc();
                actions.player.setProgress(3, 3); // 播到末尾
                actions.player.next(); // 音频引擎的 ended → next()，队列里没有下一首
                await flushIpc();
                check(
                    'fake: 最后一首播完会结算历史与推荐正反馈',
                    reportCalls.length >= 1 &&
                        feedbackCalls.some((call) => call.action === 'complete') &&
                        s().player.playing === false,
                    `report=${reportCalls.length} feedback=${JSON.stringify(feedbackCalls.map((c) => c.action))} playing=${s().player.playing}`,
                );
            }

            /* 18. 本地文件必须交给核心播放（`local:` 是核心自带的伪源）。               R29 的按源路由把它当成「前端源」，于是本地音乐永远退回静音时钟——
               真实应用里点播放没有 `playback.resolve`、也没有回环代理连接才发现（R34 修）。 */
            if (fakeTrackSeeds[0]) {
                const localTrack = {
                    ...fakeTrackSeeds[0],
                    id: `local:${fakeTrackSeeds[0].id}`,
                    source: 'local',
                };
                resolveCalls.length = 0;
                await catalogService.resolveUrl(localTrack, 'standard');
                check(
                    'fake: 本地文件交给核心解析播放地址（local 是核心伪源）',
                    resolveCalls.length === 1 && String(resolveCalls[0].ref).startsWith('local:'),
                    JSON.stringify(resolveCalls),
                );

                resolveCalls.length = 0;
                const demoTrack = {...localTrack, id: 'demo:1', source: 'mock'};
                await catalogService.resolveUrl(demoTrack, 'standard');
                check(
                    'fake: 内置演示源不走核心（避免无意义往返）',
                    resolveCalls.length === 0,
                    JSON.stringify(resolveCalls),
                );
            }

            /* 16b. 「界面在播、实际没声音」：解析全失败必须**停表并给出原因**，不能假装在播。
               以前失败只把 `playable` 置 false，`playing` 还是 true、回退时钟继续走进度——
               用户看到的是「播放中」却完全无声，也没有任何提示。 */
            {
                const probeTrack = {
                    id: 'local:71',
                    source: 'local',
                    title: '两个源的探针曲目',
                    artist: '探针',
                    album: '',
                    durationSec: 120,
                };
                /* 两个候选源都必须是「核心认识」的：`local` 是核心伪源，`core-source` 来自 plugin.list */
                const grouped = {
                    ...probeTrack,
                    candidates: [
                        {source: 'local', track: {...probeTrack}, qualities: ['standard']},
                        {source: 'core-source', track: {...probeTrack, source: 'core-source'}, qualities: ['standard']},
                    ],
                } as unknown as Track;

                /* 两个源都解析不到 → 停播 + 说明原因 */
                resolveFailFor = ['local', 'core-source'];
                actions.player.play(grouped, [grouped]);
                await new Promise((resolve) => setTimeout(resolve, 80));
                check(
                    'store: 所有音源都解析不到时停表并给出原因（不再假装在播）',
                    s().player.playing === false &&
                        s().player.playbackError?.kind === 'noSource' &&
                        s().player.playbackError?.failedSources.length === 2,
                    JSON.stringify({playing: s().player.playing, err: s().player.playbackError}),
                );

                /* 原地重试：只剩一个源能放 → 应该自动用它继续播，且清掉失败标记 */
                resolveFailFor = ['core-source'];
                actions.player.retryPlayback();
                await new Promise((resolve) => setTimeout(resolve, 80));
                check(
                    'store: 重试播放会重新解析并用还能放的源继续',
                    s().player.playing === true &&
                        s().player.activeSource === 'local' &&
                        s().player.playbackError === null,
                    JSON.stringify({playing: s().player.playing, source: s().player.activeSource, err: s().player.playbackError}),
                );

                /* 播放中媒体元素报错：先换源——另一个源还能放就继续，不许变成「静音播放」 */
                resolveFailFor = ['local', 'core-source'];
                actions.player.markUnplayable('code 4');
                await new Promise((resolve) => setTimeout(resolve, 80));
                check(
                    'store: 媒体报错时全部候选都试过才停播（并带上错误说明）',
                    s().player.playing === false &&
                        s().player.playbackError?.kind === 'media' &&
                        s().player.playbackError?.detail === 'code 4',
                    JSON.stringify({playing: s().player.playing, err: s().player.playbackError}),
                );

                resolveFailFor = [];
                actions.player.retryPlayback();
                await new Promise((resolve) => setTimeout(resolve, 80));
                check(
                    'store: 重试成功后失败提示消失',
                    s().player.playing === true && s().player.playbackError === null,
                    JSON.stringify({playing: s().player.playing, err: s().player.playbackError}),
                );
                actions.player.stop();
            }

            /* **上游回的到底是不是音频**（R135 / R110 的遗留）：媒体报错后问一句核心
               （`playback.diagnose`），是「错误页冒充音频」就把原因换成更具体的说法。
               这条必须真的走 store：界面上的文案是 store 里那个 `kind` 决定的。 */
            {
                const probeTrack = {
                    id: 'local:99',
                    source: 'local',
                    title: '错误页探针',
                    artist: '探针',
                    album: '',
                    durationSec: 120,
                } as unknown as Track;

                resolveFailFor = [];
                diagnoseVerdict = {
                    reference: 'local:99',
                    verdict: 'notAudio',
                    status: 200,
                    upstreamType: 'text/html; charset=utf-8',
                    atMs: 1,
                };
                diagnoseCalls.length = 0;
                actions.player.play(probeTrack, [probeTrack]);
                await new Promise((resolve) => setTimeout(resolve, 80));

                /* 第一次报错：换源 / 重解析的额度还在，这里直接把它耗尽，
                   第二次报错才会落到「停表 + 说明原因」那条路上 */
                actions.player.markUnplayable('code 4');
                await new Promise((resolve) => setTimeout(resolve, 80));
                actions.player.markUnplayable('code 4');
                await new Promise((resolve) => setTimeout(resolve, 120));

                check(
                    'store: 上游回的不是音频 → 原因换成 notAudio（不是笼统的媒体失败）',
                    s().player.playing === false && s().player.playbackError?.kind === 'notAudio',
                    JSON.stringify({playing: s().player.playing, err: s().player.playbackError}),
                );
                check(
                    'store: 判定按当前源问核心（`source:rawId`）',
                    diagnoseCalls.some((params) => params.ref === 'local:99'),
                    JSON.stringify(diagnoseCalls),
                );

                /* 默认（核心没看到响应）时不许改口：仍然说「音频加载失败」 */
                diagnoseVerdict = null;
                diagnoseCalls.length = 0;
                actions.player.play(probeTrack, [probeTrack]);
                await new Promise((resolve) => setTimeout(resolve, 80));
                actions.player.markUnplayable('code 4');
                await new Promise((resolve) => setTimeout(resolve, 80));
                actions.player.markUnplayable('code 4');
                await new Promise((resolve) => setTimeout(resolve, 120));
                check(
                    'store: 没有上游判定时保持媒体失败（不编原因）',
                    s().player.playbackError?.kind === 'media' &&
                        diagnoseCalls.some((params) => params.ref === 'local:99'),
                    JSON.stringify({err: s().player.playbackError, calls: diagnoseCalls.length}),
                );
                actions.player.stop();
            }

            /* **休眠回来接着播**（R87）：媒体元素报错时先给同一批源一次重新解析的机会
               ——回环代理的流地址只有 30 分钟 TTL、上游直链更短，旧的地址必然失效。
               用户没有做任何操作，所以必须**保留进度**继续播，而不是停下等他重播。 */
            {
                const sleepTrack = {
                    id: 'local:73',
                    source: 'local',
                    title: '休眠恢复探针',
                    artist: '探针',
                    album: '',
                    durationSec: 180,
                } as unknown as Track;

                resolveFailFor = [];
                actions.player.play(sleepTrack, [sleepTrack]);
                await new Promise((resolve) => setTimeout(resolve, 80));
                actions.player.setProgress(42, 180);

                /* 电脑睡了一觉回来：媒体元素报错，但核心还能给出（新的）可播地址 */
                actions.player.markUnplayable('code 3');
                await new Promise((resolve) => setTimeout(resolve, 80));
                check(
                    'store: 休眠回来媒体报错会先自动重新解析并接着播（进度不丢）',
                    s().player.playing === true &&
                        s().player.playbackError === null &&
                        s().player.audioUrl !== null &&
                        s().player.elapsed === 42,
                    JSON.stringify({
                        playing: s().player.playing,
                        elapsed: s().player.elapsed,
                        err: s().player.playbackError,
                    }),
                );

                /* 同一次播放里第二次报错：自动重解析的额度只有一次，不再无限重试 */
                resolveFailFor = ['local'];
                actions.player.markUnplayable('code 4');
                await new Promise((resolve) => setTimeout(resolve, 80));
                check(
                    'store: 自动重解析也只给一次（再坏就如实停播，不做无限重试）',
                    s().player.playing === false && s().player.playbackError?.kind === 'media',
                    JSON.stringify({playing: s().player.playing, err: s().player.playbackError}),
                );
                resolveFailFor = [];
                actions.player.stop();
            }

            /* 播放失败时播放条要**说出来**：一个「无法播放 · 重试」的按钮，点它重新解析 */
            {
                const failTrack = {
                    id: 'local:72',
                    source: 'local',
                    title: '播不出来的曲目',
                    artist: '探针',
                    album: '',
                    durationSec: 60,
                } as unknown as Track;
                resolveFailFor = ['local'];
                actions.player.play(failTrack, [failTrack]);
                await new Promise((resolve) => setTimeout(resolve, 80));
                const barHtml = renderToString(
                    <MemoryRouter>
                        <ThemeProvider>
                            <PlayerBar/>
                        </ThemeProvider>
                    </MemoryRouter>,
                );
                check(
                    'player-bar: 播放失败时显示「无法播放」「重试」与「换源」',
                    barHtml.includes(i18n.getFixedT('zh')('player.playbackFailed')) &&
                        barHtml.includes(i18n.getFixedT('zh')('player.retry')) &&
                        barHtml.includes(i18n.getFixedT('zh')('player.findSource')) &&
                        /* 只有本地候选时给更可行动的原因（文件被移动/删除/编码不支持） */
                        barHtml.includes(i18n.getFixedT('zh')('player.failureLocalMissing')),
                    barHtml.slice(0, 200),
                );
                actions.player.stop();
                resolveFailFor = [];
            }

            /* 17. 搜索竞态：核心在 `catalog.search` 返回**之前**就推完事件（本地插件几乎瞬时）。
               修前前端是「先发命令、再订阅」，这段窗口的事件全丢 → 界面卡在「加载中」直到 20s 超时。
               真实应用里就是这么暴露的（装了个瞬时返回的本地插件，搜索永远 0 条）。 */
            const raced = await coreSearch(STREAM_RACE_KEYWORD, {timeoutMs: 2000});
            check(
                'fake: 命令返回前到达的事件也能兑现搜索（先订阅再发命令）',
                raced?.items.length === 1 && raced.sources[0] === 'core-source',
                raced ? `items=${raced.items.length}` : 'null（事件丢了，只能等超时）',
            );
        },
    );
    check('fake: 撤离假宿主后回到浏览器模式', !coreAvailable());
    check('fake: 撤离后门面重新返回 null', (await coreLoadPlaylists()) === null);

    /* 第三方授权（假宿主 = 桌面端分支）：命令名与参数对不对、授权地址是否真的交给
       系统浏览器、取消是否收尾、事件能否刷新界面。 */
    {
        const calls: {command: string; params: Record<string, unknown>}[] = [];
        const opened: string[] = [];
        const STATUS = {
            pluginId: 'auth-source',
            declared: true,
            authorized: false,
            expiresAt: null,
            scopes: [],
            declaredScopes: ['fav'],
            pending: false,
            backend: 'windows-credential-manager',
        };
        await withFakeCore(
            (command, params) => {
                calls.push({command, params});
                if (command === 'plugin:opener|open_url') {
                    opened.push(String((params as {url?: string}).url ?? ''));
                    return envelope(null);
                }
                switch (command) {
                    case 'auth.status':
                        return envelope(STATUS);
                    case 'auth.begin':
                        return envelope({
                            pluginId: 'auth-source',
                            authorizeUrl:
                                'https://id.example.com/authorize?response_type=code&client_id=demo&code_challenge_method=S256',
                            redirectUri: 'http://127.0.0.1:51234/callback',
                            state: 'a'.repeat(32),
                            expiresAt: Date.now() + 180_000,
                        });
                    case 'auth.cancel':
                    case 'auth.signOut':
                        return envelope(null);
                    default:
                        return failure('common.not_found', `未预置：${command}`);
                }
            },
            async (host) => {
                const status = await oauthStatus('auth-source');
                check(
                    'fake: 授权状态走核心（已声明 + 未授权 + 凭据库落点）',
                    status?.declared === true &&
                        status.authorized === false &&
                        status.backend === 'windows-credential-manager' &&
                        calls.some((call) => call.command === 'auth.status' && call.params.pluginId === 'auth-source'),
                    JSON.stringify(status),
                );

                const begin = await oauthBegin('auth-source');
                check(
                    'fake: 发起授权把插件声明的地址交给系统浏览器',
                    begin.ok &&
                        opened.length === 1 &&
                        opened[0].startsWith('https://id.example.com/authorize') &&
                        calls.some((call) => call.command === 'auth.begin'),
                    begin.ok ? `opened=${opened.join(',')}` : begin.error.code,
                );

                const cancelled = await oauthCancel('auth-source');
                check(
                    'fake: 取消授权走核心',
                    cancelled.ok && calls.some((call) => call.command === 'auth.cancel'),
                );

                const signedOut = await oauthSignOut('auth-source');
                check(
                    'fake: 退出登录走核心',
                    signedOut.ok && calls.some((call) => call.command === 'auth.signOut'),
                );

                // 事件链路：回调线程换到令牌 → 界面应收到 `auth:changed`
                let received: {pluginId: string; authorized: boolean} | null = null;
                const unlisten = await oauthListen((payload) => {
                    received = payload;
                });
                host.emit('auth:changed', {pluginId: 'auth-source', authorized: true, expiresAt: 1_800_000_000_000});
                await new Promise((resolve) => setTimeout(resolve, 20));
                unlisten();
                check(
                    'fake: auth:changed 事件能刷新授权状态',
                    received !== null && (received as {authorized: boolean}).authorized === true,
                    JSON.stringify(received),
                );
            },
        );
    }

    /* 路由表与核心不一致时的**兜底**：核心说「这个源不存在」不算故障。
       真实场景：路由表还没刷新（用户直接进搜索页）、或插件刚被卸载。
       此时按「核心不认识」处理，退回本地实现，而不是把 not_found 当成源故障。 */
    await withFakeCore(
        (command) => {
            if (command === 'plugin.list') {
                // 故意宣称核心里有 `mock`：路由会先把请求发给核心
                return envelope([
                    {id: 'mock', name: '核心也说有 mock', version: '1.0.0', enabled: true, builtin: false},
                ]);
            }
            return failure('common.not_found', `插件未安装：${command}`);
        },
        async () => {
            const stale = await catalogService.fetchTopLists('mock');
            check(
                'fake: 核心回 not_found 时退回本地实现而不是报故障',
                stale.groups.length > 0 && stale.error === undefined,
                stale.error ? `not_found 被当成故障（${stale.error.code}）` : '没有分类树',
            );
        },
    );

    /* **快速切换 tab 时标签与内容必须一致**（R87）：`selectItem` 现在带请求代号，
       先前那个分类的响应**晚到**也不能覆盖后点的分类内容。用可控延迟的假宿主
       把「旧请求后到」稳定复现出来（真实网络下这就是用户报的错位）。 */
    {
        const raceTrack = (id: string): Track => ({
            id,
            title: id,
            artist: '探针',
            album: '',
            duration: '03:00',
            durationSec: 180,
            source: 'core-source',
            gradient: 'linear-gradient(#222, #444)',
            tags: [],
        });

        await withFakeCore(
            (command, params) => {
                if (command === 'plugin.list') {
                    return envelope([
                        {id: 'core-source', name: '核心音源', version: '9.0.0', enabled: true, builtin: false},
                    ]);
                }
                if (command === 'catalog.topLists') {
                    return envelope([
                        {
                            id: 'race-group',
                            title: '竞态',
                            items: [
                                {id: 'race-a', title: 'A 分类'},
                                {id: 'race-slow', title: '慢分类'},
                                {id: 'race-fast', title: '快分类'},
                            ],
                        },
                    ]);
                }
                if (command === 'catalog.topList') {
                    const item = String((params as {id?: unknown}).id ?? '');
                    const payload = envelope({items: [raceTrack(`${item}-track`)], hasMore: false});
                    // 「慢分类」迟 90ms 回来：先点的那个请求反而后到，正是错位的触发条件
                    return item === 'race-slow'
                        ? new Promise((resolve) => setTimeout(() => resolve(payload), 90))
                        : payload;
                }
                return failure('common.not_implemented', `未预设：${command}`);
            },
            async () => {
                await actions.ranking.load();
                check(
                    'fake: 榜单竞态用例初始选中第一个分类',
                    s().ranking.selectedId === 'race-a',
                    String(s().ranking.selectedId),
                );

                const slow = actions.ranking.selectItem('race-slow');
                const fast = actions.ranking.selectItem('race-fast');
                await fast;
                await new Promise((resolve) => setTimeout(resolve, 20));
                check(
                    'fake: 标签与内容先跟随最后一次点击',
                    s().ranking.selectedId === 'race-fast' && s().ranking.rows[0]?.id === 'race-fast-track',
                    JSON.stringify({selected: s().ranking.selectedId, first: s().ranking.rows[0]?.id}),
                );

                await slow;
                await new Promise((resolve) => setTimeout(resolve, 20));
                check(
                    'fake: 旧分类的迟到响应被丢弃（标签与内容不会错位）',
                    s().ranking.selectedId === 'race-fast' && s().ranking.rows[0]?.id === 'race-fast-track',
                    JSON.stringify({selected: s().ranking.selectedId, first: s().ranking.rows[0]?.id}),
                );
            },
        );
    }

    // 假宿主期间改过主题选择，恢复到默认以免影响后面的断言
    actions.ui.setThemePreset(DEFAULT_PRESET_ID);

    console.log(notes.join('\n'));
    if (failures.length > 0) {
        console.error(`\n冒烟测试失败 ${failures.length} 项：`);
        failures.forEach((f) => console.error(` - ${f}`));
        process.exit(1);
    }
    console.log(`\n冒烟测试通过：${notes.length} 项全部成功。`);
}

main().catch((err) => {
    console.error('冒烟测试异常终止：', err);
    process.exit(1);
});










