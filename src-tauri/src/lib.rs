//! Tauri 适配层：**只做三件事**——建状态、暴露唯一入口命令、把事件接出去。
//!
//! 业务逻辑一律在核心 crate 里（都不依赖 tauri，可 `cargo test` 快速迭代）。
//! 现在有**两个引擎**（ADR 0010）：`gently-core`（音乐数据）与 `pet-core`（宠物），
//! 互不依赖；本层各暴露一个入口命令，UI 是可替换的宿主。
//!
//! 关于「一个命令 vs N 个命令」：Tauri 的命令名取自 Rust 函数名，
//! 无法表达契约里的 `plugin.import` 这种点号名字，而契约名是跨语言 ABI。
//! 因此每个引擎只注册**一个**入口命令，由核心按契约名路由：
//! `core_invoke` → `gently_core::dispatch`，`pet_invoke` → `pet_core::dispatch`。

pub mod importer;
pub mod integrity;
pub mod native_dialog;
pub mod pet_watch;
pub mod playback;
pub mod startup_guard;
pub mod state;
pub mod web_login;

use std::sync::{Arc, Mutex};

use gently_core::{logging, CoreContext, Store};
use tauri::Manager;

use crate::state::{AppState, TauriEventSink};

/// 唯一入口：`invoke('core_invoke', { command, params })`。
///
/// - 参数名用单词（`command` / `params`），避开 Tauri 的大小写转换规则；
/// - 处理放到阻塞线程池：core 里是同步的 SQLite/文件操作，不应占用异步运行时；
/// - 返回值始终是契约信封（`{ok,data|error,traceId}`），只有序列化失败才会 reject——
///   前端桥接层把 reject 归为 `common.internal`。
#[tauri::command]
async fn core_invoke(
    state: tauri::State<'_, AppState>,
    command: String,
    params: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let core = Arc::clone(&state.core);
    let params = params.unwrap_or_else(|| serde_json::Value::Object(Default::default()));

    let result = tauri::async_runtime::spawn_blocking(move || gently_core::dispatch(&core, &command, params))
        .await
        .map_err(|err| format!("命令执行被中止：{err}"))?;

    envelope_to_json(result)
}

/// 宠物域唯一入口：`invoke('pet_invoke', { command, params })`。
///
/// 与 `core_invoke` 并列，**不是**它的分支：两个引擎各自一个入口，
/// 路由都在各自的 crate 里（`pet_core::dispatch`）。时间在这里取（宿主职责），
/// 核心因此不需要读时钟——测试传固定值就能复现。
/// 系统目录选择器：返回选中的绝对路径；取消返回空数组。
///
/// 与 `core_invoke` 并列的宿主命令，不进入核心契约（系统 UI 是宿主职责）。
#[tauri::command]
fn pick_directory(multiple: Option<bool>) -> Result<Vec<String>, String> {
    native_dialog::pick_directories(multiple.unwrap_or(false))
}

#[tauri::command]
async fn pet_invoke(
    state: tauri::State<'_, AppState>,
    command: String,
    params: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let pet = Arc::clone(&state.pet);
    let params = params.unwrap_or_else(|| serde_json::Value::Object(Default::default()));
    let now_ms = now_ms();

    tauri::async_runtime::spawn_blocking(move || {
        let mut engine = pet.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        /* 走动门控（R139）：宿主在**同进程**里读当前动画的位移能力，不新增命令/事件。
           只对 `pet.tick` 记——其它命令不改变动画。 */
        let tick_pet_id = if command == "pet.tick" {
            params.get("petId").and_then(serde_json::Value::as_str).map(str::to_string)
        } else {
            None
        };
        let result = pet_core::dispatch(&mut engine, &command, params, now_ms);
        if let Some(id) = tick_pet_id {
            pet_watch::note_motion(engine.motion(&id));
        }
        pet_envelope(result)
    })
    .await
    .map_err(|err| format!("宠物命令执行被中止：{err}"))
}

