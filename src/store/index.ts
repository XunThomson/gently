import {createStore, shallowEqual, useStore, type StoreApi} from './createStore';
import {readPersistedUi, writePersistedUi} from './persist';
import {readLastPlayback} from '../utils/lastPlayback';
import {createCollectionSlice} from './slices/collection.slice';
import {createDialogSlice} from './slices/dialog.slice';
import {createDownloadSlice} from './slices/download.slice';
import {createLibrarySlice} from './slices/library.slice';
import {createPlayerSlice} from './slices/player.slice';
import {createPluginSlice} from './slices/plugin.slice';
import {createRankingSlice} from './slices/ranking.slice';
import {createRecommendSlice} from './slices/recommend.slice';
import {createUiSlice} from './slices/ui.slice';
import type {RootActions, RootState, StoreCtx} from './types';

/**
 * 应用唯一的集中式状态树。
 *
 * 设计约定：
 * - 每个 domain 一个切片（state + actions），切片之间只通过 ctx.getActions() 交互；
 * - 组件只通过下面的 selector hooks 订阅自己关心的数据，避免无效重渲染；
 * - 需要衍生数据时在 selector 中计算，或放到 services 层，state 只存事实；
 * - 需要跨启动保留的偏好（主题模式 / 主题预设）由 persist 层落 localStorage。
 */

let store!: StoreApi<RootState>;
let rootActions!: RootActions;

const ctx: StoreCtx = {
    getState: () => store.getState(),
    setState: (patch) => store.setState(patch),
    getActions: () => rootActions,
};

const persisted = readPersistedUi();

const ui = createUiSlice(ctx, persisted);
/* 上次在放什么 / 放到哪（R113）：手机上系统回收渲染进程后页面会整页重载，
   内存里的 store 全丢——从持久化里恢复成**暂停态**，用户点播放就能接着听。 */
const player = createPlayerSlice(ctx, readLastPlayback());
const ranking = createRankingSlice(ctx);
const download = createDownloadSlice(ctx);
const plugin = createPluginSlice(ctx);
const library = createLibrarySlice(ctx);
const collection = createCollectionSlice(ctx);
const dialog = createDialogSlice(ctx);
const recommend = createRecommendSlice(ctx);

store = createStore<RootState>({
    ui: ui.state,
    player: player.state,
    ranking: ranking.state,
    download: download.state,
    plugin: plugin.state,
    library: library.state,
    collection: collection.state,
    dialog: dialog.state,
    recommend: recommend.state,
});

rootActions = {
    ui: ui.actions,
    player: player.actions,
    ranking: ranking.actions,
    download: download.actions,
    plugin: plugin.actions,
    library: library.actions,
    collection: collection.actions,
    dialog: dialog.actions,
    recommend: recommend.actions,
};

/* 偏好持久化：只在真正变化时写入，避免每秒进度更新触发 localStorage 写 */
let lastPersistedKey = '';
store.subscribe(() => {
    const {
        themeMode,
        themePresetId,
        themeLayers,
        sourceDisplay,
        sourceFilterStyle,
        preferredSource,
        preferredQuality,
        lyricsAutoSearch,
        confirmDestructive,
        screenDim,
        downloadDir,
        downloadQuality,
        downloadQualityFallback,
        downloadMaxConcurrent,
        customSkins,
        background,
        discoverAutoPreview,
        developerMode,
        petEnabled,
        homePath,
    } = store.getState().ui;

    const key = [
        themeMode,
        themePresetId,
        JSON.stringify(themeLayers),
        sourceDisplay,
        sourceFilterStyle,
        preferredSource ?? '',
        preferredQuality,
        String(lyricsAutoSearch),
        String(confirmDestructive),
        String(screenDim),
        downloadDir,
        downloadQuality,
        downloadQualityFallback,
        String(downloadMaxConcurrent),
        customSkins.map((skin) => `${skin.id}:${skin.name}`).join(','),
        JSON.stringify(background),
        String(discoverAutoPreview),
        String(developerMode),
        String(petEnabled),
        homePath,
    ].join('|');
    if (key === lastPersistedKey) return;
    lastPersistedKey = key;

    writePersistedUi({
        themeMode,
        themePresetId,
        themeLayers,
        sourceDisplay,
        sourceFilterStyle,
        preferredSource,
        preferredQuality,
        lyricsAutoSearch,
        confirmDestructive,
        screenDim,
        downloadDir,
        downloadQuality,
        downloadQualityFallback,
        downloadMaxConcurrent,
        customSkins,
        background,
        discoverAutoPreview,
        developerMode,
        petEnabled,
        homePath,
    });
});

export {store, shallowEqual};

/** 命令（actions）对象引用恒定，无需订阅 */
export const useActions = (): RootActions => rootActions;

/** 读取任意派生数据 */
export function useSelect<S>(
    selector: (state: RootState) => S,
    isEqual?: (a: S, b: S) => boolean,
): S {
    return useStore(store, selector, isEqual);
}

export const useUiState = () => useStore(store, (s) => s.ui);
export const usePlayerState = () => useStore(store, (s) => s.player);
export const useRankingState = () => useStore(store, (s) => s.ranking);
export const useDownloadState = () => useStore(store, (s) => s.download);
export const usePluginState = () => useStore(store, (s) => s.plugin);
export const useLibraryState = () => useStore(store, (s) => s.library);
export const useCollectionState = () => useStore(store, (s) => s.collection);
export const useDialogState = () => useStore(store, (s) => s.dialog);
export const useRecommendState = () => useStore(store, (s) => s.recommend);

export type {RootState, RootActions, ConfirmRequest} from './types';
