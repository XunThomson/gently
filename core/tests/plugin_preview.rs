//! `plugin.preview` 的集成测试：安装链路的第一步必须**只看不写、不执行代码**。

use gently_core::commands::{dispatch, implemented_count, is_implemented};
use gently_core::contract::ErrorCode;
use gently_core::{AppPaths, CoreContext};
use serde_json::json;

mod common;

const SOURCE: &str = r#"
// @id demo-source
// @name 示例音源
// @version 1.0.0
// @author someone
// @description 仅用于测试的模拟插件
// @tags 示例,测试
// @qualities high,standard
// @hosts api.example.com
// @credentials apiKey:API Key:required
async function search(keyword, page) { return []; }
async function getMediaSource(track, quality) { return null; }
"#;

fn ctx() -> CoreContext {
    let dir = common::temp_dir("preview");
    let paths = AppPaths::resolve(dir);
    paths.ensure().expect("建目录");
    CoreContext::new(paths)
}

fn preview(ctx: &CoreContext, mut from: serde_json::Value) -> serde_json::Value {
    // 测试约定：`compat` 写在 from 里（它其实是命令的顶层参数），这里拆出去。
    let compat = from
        .as_object_mut()
        .and_then(|object| object.remove("compat"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false);
    serde_json::to_value(dispatch(
        ctx,
        "plugin.preview",
        json!({ "from": from, "compat": compat }),
    ))
    .unwrap()
}

#[test]
fn paste_source_reports_manifest_permissions_and_credentials() {
    let ctx = ctx();
    let value = preview(&ctx, json!({ "kind": "paste", "content": SOURCE }));

    assert_eq!(value["ok"], json!(true), "{value}");
    let data = &value["data"];
    assert_eq!(data["manifest"]["id"], json!("demo-source"));
    assert_eq!(data["manifest"]["qualities"], json!(["high", "standard"]));
    assert_eq!(data["manifest"]["hosts"], json!(["api.example.com"]));
    assert_eq!(data["manifest"]["tags"], json!(["示例", "测试"]));
    // 声明的 hosts/credentials 必须同时体现在 permissions 上（同意界面据此展示）
    assert_eq!(data["permissions"], json!(["network", "credentials"]));
    assert_eq!(data["credentials"][0]["key"], json!("apiKey"));
    assert_eq!(data["credentials"][0]["required"], json!(true));
    assert_eq!(data["replacesExisting"], json!(false));
    // 能力预扫描结果：预览阶段就能看出这插件能不能搜、能不能取流
    let capabilities = data["manifest"]["capabilities"].as_array().unwrap();
    assert!(capabilities.contains(&json!("search")));
    assert!(capabilities.contains(&json!("getMediaSource")));
}

#[test]
fn preview_never_writes_anything() {
    let ctx = ctx();
    let value = preview(&ctx, json!({ "kind": "paste", "content": SOURCE }));
    assert_eq!(value["ok"], json!(true));

    // 关键约束：preview 只读。插件目录必须仍然为空（落盘发生在 import + 用户同意之后）
    let entries: Vec<_> = std::fs::read_dir(&ctx.paths.plugins).unwrap().collect();
    assert!(entries.is_empty(), "preview 不应写入任何文件");
}

#[test]
fn file_source_is_read_from_disk() {
    let ctx = ctx();
    let path = ctx.paths.data.join("incoming.js");
    std::fs::write(&path, SOURCE).unwrap();

    let value = preview(&ctx, json!({ "kind": "file", "path": path.to_string_lossy() }));
    assert_eq!(value["data"]["manifest"]["id"], json!("demo-source"), "{value}");

    // 不存在的文件 → IO 错误码（library.io_error 是本地读写统一码）
    let missing = preview(&ctx, json!({ "kind": "file", "path": ctx.paths.data.join("nope.js").to_string_lossy() }));
    assert_eq!(missing["error"]["code"], json!("library.io_error"));
}

#[test]
fn dir_source_reads_plugin_json_and_scans_entry() {
    let ctx = ctx();
    let dir = ctx.paths.plugins.join("dir-source");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("plugin.json"),
        r#"{"id":"dir-source","name":"目录包","version":"1.0.0","author":"someone","entry":"main.js","qualities":["lossless"]}"#,
    )
    .unwrap();
    std::fs::write(dir.join("main.js"), "async function search(k) { return []; }\n").unwrap();

    let value = preview(&ctx, json!({ "kind": "dir", "path": dir.to_string_lossy() }));
    assert_eq!(value["ok"], json!(true), "{value}");
    assert_eq!(value["data"]["manifest"]["entry"], json!("main.js"));
    assert_eq!(value["data"]["manifest"]["qualities"], json!(["lossless"]));
    assert_eq!(value["data"]["manifest"]["capabilities"], json!(["search"]));

    // 同 id 目录已存在 → 覆盖提示（同意界面要明确告诉用户会替换）
    assert_eq!(value["data"]["replacesExisting"], json!(true));

    let no_manifest = ctx.paths.plugins.join("empty-dir");
    std::fs::create_dir_all(&no_manifest).unwrap();
    let err = preview(&ctx, json!({ "kind": "dir", "path": no_manifest.to_string_lossy() }));
    assert_eq!(err["error"]["code"], json!("plugin.invalid_manifest"));
}

