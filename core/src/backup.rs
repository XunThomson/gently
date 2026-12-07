//! 用户数据备份：把一个**可恢复的最小集合**打包成 zip，以及从 zip 恢复。
//!
//! 为什么不是「导出所有文件」：`cache/` 与 `logs/` 可重建/无价值，`downloads/`
//! 里是媒体文件（可能几十 GB）。备份只包含：
//! - `gently.db`（收藏 / 歌单 / 历史 / 本地曲目 / 下载任务 / 插件状态 / 订阅 / 皮肤）；
//! - `pet/pet.db`（宠物独立引擎的数据）；
//! - `plugins/`、`skins/`、`subscriptions/`（用户导入的资源）；
//! - `ui.json`（前端 localStorage 偏好，由调用方传入）；
//! - `manifest.json`（版本与来源，恢复时校验）。
//!
//! **凭据不进备份**：令牌在系统凭据库，核心没有读值出口；恢复后需要重新登录。
//! 这是刻意的（安全边界），恢复界面的文案要如实说明。
//!
//! 恢复采用「解压到新目录 + 写指针 + 重启生效」：不覆盖当前数据，失败时原数据仍在。

use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde_json::{json, Value};
use zip::{write::FileOptions, CompressionMethod, ZipArchive, ZipWriter};

use crate::commands::parse_params;
use crate::contract::{CoreError, ErrorCode, Fallible};
use crate::CoreContext;

