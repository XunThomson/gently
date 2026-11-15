//! 本机核心桥：与 Tauri 宿主走**同一条**路径（`gently_core::dispatch`）。
//!
//! 这里只做两件事：
//! 1. 按宿主的装配顺序建 `CoreContext`（数据目录 → SQLite → 凭据库），选项与
//!    `src-tauri/src/lib.rs` 的 `setup` 保持一致；
//! 2. 把命令结果映射成 `Send + Sync` 的纯数据交给 Bevy。
//!
//! 第 2 步不是多余的：`Store` 里的 `rusqlite::Connection` 是 `Send` 但不是 `Sync`，
//! 整个 `CoreContext` 因此不能直接做成 Bevy Resource（`Resource` 要求 `Send + Sync`）。
//! 切片在启动时读一次快照；后续要把「刷新」做成增量，需要给核心加一个可跨线程的
//! 请求通道（迁移计划 R4 的播放链路会同时需要它）。

use std::path::PathBuf;
use std::sync::Arc;

use bevy::prelude::Resource;
use gently_core::events::NullEventSink;
use gently_core::{dispatch, paths, CoreContext, CoreResult, Store};
use serde_json::json;

/// 一行曲目：只保留界面上要画的字段（契约 `Track` 的子集）。
#[derive(Clone, Debug, Default)]
pub struct TrackRow {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: String,
}

/// 启动时读到的真实核心状态。
#[derive(Resource, Default)]
pub struct LibrarySnapshot {
    pub local: Vec<TrackRow>,
    pub local_total: usize,
    pub recent: Vec<TrackRow>,
    pub recent_total: usize,
    pub db_path: String,
    pub error: Option<String>,
}

/// 与 `src-tauri/src/lib.rs` 相同的装配顺序；任何一步失败都如实记进 `error`，
/// 界面照常启动并显示失败原因（与宿主的降级策略一致）。
pub fn load_library_snapshot() -> LibrarySnapshot {
    let mut snapshot = LibrarySnapshot::default();

    let default_base = default_data_dir();
    let env_override = std::env::var("GENTLY_DATA_DIR").ok();
    let (app_paths, _source) = paths::resolve_data_paths(&default_base, None, env_override.as_deref());

    if let Err(err) = app_paths.ensure() {
        snapshot.error = Some(format!("数据目录不可用：{err}"));
        return snapshot;
    }

    let db_path = app_paths.db.clone();
    snapshot.db_path = db_path.display().to_string();

    let mut core = CoreContext::new(app_paths)
        .with_events(Arc::new(NullEventSink))
        .with_credentials(gently_core::plugin::open_store());

    core = match Store::open(&db_path) {
        Ok(store) => core.with_store(store),
        Err(err) => {
            snapshot.error = Some(format!("数据库打不开：{}", err.message));
            return snapshot;
        }
    };

    match fetch(&core, "library.local.list") {
        Ok(data) => {
            snapshot.local_total = total_of(&data);
            snapshot.local = rows_of(&data);
        }
        Err(err) => snapshot.error = Some(err),
    }

    match fetch(&core, "library.history.list") {
        Ok(data) => {
            snapshot.recent_total = total_of(&data);
            snapshot.recent = rows_of(&data);
        }
        Err(err) => {
            if snapshot.error.is_none() {
                snapshot.error = Some(err);
            }
        }
    }

    snapshot
}

/// 调一条契约命令，取出 `data`；失败时把错误码与说明拼成一句人话。
fn fetch(core: &CoreContext, command: &str) -> Result<serde_json::Value, String> {
    match dispatch(core, command, json!({ "limit": 200 })) {
        CoreResult::Ok { data, .. } => Ok(data),
        CoreResult::Err { error, .. } => Err(format!("{command} 失败：{} {}", error.code.as_str(), error.message)),
    }
}

fn total_of(data: &serde_json::Value) -> usize {
    data.get("total")
        .and_then(|value| value.as_u64())
        .unwrap_or(0) as usize
}

fn rows_of(data: &serde_json::Value) -> Vec<TrackRow> {
    data.get("items")
        .and_then(|value| value.as_array())
        .map(|items| items.iter().map(track_row).collect())
        .unwrap_or_default()
}

fn track_row(item: &serde_json::Value) -> TrackRow {
    TrackRow {
        title: text_at(item, "title"),
        artist: text_at(item, "artist"),
        album: text_at(item, "album"),
        duration: text_at(item, "duration"),
    }
}

fn text_at(value: &serde_json::Value, key: &str) -> String {
    value
        .get(key)
        .and_then(|field| field.as_str())
        .unwrap_or_default()
        .to_string()
}

/// Tauri 在 Windows 上的 `app_data_dir` = `%APPDATA%\<identifier>`；identifier 见
/// `src-tauri/tauri.conf.json`（`com.xun.gently`）。
///
/// **这是切片的已知债**：正式迁移要把「数据目录裁决」提到宿主层（计划 R1），
/// 否则 Bevy 宿主与 Tauri 宿主各写一份 `resolve_data_paths` 调用顺序。
fn default_data_dir() -> PathBuf {
    std::env::var("APPDATA")
        .map(|appdata| PathBuf::from(appdata).join("com.xun.gently"))
        .unwrap_or_else(|_| std::env::temp_dir().join("gently"))
}
