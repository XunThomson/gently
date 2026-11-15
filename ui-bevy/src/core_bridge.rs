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
    /// 本地曲目的库内 id（`library.local.remove` 用它）。
    pub id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: String,
    /// 本地曲目的绝对路径（插件曲目可能为空，播放要另走 `playback.resolve`）。
    pub path: String,
}

/// 已安装插件（`plugin.list`）里界面要显示的字段。
#[derive(Clone, Debug, Default)]
pub struct PluginRow {
    /// 插件 id（`plugin.setEnabled` 等写操作要用）。
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub enabled: bool,
}

/// 下载任务（`download.list`）里界面要显示的字段。
#[derive(Clone, Debug, Default)]
pub struct DownloadRow {
    pub title: String,
    pub status: String,
    pub size_text: String,
}

/// `system.status` 的快照（设置页「本机核心」那一块）。
#[derive(Clone, Debug, Default)]
pub struct SystemStatus {
    pub version: String,
    pub platform: String,
    pub data_dir: String,
    pub db_ready: bool,
    pub db_error: Option<String>,
    pub credentials_os: bool,
    pub plugins: u64,
    pub favorites: u64,
    pub tracks: u64,
    pub downloads: u64,
}

/// 一次成功读取的全部内容。
#[derive(Clone, Debug, Default)]
pub struct LibraryData {
    pub local: Vec<TrackRow>,
    pub local_total: usize,
    pub recent: Vec<TrackRow>,
    pub recent_total: usize,
    pub favorites: Vec<TrackRow>,
    pub favorites_total: usize,
    pub plugins: Vec<PluginRow>,
    pub downloads: Vec<DownloadRow>,
    pub db_path: String,
    /// 当前列表是不是搜索结果（`Some("关键词")` 时 `local/local_total` 是搜索命中）。
    pub query: Option<String>,
    /// 设置页的诊断数据（`system.status`）。
    pub status: Option<SystemStatus>,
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
    /// 每次数据变化 +1：列表用它判断「要不要重排可见行」，避免逐帧比对整个快照。
    pub revision: u64,
}

#[derive(Debug)]
pub enum LoadEvent {
    Loading,
    Ready(LibraryData),
    /// 搜索结果：只替换「本地音乐」那一列，最近播放保持不动。
    SearchDone {
        query: String,
        rows: Vec<TrackRow>,
        total: usize,
    },
    Failed(String),
}

/// 工作线程的请求。搜索用的是核心已有的 `library.local.list{query}`——
/// **不新增命令**，契约不变。
#[derive(Debug)]
pub enum Request {
    Reload,
    Search(String),
    /// 任意写操作：派发一条契约命令，成功后重读快照（R5 的通用入口）。
    Invoke {
        command: String,
        params: serde_json::Value,
    },
}

/// 工作线程句柄。`mpsc` 的 Sender/Receiver 都是 `Send` 但不是 `Sync`，
/// 而 Bevy 资源要求 `Send + Sync`，所以各套一层 `Mutex`。
#[derive(Resource)]
pub struct Worker {
    request: Mutex<mpsc::Sender<Request>>,
    results: Mutex<mpsc::Receiver<LoadEvent>>,
}

impl Worker {
    /// 请求一次重新读取（界面「刷新」或清空搜索后）。
    pub fn reload(&self) {
        self.send(Request::Reload);
    }

    /// 用核心的本地曲库搜索（`library.local.list{query}`）。
    pub fn search(&self, query: String) {
        self.send(Request::Search(query));
    }

    /// 写操作：派发契约命令，完成后自动重读（界面不用自己再刷）。
    pub fn invoke(&self, command: impl Into<String>, params: serde_json::Value) {
        self.send(Request::Invoke {
            command: command.into(),
            params,
        });
    }