/// 宠物域信封（与音乐核心**同一形状**，但错误码是宠物域自己的 `pet.*`）。
fn pet_envelope(result: pet_core::PetResult<serde_json::Value>) -> serde_json::Value {
    let trace_id = format!("pet-{}", now_ms());
    match result {
        Ok(data) => serde_json::json!({ "ok": true, "data": data, "traceId": trace_id }),
        Err(error) => serde_json::json!({
            "ok": false,
            "error": { "code": error.code.as_str(), "message": error.message },
            "traceId": trace_id,
        }),
    }
}

/// 当前毫秒时间戳（宿主提供时间，核心不读时钟）。
fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// 把 `CoreResult` 序列化成信封；序列化失败（理论上不会）兜底成 internal 错误。
fn envelope_to_json<T: serde::Serialize>(result: gently_core::CoreResult<T>) -> Result<serde_json::Value, String> {
    if let Ok(value) = serde_json::to_value(&result) {
        return Ok(value);
    }
    serde_json::to_value(gently_core::CoreResult::<()>::from_error(
        gently_core::CoreError::internal("信封序列化失败"),
    ))
    .map_err(|err| err.to_string())
}

/// 运行时创建窗口的 WebView2 参数。
///
/// **必须与 `tauri.conf.json` 里各窗口的 `additionalBrowserArgs` 逐字节一致**：
/// Windows WebView2 要求同一进程内窗口的这组参数相同，不一致时新建窗口会直接报
/// `HRESULT(0x8007139F)`，而且没有任何可用日志。R150 实测踩过（见 gotchas G99）。
///
/// 所有会动态创建的窗口（宠物、宠物设置、开发面板、插件浏览器登录窗口）都必须使用这一份，
/// 不能各自复制字符串；下面的测试会读取 `tauri.conf.json` 与 `tauri.pet.conf.json`
/// 校验它们仍与配置一致。
pub(crate) const WEBVIEW_BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding";