#[test]
fn dir_without_plugin_json_uses_its_single_script() {
    // 社区里从仓库 clone 下来的插件常常只有一个 .js：不该因为缺 plugin.json 就拒绝。
    let ctx = ctx();
    let dir = ctx.paths.plugins.join("single-script");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("index.js"),
        "module.exports = { platform: 'single', version: '1.0.0', name: '单文件目录', async search() { return []; }, async getMediaSource() { return null; } };\n",
    )
    .unwrap();

    let value = preview(&ctx, json!({ "kind": "dir", "path": dir.to_string_lossy(), "compat": true }));
    assert_eq!(value["ok"], json!(true), "{value}");
    assert_eq!(value["data"]["manifest"]["entry"], json!("index.js"));
}

#[test]
fn dir_with_several_scripts_asks_for_an_entry_instead_of_guessing() {
    let ctx = ctx();
    let dir = ctx.paths.plugins.join("many-scripts");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("a.js"), "module.exports = {};\n").unwrap();
    std::fs::write(dir.join("b.js"), "module.exports = {};\n").unwrap();

    let value = preview(&ctx, json!({ "kind": "dir", "path": dir.to_string_lossy(), "compat": true }));
    assert_eq!(value["error"]["code"], json!("plugin.invalid_manifest"), "{value}");
    let candidates = value["error"]["details"]["candidates"].as_array().unwrap();
    assert!(candidates.contains(&json!("a.js")));
    assert!(candidates.contains(&json!("b.js")));
}

#[test]
fn invalid_source_returns_details_for_the_ui() {
    let ctx = ctx();
    let value = preview(&ctx, json!({ "kind": "paste", "content": "// @name 缺少 id 与版本\n" }));
    assert_eq!(value["error"]["code"], ErrorCode::PluginInvalidSource.as_str(), "{value}");
    let missing = value["error"]["details"]["missing"].as_array().unwrap();
    assert!(missing.contains(&json!("id")));
    assert!(missing.contains(&json!("version")));
}

#[test]
fn every_import_source_kind_is_implemented() {
    let ctx = ctx();
    // 四种本地来源（paste / file / dir / archive）都已实现；url 与 catalog 需要网络与数据库，
    // 覆盖在 tests/subscription.rs 与 tests/plugin_archive.rs。
    // 这里只锁「来源本身不存在时也要给出带路径的具体错误」，而不是含糊的 not_implemented。
    let missing = ctx.paths.plugins.join("does-not-exist.zip");
    let value = preview(&ctx, json!({ "kind": "archive", "path": missing.to_string_lossy() }));
    assert_ne!(
        value["error"]["code"],
        ErrorCode::NotImplemented.as_str(),
        "压缩包导入已实现，不该再报未实现：{value}"
    );
    assert_eq!(value["error"]["code"], ErrorCode::PluginInvalidSource.as_str(), "{value}");
    assert!(value["error"]["details"]["path"].is_string(), "错误里要带上是哪个路径");
}

#[test]
fn too_large_paste_is_rejected() {
    let ctx = ctx();
    let huge = "a".repeat((gently_core::plugin::MAX_SOURCE_BYTES + 1) as usize);
    let value = preview(&ctx, json!({ "kind": "paste", "content": huge }));
    assert_eq!(value["error"]["code"], ErrorCode::InvalidArgument.as_str());
    assert!(value["error"]["details"]["limit"].is_number());
}

#[test]
fn preview_is_registered_as_implemented() {
    assert!(is_implemented("plugin.preview"));
    // R87：+ `system.dataDir` / `system.dataDir.move`；R135：+ `playback.diagnose`
    // R149：+ `backup.export` / `backup.import`
    assert_eq!(implemented_count(), 81);
}
