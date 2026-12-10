/**
 * 路径选择门面（R146）。
 *
 * 三件事，都放在 service 层（视图 / store 不直接 `invoke`）：
 * 1. 交互式目录浏览与校验：转调核心 `system.browse` / `pathCheck` / `pathCreate`；
 * 2. 「最近目录」：属于**界面偏好**，存 localStorage（与 `store/persist.ts` 同一口径），
 *    不进核心——核心不应该知道用户最近点过哪些文件夹；
 * 3. 本机埋点：见 `utils/pathMetrics`。
 *
 * 浏览器预览（没有核心）下 `available=false`：调用方据此**不显示选择器主按钮**，
 * 直接把手输作为兜底（这正是「选择器不可用 → 手输」的降级触发）。
 */

import type {BrowseDirDto, CoreResult, CreatedDirDto, PathCheckDto} from '../api';
import {coreAvailable, coreSystem} from './core.bridge';
import {invokeHostEntry, isHost} from './host';

/** 选择器作用域：不同入口各自记一份「最近目录」 */
export type PathScope = 'scan' | 'download' | 'dataDir' | 'plugin' | 'skin' | 'backup' | 'pet';

/** 交互式选择是否可用（需要本机核心提供目录枚举）。 */
export function pathPickerAvailable(): boolean {
    return coreAvailable();
}

/**
 * 系统目录选择器（主分支默认）。
 *
 * - Windows/Tauri：宿主命令 `pick_directory`（Shell `IFileOpenDialog`，可多选）；
 * - Electron：主进程 `dialog.showOpenDialog({properties:['openDirectory']})`；
 * - 浏览器 / 无宿主 / 平台不支持：返回 `null`，调用方回退到应用内选择器。
 *
 * 取消返回 `[]`，与「不可用」区分开。
 */
export async function pickSystemDirectory(multiple: boolean): Promise<string[] | null> {
    if (!isHost()) return null;
    try {
        const result = await invokeHostEntry<string[]>('pick_directory', {multiple});
        return Array.isArray(result) ? result.filter((item) => typeof item === 'string') : [];
    } catch {
        return null;
    }
}

export function browseDir(path?: string): Promise<CoreResult<BrowseDirDto>> {
    return coreSystem.browse(path);
}

export function checkPath(path: string): Promise<CoreResult<PathCheckDto>> {
    return coreSystem.pathCheck(path);
}

export function createDir(path: string): Promise<CoreResult<CreatedDirDto>> {
    return coreSystem.pathCreate(path);
}

const RECENT_PREFIX = 'gently:recent-dirs:v1:';
const RECENT_LIMIT = 6;

function storageKey(scope: PathScope): string {
    return `${RECENT_PREFIX}${scope}`;
}

/** 最近目录（最新的在前）；存储不可用时返回空。 */
export function readRecentDirs(scope: PathScope): string[] {
    if (typeof localStorage === 'undefined') return [];
    try {
        const raw = localStorage.getItem(storageKey(scope));
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0).slice(0, RECENT_LIMIT);
    } catch {
        return [];
    }
}

/** 记一次「最近目录」：去重、置顶、限制数量。 */
export function rememberDir(scope: PathScope, path: string): void {
    if (typeof localStorage === 'undefined') return;
    const trimmed = path.trim();
    if (!trimmed) return;
    const next = [trimmed, ...readRecentDirs(scope).filter((item) => item !== trimmed)].slice(0, RECENT_LIMIT);
    try {
        localStorage.setItem(storageKey(scope), JSON.stringify(next));
    } catch {
        /* 存不下就放弃记录：不影响本次选择 */
    }
}

/** 清空某个入口的最近目录（设置页 / 隐私清理用）。 */
export function clearRecentDirs(scope?: PathScope): void {
    if (typeof localStorage === 'undefined') return;
    try {
        if (scope) localStorage.removeItem(storageKey(scope));
        else {
            for (const key of ['scan', 'download', 'dataDir', 'plugin', 'skin', 'backup'] as PathScope[]) {
                localStorage.removeItem(storageKey(key));
            }
        }
    } catch {
        /* 忽略 */
    }
}