/// debug 构建：在 setup 阶段创建宠物与宠物设置窗口。
///
/// 宠物 2.0 是开发态功能，生产构建的 `tauri.conf.json` 不再预置这两个窗口；
/// 普通宠物窗口改由 debug 构建在运行时创建（`pet:dev` 的独立配置若已带窗口则跳过）。
/// 生产构建因此不会在启动时创建宠物窗口；宿主二进制中的 pet-core 仍由 Cargo 依赖携带，
/// 彻底从二进制剔除需要单独的 Cargo feature（不在本轮范围内）。
#[cfg(debug_assertions)]
fn install_pet_windows(app: &tauri::AppHandle) {
    if app.get_webview_window("pet").is_none() {
        let result = tauri::WebviewWindowBuilder::new(
            app,
            "pet",
            tauri::WebviewUrl::App("index.html?window=pet".into()),
        )
        .title("gently 宠物")
        .inner_size(200.0, 160.0)
        .transparent(true)
        .visible(false)
        .focused(false)
        .resizable(false)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .additional_browser_args(WEBVIEW_BROWSER_ARGS)
        .build();
        if let Err(err) = result {
            tracing::warn!(%err, "宠物窗口创建失败（开发态功能不可用）");
        }
    }

    if app.get_webview_window("pet-panel").is_none() {
        let result = tauri::WebviewWindowBuilder::new(
            app,
            "pet-panel",
            tauri::WebviewUrl::App("index.html?window=pet-panel".into()),
        )
        .title("gently 宠物面板")
        .inner_size(360.0, 520.0)
        .min_inner_size(320.0, 360.0)
        .transparent(true)
        .center()
        .visible(false)
        .focused(true)
        .resizable(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(false)
        .additional_browser_args(WEBVIEW_BROWSER_ARGS)
        .build();
        if let Err(err) = result {
            tracing::warn!(%err, "宠物设置窗口创建失败（开发态功能不可用）");
        }
    }
}

/// debug 构建：在 setup 阶段创建隐藏的开发面板窗口。
///
/// 必须与其它窗口一样在主线程创建，并显式带上同一份 `additionalBrowserArgs`。
/// 创建失败只记日志、不阻塞应用启动（开发工具坏了不该让正式功能起不来）。
#[cfg(debug_assertions)]
fn install_pet_dev_panel(app: &tauri::AppHandle) {
    const LABEL: &str = "pet-dev-panel";
    if app.get_webview_window(LABEL).is_some() {
        return;
    }
    let result = tauri::WebviewWindowBuilder::new(
        app,
        LABEL,
        tauri::WebviewUrl::App("index.html?window=pet-dev-panel".into()),
    )
    .title("gently Pet Studio")
    .inner_size(1100.0, 780.0)
    .min_inner_size(820.0, 560.0)
    .resizable(true)
    .decorations(true)
    .visible(false)
    .position(40.0, 80.0)
    .additional_browser_args(WEBVIEW_BROWSER_ARGS)
    .build();
    if let Err(err) = result {
        tracing::warn!(%err, "宠物开发面板窗口创建失败（开发工具不可用）");
    }
}

/// 宿主命令：**重启应用**（数据目录迁移后由设置页调用）。
///
/// 为什么必须在宿主侧：核心不认识「进程」，重启只能由 Tauri 发起；
/// `request_restart` 会走正常的退出流程（把库关好、日志 flush），比 `std::process::exit` 安全。
#[tauri::command]
fn app_restart(app: tauri::AppHandle) {
    app.request_restart();
}

/// 宿主命令：**同步播放通知 / 前台服务 / 通知栏歌词 / 锁屏进度**（Android，P2 / P4 / R117）。
///
/// 前端在「开始 / 暂停 / 换歌 / 换歌词行 / **拖了进度**」时调一次
/// （`services/playbackBanner.service.ts`），不是每秒调用——播放位置只作为**显示值**给锁屏，
/// 原生不据此计时，播放状态与进度仍以前端 store 为唯一权威。
/// 桌面端与浏览器里这条命令要么不存在、要么是空操作，前端只在手机宿主上调用。
#[tauri::command]
fn playback_banner(
    active: bool,
    title: String,
    artist: String,
    playing: bool,
    line: String,
    position: i64,
    duration: i64,
) -> Result<(), String> {
    playback::update(active, &title, &artist, playing, &line, position, duration)
}

/// 宿主命令：**从手机导入音频**（Android，P3）。
///
/// 调 Kotlin 的 SAF 选择器，选中的文件被拷进应用私有目录，返回
/// `{imported, failed, cancelled, dir}`；前端拿到 `dir` 之后用核心的
/// `library.local.scan` 入库（核心只做「给目录、扫出入库」）。
/// 这是**用户动作**触发的：不点按钮不会弹任何系统界面。
#[tauri::command]
async fn import_audio() -> Result<importer::ImportOutcome, String> {
    importer::pick_audio().await
}

/// 宿主命令：**选择目录并导入音频**（Android，R139 / R141）。
///
/// 与 `import_audio` 的区别只在「怎么拿到 URI」：目录选择后按 `recursive`
/// 决定是否进入子目录，再收集音频；拷贝/进度/扩展名筛选复用同一个 Kotlin `importUris`。
#[tauri::command]
async fn import_audio_dir(recursive: Option<bool>) -> Result<importer::ImportOutcome, String> {
    importer::pick_directory(recursive.unwrap_or(true)).await
}

/// 宿主命令：**导入副本的落点目录**（Android，P3 余项 · R119）。
///
/// 界面要能列出「哪些本地曲目是导入进来的副本」并让用户一键清理，
/// 而判断依据是路径前缀——这个目录只有原生知道（`filesDir` 随包名/用户变化）。
/// 桌面端回空串：那边没有「导入副本」这回事，前端因此不会显示清理入口。
#[tauri::command]
fn imported_dir() -> Result<String, String> {
    importer::import_dir()
}

/// 宿主命令：**这次导入到哪了**（Android，P3 余项 · R136）。
///
/// 拷几个大文件可能几十秒，界面要有「到哪了」。进度由 Kotlin 侧维护，
/// 这里只读快照——Kotlin → Rust 没有回调通道，而 Rust → Kotlin 是现成的，
/// 所以前端在导入期间轮询本命令（250ms 一次）。
/// 桌面端 / 浏览器回 `{active:false}`（那边没有系统文件选择器这条路）。
#[tauri::command]
fn import_progress() -> Result<importer::ImportProgress, String> {
    importer::progress()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        /* 播放通知插件：Android 注册 Kotlin 侧 PlaybackPlugin（前台服务保活），
           其它平台是空插件——桌面端因此不需要任何 cfg 分支 */
        .plugin(playback::plugin())
        /* 导入插件：Android 注册 Kotlin 侧 ImportPlugin（SAF 选文件），其它平台是空插件 */
        .plugin(importer::plugin())
        .setup(|app| {
            /* 数据目录：三种来源按优先级裁决（`paths::resolve_data_paths`）——
               环境变量 > 迁移指针 > 便携版（exe 同目录有 `portable.txt`）> 系统默认。
               拿不到默认位置就用临时目录兜底，保证应用能起来（诊断页会显示真实路径）。 */
            let default_base = match app.path().app_data_dir() {
                Ok(base) => base,
                Err(err) => {
                    // 日志还没初始化，只能先用 stderr
                    eprintln!("无法获取应用数据目录，回退到临时目录：{err}");
                    std::env::temp_dir().join("gently")
                }
            };
            let exe_dir = std::env::current_exe()
                .ok()
                .and_then(|exe| exe.parent().map(|dir| dir.to_path_buf()));

            /* 安装根目录（R149）：发行版首次启动时，如果 exe 目录可写、没有 portable
               / 已有数据目录、默认位置也还没有数据库，就把 **exe 所在目录**记为根，
               用户数据落在 `<exe>/data`。这样安装器让用户选的安装目录就是 root。
               `debug_assertions` 下不做：`tauri dev` 不该把数据写进 target/debug。 */
            if !cfg!(debug_assertions) {
                if let Some(dir) = exe_dir.as_deref() {
                    let has_existing_data = default_base.join("gently.db").is_file();
                    if !has_existing_data
                        && !dir.join(gently_core::paths::PORTABLE_MARKER).is_file()
                        && gently_core::paths::read_root_marker(dir).is_none()
                    {
                        let probe = dir.join(".gently-root-probe");
                        if std::fs::write(&probe, b"ok").is_ok() {
                            let _ = std::fs::remove_file(&probe);
                            if let Err(err) = gently_core::paths::write_root_marker(dir, dir) {
                                eprintln!("写入安装根目录标记失败（继续用系统默认目录）：{err}");
                            } else {
                                eprintln!("安装根目录：{}（用户数据在 data/ 下）", dir.display());
                            }
                        }
                    }
                }
            }

            let env_override = std::env::var("GENTLY_DATA_DIR").ok();
            let (paths, source) = gently_core::paths::resolve_data_paths(
                &default_base,
                exe_dir.as_deref(),
                env_override.as_deref(),
            );
            eprintln!("数据目录：{}（来源 {source:?}）", paths.data.display());
            if let Err(err) = paths.ensure() {
                eprintln!("创建数据目录失败：{err}");
            }

            // 日志：控制台 + 按天落盘（`<data>/logs/`，保留 7 天）。guard 必须活到进程结束，
            // 否则后台写线程会被提前丢弃——因此挂到 AppState 里。
            let log_guard =
                logging::init(&std::env::var("GENTLY_LOG").unwrap_or_else(|_| logging::default_level()), Some(&paths.logs))
                    .ok()
                    .flatten();
            if let Some(dir) = paths.logs.to_str() {
                tracing::debug!(dir, "日志已初始化");
            }

            /* 进程完整性级别（Windows MIC）：这是「WebView2 起不来」和「日志不落盘」
               的常见根因。标准令牌带 `NEW_PROCESS_MIN`，Low 的 exe 即使用普通终端
               启动也会是 Low——只修 esbuild 不够，必须同时修工作区/构建产物的标签。 */
            let integrity = integrity::current();
            tracing::info!(integrity = integrity.label(), rid = ?integrity.rid(), "进程完整性级别");
            if integrity.is_low() {
                tracing::error!(
                    "进程以 Low 完整性级别运行：WebView2 无法初始化，日志与配置也可能无法落盘。\
                     请从普通 PowerShell 启动，并在管理员终端修复工作区与构建产物的完整性标签\
                     （参见 scripts/check-integrity.ps1）。"
                );
            }

            let sink = Arc::new(TauriEventSink::new(app.handle().clone()));
            // 凭据落**系统凭据库**（Windows Credential Manager）；不可用时 `open_store()`
            // 会退回内存实现并留一条 warn——界面上的凭据提示据此说明「重启后是否还在」。
            // 宠物数据目录要在 `paths` 被移动进 CoreContext **之前**算出来
            let pet_dir = paths.data.join("pet");
            let mut core = CoreContext::new(paths)
                .with_events(sink)
                .with_credentials(gently_core::plugin::open_store());

            // 数据库打不开时不阻塞启动：核心能力降级，诊断页显示原因
            let db_path = core.paths.db.clone();
            core = match Store::open(&db_path) {
                Ok(store) => {
                    tracing::info!(db = %db_path.display(), version = store.schema_version(), "数据库就绪");
                    core.with_store(store)
                }
                Err(err) => {
                    tracing::error!(%err, db = %db_path.display(), "数据库打开失败，进入降级模式");
                    core.with_store_error(err.message)
                }
            };

            /* 宠物核心：**独立引擎、独立库**（`<data>/pet/pet.db`），与音乐核心互不依赖。
               打不开时不阻塞启动（宠物是可选扩展）：降级为内存引擎，界面诊断会显示真实路径。 */
            let pet = match pet_core::Engine::open(&pet_dir) {
                Ok(engine) => {
                    tracing::info!(dir = %pet_dir.display(), "宠物核心就绪");
                    engine
                }
                Err(err) => {
                    tracing::error!(code = err.code.as_str(), message = %err.message, "宠物库打开失败，降级为内存引擎");
                    pet_core::Engine::open_in_memory().unwrap_or_else(|_| {
                        // 理论上不会失败（内存库）；真失败也不想把整个应用带崩
                        unreachable!("内存宠物库初始化失败")
                    })
                }
            };

            app.manage(AppState {
                core: Arc::new(core),
                pet: Arc::new(Mutex::new(pet)),
                _log_guard: log_guard,
            });

            /* 宠物「看向鼠标」：宿主轮询全局光标（Windows），方向变了才发事件给宠物窗口。
               非 Windows 平台这里什么都不做（宠物退化成像素动画，不报错）。 */
            #[cfg(debug_assertions)]
            install_pet_windows(app.handle());
            /* 宠物「看向鼠标」只服务开发态宠物窗口；生产没有宠物窗口，不必轮询全局光标。 */
            #[cfg(debug_assertions)]
            pet_watch::install(app.handle().clone());
            /* 开发面板：debug 构建在 setup 阶段建好隐藏窗口（主线程建窗才可靠）。 */
            #[cfg(debug_assertions)]
            install_pet_dev_panel(app.handle());
            /* 启动看门狗：WebView2 环境坏掉时主窗口可能永远不出现，至少给用户一条可执行的提示。
               Low 完整性直接给出专门提示——那比「修复 WebView2 Runtime」更准确。 */
            startup_guard::install(app.handle().clone(), integrity);

            /* 主窗口关掉 = 应用退出。
               为什么需要特意接：桌面歌词窗口与宠物窗口是**在同一进程里的独立窗口**，
               Tauri 只在「所有窗口都关了」时才退出事件循环——主窗口一关，隐藏的歌词窗口
               和（可能正在显示的）宠物窗口还活着，进程就会变成一个点不到、也退不掉的幽灵。
               这里把「关主窗口」明确解释成「退出应用」，宠物窗口跟着一起收。 */
            if let Some(main) = app.get_webview_window("main") {
                let handle = app.handle().clone();
                main.on_window_event(move |event| {
                    if matches!(event, tauri::WindowEvent::Destroyed) {
                        handle.exit(0);
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            core_invoke,
            pet_invoke,
            app_restart,
            playback_banner,
            import_audio,
            import_audio_dir,
            imported_dir,
            import_progress,
            pick_directory,
            web_login::web_login
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            /* 退出时把宠物资料写回：`tick` 是写后置的（每 200 帧一次），不 flush 会丢掉
               最近约 10 秒的游走状态。好感/饱食是交互即时写的，本来就不会丢——
               这里补的是「不让最后一小段白跑」。失败只记日志：退出路径不该被数据层拦住。 */
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(state) = app.try_state::<AppState>() {
                    let pet = Arc::clone(&state.pet);
                    // 先把锁拿出来的结果放进变量：`if let Ok(..) = pet.lock()` 的临时值
                    // 会活到整段结束，`pet` 反而先被 drop（借用检查器会拦住）
                    let locked = pet.lock();
                    if let Ok(mut engine) = locked {
                        match engine.flush() {
                            Ok(()) => tracing::debug!("宠物资料已写回"),
                            Err(err) => {
                                tracing::warn!(code = err.code.as_str(), "退出前写回宠物资料失败")
                            }
                        }
                    }
                }
            }
        });
}

#[cfg(test)]
mod window_config_tests {
    use super::WEBVIEW_BROWSER_ARGS;

    fn configured_windows(config: &serde_json::Value) -> &[serde_json::Value] {
        config["app"]["windows"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    #[test]
    fn all_tauri_windows_use_the_same_browser_args() {
        for (name, text) in [
            ("tauri.conf.json", include_str!("../tauri.conf.json")),
            ("tauri.pet.conf.json", include_str!("../tauri.pet.conf.json")),
        ] {
            let config: serde_json::Value = serde_json::from_str(text).expect("配置是合法 JSON");
            let windows = configured_windows(&config);
            assert!(!windows.is_empty(), "{name} 没有窗口配置");
            for window in windows {
                assert_eq!(
                    window.get("additionalBrowserArgs").and_then(|value| value.as_str()),
                    Some(WEBVIEW_BROWSER_ARGS),
                    "{name} 的窗口 {:?} 与运行时窗口的 WebView2 参数不一致；改参数时两侧必须同步（G99）",
                    window.get("label").and_then(|value| value.as_str())
                );
            }
        }
    }

    #[test]
    fn production_window_table_excludes_pet_windows() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).expect("配置是合法 JSON");
        let labels: Vec<&str> = configured_windows(&config)
            .iter()
            .filter_map(|window| window.get("label").and_then(|value| value.as_str()))
            .collect();
        assert!(labels.contains(&"main"), "主窗口必须在生产窗口表里");
        assert!(
            !labels.contains(&"pet") && !labels.contains(&"pet-panel"),
            "宠物 2.0 是开发态功能；生产配置不应预置宠物窗口"
        );
    }

    #[test]
    fn plugin_login_window_is_in_the_default_capability() {
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/default.json"))
                .expect("capability 是合法 JSON");
        let windows = capability["windows"].as_array().expect("capability.windows 是数组");
        assert!(
            windows
                .iter()
                .filter_map(|value| value.as_str())
                .any(|label| label == "plugin-web-login"),
            "plugin-web-login 必须出现在 capabilities/default.json 中（G30）"
        );
    }
}