/// 备份格式版本：将来字段变化时用来拒绝/迁移。
const BACKUP_SCHEMA_VERSION: u64 = 1;
/// 单次备份 / 恢复的总字节上限（保护内存与磁盘，也防止恶意 zip）。
const MAX_BACKUP_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// zip 内条目数上限（防止 zip bomb）。
const MAX_ENTRIES: usize = 50_000;

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportParams {
    dir: String,
    /// 前端 localStorage 的 UI 偏好（原样写进 `ui.json`，核心不解释）
    #[serde(default)]
    ui: Option<Value>,
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportParams {
    path: String,
}

#[derive(Default)]
struct Counts {
    files: u64,
    bytes: u64,
}

/// `backup.export{dir, ui?}`：生成 `<dir>/gently-backup-<时间>.zip`，返回路径与统计。
pub fn export(ctx: &CoreContext, params: Value) -> Fallible<Value> {
    let params: ExportParams = parse_params(params)?;
    let dir = PathBuf::from(params.dir.trim());
    if !dir.is_dir() {
        return Err(CoreError::invalid_argument(format!("不是目录：{}", dir.display())));
    }

    // 数据库先 checkpoint：WAL 里未合并的提交不能靠单拷主库文件带过去。
    if let Some(store) = ctx.store.as_ref() {
        if let Err(err) = store.checkpoint_wal() {
            tracing::warn!(%err, "备份前 WAL checkpoint 失败，继续（数据库副本会自检）");
        }
    }

    let stamp = timestamp_text();
    let name = format!("gently-backup-{stamp}.zip");
    let target = dir.join(&name);
    let temp = dir.join(format!(".{name}.tmp"));
    let file = File::create(&temp)?;
    let mut zip = ZipWriter::new(file);
    let options = FileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut counts = Counts::default();

    write_bytes(
        &mut zip,
        &options,
        "manifest.json",
        json_bytes(&json!({
            "schemaVersion": BACKUP_SCHEMA_VERSION,
            "appVersion": crate::CORE_VERSION,
            "createdAt": stamp,
            "sourceDataDir": ctx.paths.data.to_string_lossy().replace('\\', "/"),
            // 凭据不进备份：恢复后需要重新登录
            "credentialsIncluded": false,
        }))?,
        &mut counts,
    )?;

    if let Some(ui) = params.ui {
        write_bytes(&mut zip, &options, "ui.json", json_bytes(&ui)?, &mut counts)?;
    }

    add_file_if_exists(&mut zip, &options, &ctx.paths.db, "data/gently.db", &mut counts)?;
    add_file_if_exists(&mut zip, &options, &ctx.paths.data.join("pet/pet.db"), "data/pet/pet.db", &mut counts)?;
    add_dir(
        &mut zip,
        &options,
        &ctx.paths.plugins,
        "data/plugins",
        &["", ".staging", ".trash"],
        &mut counts,
    )?;
    add_dir(&mut zip, &options, &ctx.paths.skins, "data/skins", &[""], &mut counts)?;
    add_dir(
        &mut zip,
        &options,
        &ctx.paths.subscriptions,
        "data/subscriptions",
        &[""],
        &mut counts,
    )?;

    zip.finish().map_err(|err| {
        CoreError::new(ErrorCode::LibraryIoError, format!("写入备份文件失败：{err}"))
    })?;
    std::fs::rename(&temp, &target).map_err(|err| {
        CoreError::new(ErrorCode::LibraryIoError, format!("备份文件落盘失败：{err}"))
    })?;

    tracing::info!(path = %target.display(), files = counts.files, bytes = counts.bytes, "用户数据备份完成");
    Ok(json!({
        "path": target.to_string_lossy().replace('\\', "/"),
        "files": counts.files,
        "bytes": counts.bytes,
        "credentialsIncluded": false,
    }))
}

/// `backup.import{path}`：解压到新数据目录并写指针；**下次启动生效**。
pub fn import(ctx: &CoreContext, params: Value) -> Fallible<Value> {
    let params: ImportParams = parse_params(params)?;
    let path = PathBuf::from(params.path.trim());
    let file = File::open(&path).map_err(|err| {
        CoreError::new(ErrorCode::LibraryIoError, format!("打不开备份文件：{err}"))
    })?;
    let mut archive = ZipArchive::new(file).map_err(|err| {
        CoreError::new(ErrorCode::LibraryIoError, format!("不是合法的 zip 备份：{err}"))
    })?;

    let parent = ctx
        .paths
        .data
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| ctx.paths.data.clone());
    let staging = parent.join(format!("gently-import-{}", timestamp_text()));
    if staging.exists() {
        let _ = std::fs::remove_dir_all(&staging);
    }
    std::fs::create_dir_all(&staging)?;

    let mut counts = Counts::default();
    let mut ui_text: Option<String> = None;
    let mut manifest: Option<Value> = None;

    for index in 0..archive.len().min(MAX_ENTRIES) {
        let mut entry = archive.by_index(index).map_err(|err| {
            CoreError::new(ErrorCode::LibraryIoError, format!("读取备份条目失败：{err}"))
        })?;
        let Some(enclosed) = entry.enclosed_name() else {
            return Err(CoreError::invalid_argument(format!(
                "备份包含非法路径：{}",
                entry.name()
            )));
        };
        let name = enclosed.to_string_lossy().replace('\\', "/");
        if name == "manifest.json" || name == "ui.json" {
            let mut text = String::new();
            entry.read_to_string(&mut text)?;
            if name == "manifest.json" {
                manifest = Some(serde_json::from_str(&text).map_err(|err| {
                    CoreError::invalid_argument(format!("备份清单不是合法 JSON：{err}"))
                })?);
            } else {
                ui_text = Some(text);
            }
            continue;
        }

        let Some(relative) = name.strip_prefix("data/") else {
            continue;
        };
        if relative.is_empty() {
            continue;
        }
        let out = staging.join(relative);
        if entry.is_dir() {
            std::fs::create_dir_all(&out)?;
            continue;
        }
        // 符号链接不进备份：恢复时也不跟随，避免把外部文件带进来。
        if entry.unix_mode().is_some_and(|mode| mode & 0o170000 == 0o120000) {
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut writer = OpenOptions::new().create(true).write(true).truncate(true).open(&out)?;
        std::io::copy(&mut entry, &mut writer)?;
        counts.files += 1;
        counts.bytes += writer.metadata().map(|meta| meta.len()).unwrap_or(0);
        if counts.bytes > MAX_BACKUP_BYTES {
            let _ = std::fs::remove_dir_all(&staging);
            return Err(CoreError::invalid_argument("备份解压后超过 2 GB 上限"));
        }
    }

    if counts.files == 0 {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(CoreError::invalid_argument("备份里没有可恢复的数据"));
    }
    let schema = manifest
        .as_ref()
        .and_then(|value| value.get("schemaVersion"))
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if schema > BACKUP_SCHEMA_VERSION {
        let _ = std::fs::remove_dir_all(&staging);
        return Err(CoreError::invalid_argument(format!(
            "备份格式版本 {schema} 高于当前应用支持的 {BACKUP_SCHEMA_VERSION}"
        )));
    }

    let imported_db = staging.join("gently.db");
    if imported_db.is_file() {
        verify_sqlite(&imported_db)?;
    }

    crate::paths::write_data_location(&ctx.paths.meta.pointer_home, &staging)?;
    tracing::info!(path = %path.display(), target = %staging.display(), files = counts.files, "用户数据恢复完成（下次启动生效）");

    /* UI 偏好原样带回（能解析就还对象，坏 JSON 就保留字符串，前端两种都接受）。 */
    let ui = ui_text.map(|text| {
        serde_json::from_str::<Value>(&text).unwrap_or(Value::String(text))
    });

    Ok(json!({
        "target": staging.to_string_lossy().replace('\\', "/"),
        "files": counts.files,
        "bytes": counts.bytes,
        "requiresRestart": true,
        "ui": ui,
        "credentialsIncluded": false,
    }))
}

fn json_bytes(value: &Value) -> Fallible<Vec<u8>> {
    serde_json::to_vec_pretty(value)
        .map_err(|err| CoreError::internal(format!("备份 JSON 序列化失败：{err}")))
}

fn write_bytes(
    zip: &mut ZipWriter<File>,
    options: &FileOptions,
    name: &str,
    bytes: Vec<u8>,
    counts: &mut Counts,
) -> Fallible<()> {
    zip.start_file(name, *options)
        .map_err(|err| CoreError::new(ErrorCode::LibraryIoError, format!("写入备份条目失败：{err}")))?;
    zip.write_all(&bytes)?;
    counts.files += 1;
    counts.bytes += bytes.len() as u64;
    Ok(())
}

fn add_file_if_exists(
    zip: &mut ZipWriter<File>,
    options: &FileOptions,
    path: &Path,
    name: &str,
    counts: &mut Counts,
) -> Fallible<()> {
    if !path.is_file() {
        return Ok(());
    }
    let bytes = std::fs::read(path)?;
    write_bytes(zip, options, name, bytes, counts)
}

/// 递归把一个目录写进 zip；`skip` 里的名字（顶层）整段跳过。
fn add_dir(
    zip: &mut ZipWriter<File>,
    options: &FileOptions,
    dir: &Path,
    prefix: &str,
    skip: &[&str],
    counts: &mut Counts,
) -> Fallible<()> {
    if !dir.is_dir() {
        return Ok(());
    }
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if skip.contains(&name.as_str()) {
            continue;
        }
        let path = entry.path();
        let zip_name = format!("{prefix}/{name}");
        if entry.file_type()?.is_dir() {
            add_dir(zip, options, &path, &zip_name, &[], counts)?;
        } else {
            let bytes = std::fs::read(&path)?;
            write_bytes(zip, options, &zip_name, bytes, counts)?;
        }
        if counts.bytes > MAX_BACKUP_BYTES {
            return Err(CoreError::invalid_argument("备份内容超过 2 GB 上限"));
        }
    }
    Ok(())
}

