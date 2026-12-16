import {appConfig} from '../../config/app.config';
import {skinService, themeAssetService} from '../../services';
import {activeUserSkinId, normalizeLayerOverrides, resolveActivePreset} from '../../theme';
import {themeConfig} from '../../theme/tokens';
import {DEFAULT_PRESET_ID, normalizeCustomSkins, themePresets} from '../../theme/presets';
import {
    backgroundPresetFingerprint,
    createBackgroundPreset,
    defaultBackgroundSettings,
    normalizeBackgroundOptions,
    normalizeBackgroundSettings,
} from '../../utils/backgroundSettings';
import type {PersistedUi} from '../persist';
import type {UiActions, UiState, StoreCtx} from '../types';
import {normalizeMobileHomePath} from '../../config/mobileNav';

/**
 * UI 切片：主题、侧边栏折叠、全局搜索词、音源展示偏好。
 * 主题与音源偏好的实际解析由 ThemeProvider / 视图完成，这里只保存用户选择（并持久化）。
 */
export function createUiSlice(ctx: StoreCtx, persisted: PersistedUi = {}) {
    const customSkins = normalizeCustomSkins(persisted.customSkins ?? []);
    const validPreset = [...themePresets, ...customSkins].some(
        (preset) => preset.id === persisted.themePresetId,
    );
    const mode = persisted.themeMode ?? themeConfig.mode;

    /** 并发数是设置页的一档档选项：越界/坏值一律钳回合法区间，不把 NaN 存进状态 */
    const clampConcurrent = (value: number): number => {
        if (!Number.isFinite(value)) return appConfig.download.maxConcurrent;
        const options = appConfig.download.maxConcurrentOptions;
        const min = Math.min(...options);
        const max = Math.max(...options);
        return Math.min(max, Math.max(min, Math.round(value)));
    };

    /** 夜间柔光：0–30（百分比），坏值回默认 8 */
    const clampScreenDim = (value: number | undefined): number => {
        if (value === undefined || !Number.isFinite(value)) return 8;
        return Math.min(30, Math.max(0, Math.round(value)));
    };

    const state: UiState = {
        themeMode: mode,
        themePresetId: validPreset ? (persisted.themePresetId as string) : DEFAULT_PRESET_ID,
        themeLayers: normalizeLayerOverrides(persisted.themeLayers),
        scheme: mode === 'dark' ? 'dark' : 'light',
        collapsedGroups: [],
        searchQuery: '',
        sourceDisplay: persisted.sourceDisplay ?? 'aggregate',
        sourceFilterStyle: persisted.sourceFilterStyle ?? 'tabs',
        sourceFilter: 'all',
        preferredSource: persisted.preferredSource ?? null,
        preferredQuality: persisted.preferredQuality ?? 'high',
        /* 歌词自动搜索：默认关，用户显式开启才在缺词时按候选源 id 找词 */
        lyricsAutoSearch: persisted.lyricsAutoSearch === true,
        confirmDestructive: persisted.confirmDestructive ?? true,
        screenDim: clampScreenDim(persisted.screenDim),
        downloadDir: persisted.downloadDir ?? '',
        downloadQuality: persisted.downloadQuality ?? appConfig.download.defaultQuality,
        downloadQualityFallback:
            persisted.downloadQualityFallback ?? appConfig.download.defaultQualityFallback,
        downloadMaxConcurrent: clampConcurrent(
            persisted.downloadMaxConcurrent ?? appConfig.download.maxConcurrent,
        ),
        desktopLyricsOpen: false,
        customSkins,
        background: normalizeBackgroundSettings(persisted.background),
        /* 发现页聚焦即试听：默认开启（显式默认项，设置页可关） */
        discoverAutoPreview: persisted.discoverAutoPreview !== false,
        /* 运行时开发者模式：默认关；只控制设置页是否展示诊断 / 日志内容 */
        developerMode: persisted.developerMode === true,
        /* 宠物是 2.x 的形态：默认关（1.x 用户看不到任何宠物入口） */
        petEnabled: persisted.petEnabled === true,
        petRevision: 0,
        /* 定时关闭：默认不启用（会话级状态，不持久化） */
        sleepTimerUntil: null,
        sleepTimerMode: null,
        /* 移动端主页：只接受导航表里的真实路径（旧数据 / 手改 localStorage 都归一化） */
        homePath: normalizeMobileHomePath(persisted.homePath),
    };

    const patch = (partial: Partial<UiState>) => {
        ctx.setState({ui: {...ctx.getState().ui, ...partial}});
    };

    const actions: UiActions = {
        setThemeMode(themeMode) {
            patch({themeMode});
        },
        setThemePreset(themePresetId) {
            patch({themePresetId});

            /* 核心的 `meta.skin.active` 只记录**用户皮肤**：内置预设随前端包发布，
               核心的 `skins` 表里没有它们。因此选内置预设时要把用户皮肤的激活标记清掉
               （`null` = 恢复默认主题），而不是把一个核心不认识的 id 发过去——
               那只会换来一条必然失败的 `skin.not_found`。 */
            const {customSkins} = ctx.getState().ui;
            const isUserSkin = customSkins.some((skin) => skin.id === themePresetId);
            void skinService.setActive(isUserSkin ? themePresetId : null);
        },
        setThemeLayer(layer, partial) {
            const current = ctx.getState().ui.themeLayers;
            const next = normalizeLayerOverrides({
                ...current,
                [layer]: {...current[layer], ...partial},
            });
            patch({themeLayers: next});
        },
        resetThemeLayers() {
            patch({themeLayers: {}});
        },
        setScheme(scheme) {
            if (ctx.getState().ui.scheme === scheme) return;
            patch({scheme});
        },
        toggleGroup(key) {
            const {collapsedGroups} = ctx.getState().ui;
            patch({
                collapsedGroups: collapsedGroups.includes(key)
                    ? collapsedGroups.filter((k) => k !== key)
                    : [...collapsedGroups, key],
            });
        },
        setSearchQuery(searchQuery) {
            patch({searchQuery});
        },
        setSourceDisplay(sourceDisplay) {
            patch({sourceDisplay});
        },
        setSourceFilterStyle(sourceFilterStyle) {
            patch({sourceFilterStyle});
        },
        setSourceFilter(sourceFilter) {
            patch({sourceFilter});
        },
        setPreferredSource(preferredSource) {
            patch({preferredSource});
        },
        setPreferredQuality(preferredQuality) {
            patch({preferredQuality});
            // 音质偏好变化后立即重新解析当前曲目
            ctx.getActions().player.reloadSource();
        },
        setLyricsAutoSearch(lyricsAutoSearch) {
            patch({lyricsAutoSearch});
            /* 打开开关后当前曲目若还没词，立刻补一次（用户动作，不算启动联网） */
            if (lyricsAutoSearch) void ctx.getActions().player.ensureLyrics(true);
        },
        setConfirmDestructive(confirmDestructive) {
            patch({confirmDestructive});
        },
        setScreenDim(screenDim) {
            patch({screenDim: clampScreenDim(screenDim)});
        },
        setDownloadDir(downloadDir) {
            patch({downloadDir});
        },
        setDownloadQuality(downloadQuality) {
            patch({downloadQuality});
        },
        setDownloadQualityFallback(downloadQualityFallback) {
            patch({downloadQualityFallback});
        },
        setDownloadMaxConcurrent(downloadMaxConcurrent) {
            patch({downloadMaxConcurrent: clampConcurrent(downloadMaxConcurrent)});
        },
        setDesktopLyricsOpen(desktopLyricsOpen) {
            patch({desktopLyricsOpen});
        },
        setBackgroundEnabled(enabled) {
            const background = ctx.getState().ui.background;
            patch({background: {...background, enabled}});
        },
        setDiscoverAutoPreview(enabled) {
            patch({discoverAutoPreview: enabled});
        },
        setDeveloperMode(enabled) {
            patch({developerMode: enabled});
        },
        setPetEnabled(enabled) {
            patch({petEnabled: enabled});
        },
        bumpPetRevision() {
            patch({petRevision: ctx.getState().ui.petRevision + 1});
        },
        setBackgroundKind(kind) {
            const background = ctx.getState().ui.background;
            patch({background: {...background, kind}});
        },
        setBackgroundPlayWhenReducedMotion(play) {
            const background = ctx.getState().ui.background;
            patch({background: {...background, playWhenReducedMotion: play}});
        },
        setBackgroundAsset(asset) {
            const background = ctx.getState().ui.background;
            patch({background: {...background, kind: 'video', asset, activePresetId: null}});
        },
        setBackgroundWeb(web) {
            const background = ctx.getState().ui.background;
            patch({background: {...background, kind: 'web', web, activePresetId: null}});
        },
        setBackgroundOptions(optionsPatch) {
            const background = ctx.getState().ui.background;
            patch({
                background: {
                    ...background,
                    options: normalizeBackgroundOptions({...background.options, ...optionsPatch}),
                    activePresetId: null,
                },
            });
        },
        saveBackgroundPreset(name) {
            const background = ctx.getState().ui.background;
            const trimmed = name.trim();
            if (!trimmed || background.presets.length >= 30) return;
            const preset = createBackgroundPreset(trimmed, background.options);
            patch({
                background: {
                    ...background,
                    presets: [...background.presets, preset],
                    activePresetId: preset.id,
                },
            });
        },
        applyBackgroundPreset(id) {
            const background = ctx.getState().ui.background;
            const preset = background.presets.find((item) => item.id === id);
            if (!preset) return;
            patch({
                background: {
                    ...background,
                    options: {...preset.options},
                    activePresetId: preset.id,
                },
            });
        },
        removeBackgroundPreset(id) {
            const background = ctx.getState().ui.background;
            patch({
                background: {
                    ...background,
                    presets: background.presets.filter((item) => item.id !== id),
                    activePresetId: background.activePresetId === id ? null : background.activePresetId,
                },
            });
        },
        renameBackgroundPreset(id, name) {
            const trimmed = name.trim().slice(0, 40);
            if (!trimmed) return;
            const background = ctx.getState().ui.background;
            patch({
                background: {
                    ...background,
                    presets: background.presets.map((item) =>
                        item.id === id ? {...item, name: trimmed} : item,
                    ),
                },
            });
        },
        addBackgroundPreset(preset) {
            const background = ctx.getState().ui.background;
            const existing = background.presets.some((item) => item.id === preset.id);
            if (existing) {
                patch({
                    background: {
                        ...background,
                        presets: background.presets.map((item) =>
                            item.id === preset.id ? preset : item,
                        ),
                    },
                });
                return;
            }
            /* 外部 JSON 每次导入都会拿到新的随机 id；内容相同的「导出 → 再导入」应该覆盖
               已有预设而不是叠加成多项。比较内容指纹，保留原 id/createdAt。 */
            const fingerprint = backgroundPresetFingerprint(preset);
            const sameContent = background.presets.find(
                (item) => backgroundPresetFingerprint(item) === fingerprint,
            );
            if (sameContent) {
                patch({
                    background: {
                        ...background,
                        presets: background.presets.map((item) =>
                            item.id === sameContent.id
                                ? {...preset, id: sameContent.id, createdAt: sameContent.createdAt}
                                : item,
                        ),
                    },
                });
                return;
            }
            patch({
                background: {
                    ...background,
                    presets: [...background.presets, preset].slice(0, 30),
                },
            });
        },
        resetBackground() {
            const background = ctx.getState().ui.background;
            const defaults = defaultBackgroundSettings();
            patch({
                background: {
                    ...background,
                    enabled: defaults.enabled,
                    playWhenReducedMotion: defaults.playWhenReducedMotion,
                    kind: defaults.kind,
                    asset: null,
                    web: null,
                    options: defaults.options,
                    activePresetId: null,
                },
            });
        },
        installSkin(skin) {
            const {customSkins} = ctx.getState().ui;
            patch({
                customSkins: customSkins.some((item) => item.id === skin.id)
                    ? customSkins.map((item) => (item.id === skin.id ? skin : item))
                    : [...customSkins, skin],
                // 导入后立即应用，符合「导入即预览」的直觉
                themePresetId: skin.id,
            });
            /* 核心的 active 标记也要同步，否则重启时会被旧 active 覆盖回上一套皮肤。
               浏览器预览下该调用会安全失败，不影响本地状态。 */
            void skinService.setActive(skin.id);
        },
        removeSkin(skinId) {
            const {customSkins, themePresetId} = ctx.getState().ui;
            patch({
                customSkins: customSkins.filter((item) => item.id !== skinId),
                // 删掉正在使用的皮肤时回到默认
                themePresetId: themePresetId === skinId ? DEFAULT_PRESET_ID : themePresetId,
            });
            void skinService.remove(skinId);
            void themeAssetService.removeTheme(skinId);
        },

        /**
         * 桌面端皮肤以**本机核心**为准（`skin.list`）：导入的皮肤存在核心的库里，
         * localStorage 里那份只是浏览器预览用的。核心不可用时保持现状。
         *
         * 同时按核心的 `active` 标记**纠正当前选中的预设**：换了机器 / 清了 localStorage
         * 之后，本地记的 id 可能已经失效，而核心知道用户真正选过哪套。
         */
        async loadSkins() {
            const viaCore = await skinService.load();
            if (!viaCore) return;
            /* 旧版本可能已经导入过内置 id 的用户皮肤；core 的单测/导入校验现在会拒绝新数据，
               这里对已存在的碰撞数据只跳过显示，不删除用户目录里的文件。 */
            const customSkins = normalizeCustomSkins(viaCore);

            const {themePresetId} = ctx.getState().ui;
            patch({
                customSkins,
                themePresetId: resolveActivePreset(
                    activeUserSkinId(customSkins),
                    themePresetId,
                    customSkins,
                ),
            });
        },

        setSleepTimer(minutes) {
            if (minutes === null) {
                patch({sleepTimerUntil: null, sleepTimerMode: null});
                return;
            }
            patch({
                sleepTimerUntil: Date.now() + minutes * 60_000,
                sleepTimerMode: 'duration',
            });
        },

        setSleepTimerEndOfTrack() {
            patch({sleepTimerUntil: null, sleepTimerMode: 'endOfTrack'});
        },

        cancelSleepTimer() {
            patch({sleepTimerUntil: null, sleepTimerMode: null});
        },

        setHomePath(path) {
            patch({homePath: normalizeMobileHomePath(path)});
        },
    };

    return {key: 'ui' as const, state, actions};
}
