import type {BackupExportDto, BackupImportDto, CoreResult} from '../api';
import {coreSystem} from './core.bridge';

/**
 * 用户数据备份门面。
 *
 * 只做两件事：把前端 UI 偏好一起交给核心（`ui`），以及把恢复结果原样带回。
 * 凭据永远不在这条链路上——核心的 `plugin.credentials.*` 没有读值出口。
 */
export function coreBackupExport(dir: string, ui?: unknown): Promise<CoreResult<BackupExportDto>> {
    return coreSystem.backupExport(dir, ui);
}

export function coreBackupImport(path: string): Promise<CoreResult<BackupImportDto>> {
    return coreSystem.backupImport(path);
}