/// 恢复前校验数据库副本（只读 `PRAGMA quick_check`）。
fn verify_sqlite(path: &Path) -> Fallible<()> {
    let conn = rusqlite::Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )
    .map_err(|err| CoreError::new(ErrorCode::LibraryIoError, format!("备份数据库打不开：{err}")))?;
    let result: String = conn
        .query_row("PRAGMA quick_check", [], |row| row.get(0))
        .map_err(|err| CoreError::new(ErrorCode::LibraryIoError, format!("备份数据库校验失败：{err}")))?;
    if result.eq_ignore_ascii_case("ok") {
        Ok(())
    } else {
        Err(CoreError::new(
            ErrorCode::LibraryIoError,
            format!("备份数据库不完整：{result}"),
        ))
    }
}

/// 时间戳：`YYYYMMDD-HHMMSS`（UTC；只用于文件名与 manifest，不参与业务）。
fn timestamp_text() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or_default();
    let (year, month, day, hour, minute, second) = civil_from_unix(secs);
    format!("{year:04}{month:02}{day:02}-{hour:02}{minute:02}{second:02}")
}

/// Unix 秒 → UTC 年月日时分秒（避免为文件名引入 chrono 依赖）。
fn civil_from_unix(secs: u64) -> (i64, u32, u32, u32, u32, u32) {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if m <= 2 { y + 1 } else { y };
    (
        year,
        m,
        d,
        (rem / 3600) as u32,
        ((rem % 3600) / 60) as u32,
        (rem % 60) as u32,
    )
}

/// 供测试 / 诊断：备份里应当包含哪些顶层条目（不含可能不存在的 pet 库）。
pub fn expected_entries() -> [&'static str; 5] {
    ["manifest.json", "data/gently.db", "data/plugins", "data/skins", "data/subscriptions"]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamp_is_stable_shape() {
        let text = timestamp_text();
        assert_eq!(text.len(), 15, "{text}");
        assert_eq!(&text[8..9], "-");
    }

    #[test]
    fn civil_time_matches_known_epoch() {
        assert_eq!(civil_from_unix(0), (1970, 1, 1, 0, 0, 0));
        // 2024-03-05T12:34:56Z
        assert_eq!(civil_from_unix(1_709_642_096), (2024, 3, 5, 12, 34, 56));
    }
}