    fn send(&self, request: Request) {
        if let Ok(sender) = self.request.lock() {
            let _ = sender.send(request);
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
    let (request_tx, request_rx) = mpsc::channel::<Request>();
    let (result_tx, result_rx) = mpsc::channel::<LoadEvent>();

    std::thread::Builder::new()
        .name("gently-core-worker".into())
        .spawn(move || {
            let mut core: Option<Arc<CoreContext>> = None;
            while let Ok(request) = request_rx.recv() {
                let _ = result_tx.send(LoadEvent::Loading);

                let context = match core.clone() {
                    Some(context) => context,
                    None => match open_core() {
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

                let outcome = match &request {
                    Request::Reload => query_all(&context).map(LoadEvent::Ready),
                    Request::Search(query) => query_search(&context, query),
                    Request::Invoke { command, params } => {
                        match fetch(&context, command, params.clone()) {
                            Ok(_) => query_all(&context).map(LoadEvent::Ready),
                            Err(err) => Err(err),
                        }
                    }
                };

                match outcome {
                    Ok(event) => {
                        let _ = result_tx.send(event);
                    }
                    Err(err) => {
                        let _ = result_tx.send(LoadEvent::Failed(err));
                    }
                }
            }
        })
        .expect("无法启动核心工作线程");

    let _ = request_tx.send(Request::Reload);

    Worker {
        request: Mutex::new(request_tx),
        results: Mutex::new(result_rx),
    }
}

/// 把事件并进快照。
pub fn apply(library: &mut Library, event: LoadEvent) {
    library.revision = library.revision.wrapping_add(1);
    match event {
        LoadEvent::Loading => library.state = LoadState::Loading,
        LoadEvent::Ready(data) => {
            library.data = data;
            library.state = LoadState::Ready;
            library.error = None;
        }
        LoadEvent::SearchDone { query, rows, total } => {
            library.data.query = Some(query);
            library.data.local = rows;
            library.data.local_total = total;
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
///
/// `pub` 是给开发工具用的（`examples/seed.rs` 走同一套装配，避免再造一份）。
pub fn open_core() -> Result<CoreContext, String> {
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

    let local = fetch(core, "library.local.list", json!({ "limit": 500 }))?;
    data.local_total = total_of(&local);
    data.local = rows_of(&local);

    let recent = fetch(core, "library.history.list", json!({ "limit": 200 }))?;
    data.recent_total = total_of(&recent);
    data.recent = rows_of(&recent);

    let favorites = fetch(core, "library.favorites.list", json!({ "limit": 500 }))?;
    data.favorites_total = total_of(&favorites);
    data.favorites = rows_of(&favorites);

    let plugins = fetch(core, "plugin.list", json!({}))?;
    data.plugins = plugins_of(&plugins);

    let downloads = fetch(core, "download.list", json!({ "limit": 200 }))?;
    data.downloads = downloads_of(&downloads);

    data.status = Some(query_status(core)?);

    Ok(data)
}

/// `system.status`：设置页要显示的版本/平台/数据库状态/计数/凭据落点。
fn query_status(core: &CoreContext) -> Result<SystemStatus, String> {
    let value = fetch(core, "system.status", json!({}))?;
    Ok(SystemStatus {
        version: text_at(&value, "version"),
        platform: text_at(&value, "platform"),
        data_dir: text_at(&value, "dataDir"),
        db_ready: value
            .get("dbReady")
            .and_then(|field| field.as_bool())
            .unwrap_or(false),
        db_error: value
            .get("dbError")
            .and_then(|field| field.as_str())
            .map(str::to_string),
        /* 契约里是字符串端点名，不是布尔：`windows-credential-manager` / `memory` */
        credentials_os: value
            .get("credentialsBackend")
            .and_then(|field| field.as_str())
            == Some("windows-credential-manager"),
        plugins: count_at(&value, "plugins"),
        favorites: count_at(&value, "favorites"),
        tracks: count_at(&value, "tracks"),
        downloads: count_at(&value, "downloads"),
    })
}

fn count_at(value: &serde_json::Value, key: &str) -> u64 {
    value
        .get("counts")
        .and_then(|counts| counts.get(key))
        .and_then(|field| field.as_u64())
        .unwrap_or(0)
}

/// 本地曲库搜索：走契约里已有的 `library.local.list{query}`，不新增命令。
fn query_search(core: &CoreContext, query: &str) -> Result<LoadEvent, String> {
    let value = fetch(
        core,
        "library.local.list",
        json!({ "query": query, "limit": 200 }),
    )?;
    Ok(LoadEvent::SearchDone {
        query: query.to_string(),
        rows: rows_of(&value),
        total: total_of(&value),
    })
}

/// 调一条契约命令，取出 `data`；失败时把命令名、错误码与说明拼成一句人话。
fn fetch(
    core: &CoreContext,
    command: &str,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    match dispatch(core, command, params) {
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

/// `download.list` 返回分页信封，曲目标题嵌在 `track` 里。
fn downloads_of(value: &serde_json::Value) -> Vec<DownloadRow> {
    value
        .get("items")
        .and_then(|items| items.as_array())
        .map(|items| {
            items
                .iter()
                .map(|item| DownloadRow {
                    title: item
                        .get("track")
                        .and_then(|track| track.get("title"))
                        .and_then(|field| field.as_str())
                        .unwrap_or_default()
                        .to_string(),
                    status: text_at(item, "status"),
                    size_text: text_at(item, "sizeText"),
                })
                .collect()
        })
        .unwrap_or_default()
}

/// `plugin.list` 返回的是**数组本身**（不是分页信封）。
fn plugins_of(value: &serde_json::Value) -> Vec<PluginRow> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .map(|item| PluginRow {
                    id: text_at(item, "id"),
                    name: text_at(item, "name"),
                    version: text_at(item, "version"),
                    author: text_at(item, "author"),
                    enabled: item
                        .get("enabled")
                        .and_then(|field| field.as_bool())
                        .unwrap_or(false),
                })
                .collect()
        })
        .unwrap_or_default()
}

fn track_row(item: &serde_json::Value) -> TrackRow {
    TrackRow {
        id: text_at(item, "id"),
        title: text_at(item, "title"),
        artist: text_at(item, "artist"),
        album: text_at(item, "album"),
        duration: text_at(item, "duration"),
        path: text_at(item, "path"),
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
