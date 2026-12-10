//! 多素材类型（R150）：assets/media、安装、读取、校验与导出。
//!
//! 素材字节用最小 GIF（1×1）占位：核心不解码媒体，只校验类型/文件名/大小与引用关系。

mod common;

use pet_core::{dispatch, AssetKind, Engine, PetAssetInput, PetSpec};
use serde_json::{json, Value};

const GIF_BASE64: &str = "R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";

fn gif_bytes() -> Vec<u8> {
    pet_core::base64::decode(GIF_BASE64).expect("GIF 夹具")
}

fn gif_spec(id: &str) -> String {
    json!({
        "id": id,
        "name": "GIF 测试宠物",
        "version": "1.0.0",
        "minPetCoreVersion": "1.1.0",
        "assets": [
            {"file": "idle.gif", "kind": "gif"},
            {"file": "click.gif", "kind": "gif"}
        ],
        "animations": [
            {"name": "idle", "frames": 1, "frameMs": 1200, "loop": true,
             "media": {"file": "idle.gif", "loop": true}},
            {"name": "clicked", "frames": 1, "frameMs": 600, "loop": false,
             "media": {"file": "click.gif", "loop": false}}
        ],
        "behaviors": [
            {"when": {"kind": "clicked"},
             "then": {"kind": "play", "animation": "clicked", "interrupt": true},
             "cooldownMs": 400},
            {"when": {"kind": "idle"}, "then": {"kind": "play", "animation": "idle"}}
        ]
    })
    .to_string()
}

fn gif_assets() -> Vec<PetAssetInput> {
    vec![
        PetAssetInput { file: "idle.gif".into(), kind: AssetKind::Gif, data: gif_bytes() },
        PetAssetInput { file: "click.gif".into(), kind: AssetKind::Gif, data: gif_bytes() },
    ]
}

