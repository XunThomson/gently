//! `gently-core-daemon`：把本机核心暴露成 **JSON-Lines over stdio** 的 sidecar。
//!
//! 这是 Electron 宿主的 `core_invoke` / `pet_invoke` 对端：宿主（Node）通过 stdin
//! 发一行请求，守护进程在 stdout 回一行结果；核心事件（下载进度、扫描进度……）
//! 以 `{"type":"event",...}` 的独立行推送。**stdout 只承载协议**，日志一律走 stderr
//! （见 `logging::init_to_stderr`），否则一行日志就能把帧弄坏。
//!
//! 协议（每条一行，UTF-8）：
//!
//! ```text
//! → {"id":1,"entry":"core_invoke","args":{"command":"system.status","params":{}}}
//! ← {"id":1,"ok":true,"value":{"ok":true,"data":{…},"traceId":"…"}}
//! ← {"type":"event","event":"download:progress","payload":{…}}
//! ```
//!
//! - `id` 原样回传（数字/字符串都行），由宿主做请求关联；
//! - `value` 是**契约信封**（`{ok,data|error,traceId}`），与 Tauri 宿主完全同形；
//! - `entry` 只有两个：`core_invoke` / `pet_invoke`；`shutdown` 让守护进程写回宠物资料后退出；
//! - 请求在线程里处理（与 Tauri 的 `spawn_blocking` 同义），响应顺序不保证，靠 `id` 对应。
//!
//! 为什么不直接让 Electron 嵌原生模块：核心是同步的 SQLite / 文件 / QuickJS，
//! 放进 Electron 主进程会把窗口线程一起卡住；独立进程还能在崩溃时与 UI 隔离。
//! 这也保持了「业务逻辑只在 core」的架构——宿主只做进程与传输适配。

use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use gently_core::events::EventSink;
use gently_core::CoreContext;
use pet_core::Engine as PetEngine;
use serde::Deserialize;
use serde_json::{json, Value};

type SharedOut = Arc<Mutex<std::io::Stdout>>;

/// 把核心事件写成协议行；失败只记 stderr（事件丢一次由后续请求补齐）。
struct JsonLineEventSink {
    out: SharedOut,
}

impl EventSink for JsonLineEventSink {
    fn emit(&self, event: &str, payload: Value) {
        write_message(
            &self.out,
            json!({"type": "event", "event": event, "payload": payload}),
        );
    }
}

/// 写一行 JSON 并立即 flush：宿主按行读取，攒在缓冲区里等于「事件永远不来」。
fn write_message(out: &SharedOut, message: Value) {
    let line = match serde_json::to_string(&message) {
        Ok(line) => line,
        Err(err) => {
            eprintln!("协议消息序列化失败：{err}");
            return;
        }
    };
    let mut stdout = out.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Err(err) = writeln!(stdout, "{line}").and_then(|()| stdout.flush()) {
        eprintln!("协议消息写入失败：{err}");
    }
}

/// 正在处理中的请求数：stdin EOF 后必须等它们全部写完响应再退出，
/// 否则 `printf … | daemon` 这种一口气喂完再关管道的用法会丢结果。
struct Inflight {
    count: Mutex<usize>,
    done: Condvar,
}

impl Inflight {
    fn new() -> Self {
        Self { count: Mutex::new(0), done: Condvar::new() }
    }

    fn begin(&self) {
        *self.count.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) += 1;
    }

    fn end(&self) {
        let mut count = self.count.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        *count = count.saturating_sub(1);
        self.done.notify_all();
    }

    fn wait_zero(&self) {
        let mut count = self.count.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        while *count > 0 {
            count = self.done.wait(count).unwrap_or_else(|poisoned| poisoned.into_inner());
        }
    }
}

#[derive(Deserialize)]
struct Request {
    /// 宿主生成的请求号；原样回传（不做类型假设，数字/字符串都接受）
    id: Value,
    entry: String,
    #[serde(default)]
    args: Value,
}

