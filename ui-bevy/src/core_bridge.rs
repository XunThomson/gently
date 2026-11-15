//! 本机核心桥：与 Tauri 宿主走**同一条**路径（`gently_core::dispatch`）。
//!
//! R1 的三件事都在这里：
//! 1. **不阻塞启动**：建 `CoreContext`（打开 SQLite）与查询都放到工作线程，窗口先出来；
//! 2. **不静默失败**：任何一步失败都变成 `LoadEvent::Failed`，界面显示原因而不是空白列表；
//! 3. **可刷新**：界面点「刷新」就往线程里塞一次请求，不必重启进程。
//!
//! 为什么不把 `CoreContext` 放进 Bevy 资源：`Store` 里的 `rusqlite::Connection` 是 `Send`
//! 但不是 `Sync`，而 `Resource` 要求 `Send + Sync`。线程持有它最自然，也顺带把
//! 同步 IO 移出了渲染帧。

use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex};

use bevy::prelude::*;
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

/// 一次成功读取的全部内容。
#[derive(Clone, Debug, Default)]
pub struct LibraryData {
    pub local: Vec<TrackRow>,
    pub local_total: usize,
    pub recent: Vec<TrackRow>,
    pub recent_total: usize,
    pub db_path: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LoadState {
    #[default]
    Loading,
    Ready,
    Failed,
}

/// 界面读的唯一快照。
#[derive(Resource, Clone, Debug, Default)]
pub struct Library {
    pub data: LibraryData,
    pub state: LoadState,
    /// 失败原因（已包含命令名/路径，直接显示即可，不再二次包装）。
    pub error: Option<String>,
}

#[derive(Debug)]
pub enum LoadEvent {
    Loading,
    Ready(LibraryData),
    Failed(String),
}

/// 工作线程句柄。`mpsc` 的 Sender/Receiver 都是 `Send` 但不是 `Sync`，
/// 而 Bevy 资源要求 `Send + Sync`，所以各套一层 `Mutex`。
#[derive(Resource)]
pub struct Worker {
    request: Mutex<mpsc::Sender<()>>,
    results: Mutex<mpsc::Receiver<LoadEvent>>,
}

impl Worker {
    /// 请求一次重新读取（界面「刷新」按钮）。
    pub fn refresh(&self) {
        if let Ok(sender) = self.request.lock() {
            let _ = sender.send(());
        }
    }

    /// 取走这一帧到达的所有事件（非阻塞）。
    pub fn drain(&self) -> Vec<LoadEvent> {
        let mut events = Vec::new();
        if let Ok(receiver) = self.results.lock() {
            while let Ok(event) = receiver.try_recv() {
                events.push(event);
            }
        }
        events
    }
}

/// 起工作线程并投递第一次读取请求。
///
/// 线程在进程结束前一直活着（音源插件、下载、播放链路都要复用它）；
/// 第一次建 `CoreContext` 失败时**保留失败原因**，下次刷新会重试建库。
pub fn spawn_worker() -> Worker {
    let (request_tx, request_rx) = mpsc::channel::<()>();
    let (result_tx, result_rx) = mpsc::channel::<LoadEvent>();

    std::thread::Builder::new()
        .name("gently-core-worker".into())
        .spawn(move || {
            let mut core: Option<Arc<CoreContext>> = None;
            while request_rx.recv().is_ok() {
                let _ = result_tx.send(LoadEvent::Loading);

                let context = match core.clone() {
                    Some(context) => context,
                    None => match build_core() {
                        Ok(context) => {
                            let context = Arc::new(context);
                            core = Some(Arc::clone(&context));
                            context
                        }
                        Err(err) => {
                            let _ = result_tx.send(LoadEvent::Failed(err));
                            continue;
                        }
                    },
                };

                match query_all(&context) {
                    Ok(data) => {
                        let _ = result_tx.send(LoadEvent::Ready(data));
                    }
                    Err(err) => {
                        let _ = result_tx.send(LoadEvent::Failed(err));
                    }
                }
            }
        })
        .expect("无法启动核心工作线程");

    let _ = request_tx.send(());

    Worker {
        request: Mutex::new(request_tx),
        results: Mutex::new(result_rx),
    }
}

/// 把事件并进快照。
pub fn apply(library: &mut Library, event: LoadEvent) {
    match event {
        LoadEvent::Loading => library.state = LoadState::Loading,
        LoadEvent::Ready(data) => {
            library.data = data;
            library.state = LoadState::Ready;
            library.error = None;
        }
        LoadEvent::Failed(err) => {
            library.state = LoadState::Failed;
            library.error = Some(err);
        }
    }
}

/// 每帧把工作线程的结果并进资源（非阻塞；没有结果时什么也不做）。
pub fn poll_worker(worker: Res<Worker>, mut library: ResMut<Library>) {
    let events = worker.drain();
    if events.is_empty() {
        return;
    }
    for event in events {
        apply(&mut library, event);
    }
}

/// 与 `src-tauri/src/lib.rs` 的 `setup` 相同顺序：数据目录 → 日志（这里不建）→ SQLite。
fn build_core() -> Result<CoreContext, String> {
    let default_base = default_data_dir();
    let env_override = std::env::var("GENTLY_DATA_DIR").ok();
    let (app_paths, _source) = paths::resolve_data_paths(&default_base, None, env_override.as_deref());

    app_paths
        .ensure()
        .map_err(|err| format!("数据目录不可用：{err}"))?;

    let db_path = app_paths.db.clone();
    let mut core = CoreContext::new(app_paths)
        .with_events(Arc::new(NullEventSink))
        .with_credentials(gently_core::plugin::open_store());

    core = match Store::open(&db_path) {
        Ok(store) => core.with_store(store),
        Err(err) => return Err(format!("数据库打不开（{}）：{}", db_path.display(), err.message)),
    };

    Ok(core)
}

fn query_all(core: &CoreContext) -> Result<LibraryData, String> {
    let mut data = LibraryData {
        db_path: core.paths.db.display().to_string(),
        ..Default::default()
    };

    let local = fetch(core, "library.local.list")?;
    data.local_total = total_of(&local);
    data.local = rows_of(&local);

    let recent = fetch(core, "library.history.list")?;
    data.recent_total = total_of(&recent);
    data.recent = rows_of(&recent);

    Ok(data)
}

/// 调一条契约命令，取出 `data`；失败时把命令名、错误码与说明拼成一句人话。
fn fetch(core: &CoreContext, command: &str) -> Result<serde_json::Value, String> {
    match dispatch(core, command, json!({ "limit": 200 })) {
        CoreResult::Ok { data, .. } => Ok(data),
        CoreResult::Err { error, .. } => Err(format!(
            "{command} 失败：{} {}",
            error.code.as_str(),
            error.message
        )),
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
/// **仍是已知债**：正式迁移要把「数据目录裁决」提到共享层（计划 R1 剩余项），
/// 否则两个宿主各写一份 `resolve_data_paths` 的调用顺序。
fn default_data_dir() -> PathBuf {
    std::env::var("APPDATA")
        .map(|appdata| PathBuf::from(appdata).join("com.xun.gently"))
        .unwrap_or_else(|_| std::env::temp_dir().join("gently"))
}