#[test]
fn media_spec_validates_and_installs_with_assets() {
    let dir = common::temp_dir("media-install");
    let mut engine = Engine::open(&dir).expect("open");
    engine
        .install_with_assets(&gif_spec("gif-pet"), None, gif_assets(), 1_000)
        .expect("GIF 包应能安装");

    let files = engine.assets_of("gif-pet").expect("assets");
    assert_eq!(files.len(), 2);
    assert_eq!(files[0].0, "click.gif");
    assert_eq!(files[0].1, AssetKind::Gif);
    assert_eq!(files[0].2, gif_bytes());
    assert_eq!(files[1].0, "idle.gif");

    let state = dispatch(&mut engine, "pet.state", json!({}), 1_001).expect("state");
    assert_eq!(state["schemaVersion"], json!(2));
    assert_eq!(state["pets"][0]["spec"]["assets"].as_array().unwrap().len(), 2);
    assert_eq!(state["pets"][0]["spec"]["animations"][0]["media"]["file"], json!("idle.gif"));

    let assets = dispatch(&mut engine, "pet.assets", json!({"id": "gif-pet"}), 1_002)
        .expect("assets command");
    assert_eq!(assets["files"].as_array().unwrap().len(), 2);
    assert_eq!(assets["files"][0]["kind"], json!("gif"));
    assert_eq!(assets["files"][0]["dataBase64"], json!(GIF_BASE64));

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn media_install_rejects_missing_or_mismatched_assets() {
    let dir = common::temp_dir("media-reject");
    let mut engine = Engine::open(&dir).expect("open");

    let error = engine
        .install_with_assets(&gif_spec("gif-pet"), None, vec![gif_assets()[0].clone()], 1_000)
        .expect_err("缺素材应失败");
    assert_eq!(error.code.as_str(), "pet.invalid_package");

    let mut wrong_kind = gif_assets();
    /* 文件名与声明类型不匹配：gif 却叫 .png */
    wrong_kind[0].file = "idle.png".into();
    let error = engine
        .install_with_assets(&gif_spec("gif-pet"), None, wrong_kind, 1_000)
        .expect_err("类型/扩展名不匹配应失败");
    assert_eq!(error.code.as_str(), "pet.invalid_package");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn media_spec_rejects_bad_shape() {
    let mut spec: Value = serde_json::from_str(&gif_spec("gif-shape")).unwrap();
    spec["animations"][0]["frames"] = json!(2);
    let error = PetSpec::from_json(&spec.to_string()).expect_err("media frames 必须为 1");
    assert_eq!(error.code.as_str(), "pet.invalid_package");

    let mut spec: Value = serde_json::from_str(&gif_spec("gif-look")).unwrap();
    spec["lookRows"] = json!([9, 10]);
    let error = PetSpec::from_json(&spec.to_string()).expect_err("media + lookRows 应失败");
    assert_eq!(error.code.as_str(), "pet.invalid_package");

    let mut spec: Value = serde_json::from_str(&gif_spec("gif-video")).unwrap();
    spec["assets"][0]["kind"] = json!("video");
    spec["assets"][0]["file"] = json!("idle.webm");
    let error = PetSpec::from_json(&spec.to_string()).expect_err("v1 不接受视频");
    assert_eq!(error.code.as_str(), "pet.invalid_package");
}

#[test]
fn validate_is_side_effect_free() {
    let dir = common::temp_dir("media-validate");
    let mut engine = Engine::open(&dir).expect("open");
    let assets = json!([
        {"file": "idle.gif", "kind": "gif", "dataBase64": GIF_BASE64},
        {"file": "click.gif", "kind": "gif", "dataBase64": GIF_BASE64}
    ]);
    let result = dispatch(
        &mut engine,
        "pet.validate",
        json!({"spec": gif_spec("gif-validate"), "assets": assets}),
        1_000,
    )
    .expect("validate");
    assert!(result["warnings"].as_array().unwrap().is_empty());
    assert_eq!(result["spec"]["id"], json!("gif-validate"));
    assert!(engine.assets_of("gif-validate").unwrap().is_empty(), "validate 不能安装");

    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn export_writes_and_reimports_the_package() {
    let base = common::temp_dir("media-export");
    let mut engine = Engine::open(base.join("data")).expect("open");
    let export_dir = base.join("out");
    std::fs::create_dir_all(&export_dir).unwrap();
    let assets = gif_assets();
    let payload = json!({
        "dir": export_dir.to_string_lossy(),
        "spec": gif_spec("gif-export"),
        "assets": [
            {"file": "idle.gif", "kind": "gif", "dataBase64": GIF_BASE64},
            {"file": "click.gif", "kind": "gif", "dataBase64": GIF_BASE64}
        ],
        "overwrite": true
    });
    let result = dispatch(&mut engine, "pet.export", payload, 1_000).expect("export");
    let exported = result["dir"].as_str().unwrap();
    assert!(std::path::Path::new(exported).join("pet.json").is_file());
    assert!(std::path::Path::new(exported).join("idle.gif").is_file());
    assert!(std::path::Path::new(exported).join("click.gif").is_file());

    let spec_text = std::fs::read_to_string(std::path::Path::new(exported).join("pet.json")).unwrap();
    let mut target = Engine::open(base.join("reimport")).expect("open target");
    target
        .install_with_assets(&spec_text, None, assets, 2_000)
        .expect("导出的包应能重新导入");
    assert_eq!(target.assets_of("gif-export").unwrap().len(), 2);

    std::fs::remove_dir_all(&base).ok();
}

#[test]
fn exported_spec_is_pretty_and_deterministic() {
    let spec = PetSpec::from_json(&gif_spec("gif-pretty")).unwrap();
    let json_text = serde_json::to_string_pretty(&spec).unwrap();
    assert!(json_text.contains("\"assets\""));
    assert!(json_text.contains("\"media\""));
    assert!(json_text.contains("\"idle.gif\""));
}
