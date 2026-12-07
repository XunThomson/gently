//! 用户数据备份 / 恢复的端到端测试：导出 zip → 恢复 → 新目录可打开且指针已写。

mod common;

use gently_core::commands::dispatch;
use gently_core::paths::read_data_location;
use gently_core::{AppPaths, CoreContext, Store};
use serde_json::json;

fn call(ctx: &CoreContext, command: &str, params: serde_json::Value) -> serde_json::Value {
    serde_json::to_value(dispatch(ctx, command, params)).unwrap()
}

#[test]
fn exports_and_restores_a_backup_into_a_new_data_dir() {
    let base = common::temp_dir("backup-base");
    let paths = AppPaths::resolve(&base);
    paths.ensure().unwrap();
    let store = Store::open(&paths.db).unwrap();
    let ctx = CoreContext::new(paths.clone()).with_store(store);

    // 放进一条可验证的数据：收藏一首曲目
    let saved = call(
        &ctx,
        "library.favorites.set",
        json!({
            "ref": {"id": "demo:1", "source": "demo", "sourceTrackId": "1"},
            "favorite": true,
            "track": {"id": "1", "title": "备份测试曲目", "artist": "tester", "album": "", "duration": "0:10", "durationSec": 10, "source": "demo", "gradient": "", "tags": []}
        }),
    );
    assert_eq!(saved["ok"], json!(true), "{saved}");

    let out_dir = common::temp_dir("backup-out");
    let exported = call(
        &ctx,
        "backup.export",
        json!({"dir": out_dir.to_string_lossy(), "ui": {"themeMode": "dark"}}),
    );
    assert_eq!(exported["ok"], json!(true), "{exported}");
    let zip_path = exported["data"]["path"].as_str().unwrap().to_string();
    assert!(std::path::Path::new(&zip_path).is_file(), "{zip_path}");
    assert_eq!(exported["data"]["credentialsIncluded"], json!(false));

    let imported = call(&ctx, "backup.import", json!({"path": zip_path}));
    assert_eq!(imported["ok"], json!(true), "{imported}");
    let target = imported["data"]["target"].as_str().unwrap().to_string();
    assert_eq!(imported["data"]["requiresRestart"], json!(true));
    assert!(std::path::Path::new(&target).join("gently.db").is_file(), "{target}");
    // 恢复的 UI 偏好原样带回（前端自己写回 localStorage）
    assert_eq!(imported["data"]["ui"]["themeMode"], json!("dark"));

    // 指针已写到当前数据根：下次启动会从恢复出来的目录读
    assert_eq!(read_data_location(&paths.meta.pointer_home).as_deref(), Some(std::path::Path::new(&target)));

    // 恢复出来的库可以打开，且收藏还在
    let restored = Store::open(&std::path::Path::new(&target).join("gently.db")).unwrap();
    let page = restored.list_favorites(50, None).unwrap();
    assert_eq!(page.items.len(), 1);
    assert_eq!(page.items[0].stored.track["title"], json!("备份测试曲目"));
}

#[test]
fn rejects_a_zip_that_has_no_backup_data() {
    let base = common::temp_dir("backup-empty-base");
    let paths = AppPaths::resolve(&base);
    paths.ensure().unwrap();
    let ctx = CoreContext::new(paths);

    let empty = common::temp_dir("backup-empty-zip");
    let zip_path = empty.join("not-a-backup.zip");
    let file = std::fs::File::create(&zip_path).unwrap();
    let mut zip = zip::ZipWriter::new(file);
    zip.start_file("hello.txt", zip::write::FileOptions::default()).unwrap();
    use std::io::Write;
    zip.write_all(b"not a backup").unwrap();
    zip.finish().unwrap();

    let value = call(&ctx, "backup.import", json!({"path": zip_path.to_string_lossy()}));
    assert_eq!(value["ok"], json!(false), "{value}");
    assert_eq!(value["error"]["code"], json!("common.invalid_argument"));
}
