//! 开发工具：把某个目录扫进**当前数据目录**的本地曲库（走核心的 `library.local.scan`）。
//!
//! 用途：给迁移切片造「可搜索、可点播」的真实数据——写入路径与产品完全一致，
//! 不经过任何假数据分支。
//!
//! ```bash
//! GENTLY_DATA_DIR=%TEMP%\gently-bevy-demo cargo run --manifest-path ui-bevy/Cargo.toml \
//!     --example seed -- <音频目录>
//! ```

use gently_core::CoreResult;
use gently_ui_bevy::core_bridge;
use serde_json::json;

fn main() {
    let Some(dir) = std::env::args().nth(1) else {
        eprintln!("用法：cargo run --example seed -- <音频目录>");
        std::process::exit(2);
    };

    let core = core_bridge::open_core().unwrap_or_else(|err| {
        eprintln!("核心打不开：{err}");
        std::process::exit(1);
    });

    match gently_core::dispatch(
        &core,
        "library.local.scan",
        json!({ "dirs": [dir], "recursive": true }),
    ) {
        CoreResult::Ok { data, .. } => println!("扫描完成：{data}"),
        CoreResult::Err { error, .. } => {
            eprintln!("扫描失败：{} {}", error.code.as_str(), error.message);
            std::process::exit(1);
        }
    }
}