fn command_and_params(args: &Value) -> (String, Value) {
    let command = args.get("command").and_then(Value::as_str).unwrap_or("").to_string();
    let params = args.get("params").cloned().unwrap_or_else(|| json!({}));
    (command, params)
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// 宠物域信封（与 `src-tauri` 的实现同形；错误码是宠物域自己的 `pet.*`）。
fn pet_envelope(result: pet_core::PetResult<Value>, now: u64) -> Value {
    let trace_id = format!("pet-{now}");
    match result {
        Ok(data) => json!({"ok": true, "data": data, "traceId": trace_id}),
        Err(error) => json!({
            "ok": false,
            "error": {"code": error.code.as_str(), "message": error.message},
            "traceId": trace_id,
        }),
    }
}

/// 把 `CoreResult` 序列化成契约信封；序列化失败兜底成 internal。
fn core_envelope(result: gently_core::CoreResult<Value>, now: u64) -> Value {
    serde_json::to_value(&result).unwrap_or_else(|err| {
        json!({
            "ok": false,
            "error": {"code": "common.internal", "message": format!("信封序列化失败：{err}")},
            "traceId": format!("daemon-{now}"),
        })
    })
}

fn handle_request(
    request: Request,
    core: Arc<CoreContext>,
    pet: Arc<Mutex<PetEngine>>,
    out: SharedOut,
) {
    let now = now_ms();
    let value = match request.entry.as_str() {
        "core_invoke" => {
            let (command, params) = command_and_params(&request.args);
            let result = gently_core::dispatch(&core, &command, params);
            core_envelope(result, now)
        }
        "pet_invoke" => {
            let (command, params) = command_and_params(&request.args);
            let result = {
                let mut engine = pet.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
                pet_core::dispatch(&mut engine, &command, params, now)
            };
            pet_envelope(result, now)
        }
        other => {
            write_message(
                &out,
                json!({"id": request.id, "ok": false, "error": format!("未知入口：{other}")}),
            );
            return;
        }
    };
    write_message(&out, json!({"id": request.id, "ok": true, "value": value}));
}

fn flush_pet(pet: &Arc<Mutex<PetEngine>>) {
    let mut engine = pet.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Err(err) = engine.flush() {
        eprintln!("退出前写回宠物资料失败：{}", err.message);
    }
}

fn parse_default_data_dir() -> Option<PathBuf> {
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--default-data-dir" {
            return args.next().map(PathBuf::from);
        }
    }
    None
}

fn main() {
    let Some(default_base) = parse_default_data_dir() else {
        eprintln!("用法：gently-core-daemon --default-data-dir <目录>");
        std::process::exit(2);
    };

    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|dir| dir.to_path_buf()));
    let env_override = std::env::var("GENTLY_DATA_DIR").ok();
    let (paths, source) = gently_core::paths::resolve_data_paths(
        &default_base,
        exe_dir.as_deref(),
        env_override.as_deref(),
    );
    eprintln!("守护进程数据目录：{}（来源 {source:?}）", paths.data.display());
    if let Err(err) = paths.ensure() {
        eprintln!("创建数据目录失败：{err}");
    }

    let _log_guard = gently_core::logging::init_to_stderr(
        &std::env::var("GENTLY_LOG").unwrap_or_else(|_| gently_core::logging::default_level()),
        Some(&paths.logs),
    )
    .ok()
    .flatten();

    let out: SharedOut = Arc::new(Mutex::new(std::io::stdout()));
    let sink = Arc::new(JsonLineEventSink { out: Arc::clone(&out) });

    let pet_dir = paths.data.join("pet");
    let mut core = CoreContext::new(paths)
        .with_events(sink)
        .with_credentials(gently_core::plugin::open_store());

    let db_path = core.paths.db.clone();
    core = match gently_core::Store::open(&db_path) {
        Ok(store) => {
            eprintln!("数据库就绪：{}（schema {}）", db_path.display(), store.schema_version());
            core.with_store(store)
        }
        Err(err) => {
            eprintln!("数据库打开失败，进入降级模式：{}", err.message);
            core.with_store_error(err.message)
        }
    };

    let pet = match PetEngine::open(&pet_dir) {
        Ok(engine) => engine,
        Err(err) => {
            eprintln!("宠物库打开失败，降级为内存引擎：{}", err.message);
            PetEngine::open_in_memory().expect("内存宠物库初始化失败")
        }
    };

    let core = Arc::new(core);
    let pet = Arc::new(Mutex::new(pet));
    let inflight = Arc::new(Inflight::new());

    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let request: Request = match serde_json::from_str(line) {
            Ok(request) => request,
            Err(err) => {
                eprintln!("无法解析请求行：{err}");
                continue;
            }
        };

        if request.entry == "shutdown" {
            flush_pet(&pet);
            write_message(&out, json!({"id": request.id, "ok": true, "value": null}));
            break;
        }

        inflight.begin();
        let core = Arc::clone(&core);
        let pet = Arc::clone(&pet);
        let out = Arc::clone(&out);
        let pending = Arc::clone(&inflight);
        std::thread::spawn(move || {
            handle_request(request, core, pet, out);
            pending.end();
        });
    }

    /* stdin 关闭（宿主退出/管道结束）：等正在处理的请求写完，再把宠物资料落盘。
       这里不设上限：请求本身就是有限工作量，提前退出只会让宿主拿到半截结果。 */
    inflight.wait_zero();
    flush_pet(&pet);
    std::thread::sleep(Duration::from_millis(10));
}
