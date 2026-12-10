//! 命令分发：契约名 → `Engine` 调用（**宿主只有一层薄壳**）。
//!
//! 为什么分发逻辑放在 pet-core 而不是 `src-tauri`：
//! - 与音乐核心**同构**（它也有一个「按契约名路由」的分发函数），宿主两边都只是「转成信封」；
//! - 可以被 `cargo test` 直接测（不需要起 Tauri）；
//! - 命令参数与返回形状是**契约**，必须和 `docs/contracts/pet-core-api.md` 一起演进。
//!
//! 约定：
//! - 参数一律 camelCase（前端直接传对象）；
//! - 时间由**调用方**给（`now_ms`）：宿主用系统时钟，测试用固定值，因此可复现；
//! - 未知命令回 `pet.invalid_argument`（宠物域没有「已登记未实现」的灰度阶段，
//!   清单里有的都实现了；不在清单里的说明调用方拼错了）。

use std::path::PathBuf;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::contract::is_known_command;
use crate::engine::{Engine, PetAssetInput, PetAtlasInput};
use crate::error::{PetError, PetResult};
use crate::profile::{PetProfile, PetProfileLimits};
use crate::sim::Input;
use crate::spec::{AssetKind, PetSpec};
use crate::PlaybackHint;

/// 分发一条宠物命令。
pub fn dispatch(engine: &mut Engine, command: &str, params: Value, now_ms: u64) -> PetResult<Value> {
    if !is_known_command(command) {
        return Err(PetError::invalid_argument(format!(
            "宠物命令未登记：{command}（契约见 docs/contracts/pet-core-api.md）"
        )));
    }

    match command {
        "pet.state" => state(engine, now_ms),
        "pet.tick" => tick(engine, params, now_ms),
        "pet.install" => install(engine, params, now_ms),
        "pet.atlas" => atlas(engine, params),
        "pet.assets" => assets(engine, params),
        "pet.validate" => validate(params),
        "pet.export" => export(params, now_ms),
        "pet.setActive" => set_active(engine, params),
        "pet.interact" => interact(engine, params, now_ms),
        "pet.remove" => remove(engine, params),
        other => Err(PetError::invalid_argument(format!("宠物命令未实现：{other}"))),
    }
}

/// `pet.state`：出战宠物 + 全部已安装宠物（规格 + 资料 + 派生心情）。
///
/// 读之前先**结算一次时间流逝**（`Engine::profile` 会做）：否则「关掉应用一夜没开」的宠物
/// 在面板上仍然显示不饿——那正是饿的表现该出现的时候。动物理上这是「读时结算」，
/// 每行一次小更新，宠物的数量级（个位数）完全可以接受。
fn state(engine: &mut Engine, now_ms: u64) -> PetResult<Value> {
    let active = engine.active_pet().map(str::to_string);
    let limits = engine.limits();
    let installed = engine.list()?;
    let mut pets = Vec::with_capacity(installed.len());
    for (spec, _) in installed {
        let profile = engine.profile(&spec.id, now_ms)?;
        let growth = growth_json(&profile, &limits);
        let pet = json!({
            "id": spec.id,
            "name": spec.name,
            "version": spec.version,
            "active": Some(&spec.id) == active.as_ref(),
            "spec": spec,
            // 心情与「饿」都是**派生值**：库里只存好感与饿，避免两套状态互相矛盾
            "mood": profile.mood(&limits).as_str(),
            "hungry": profile.is_hungry(&limits),
            "growth": growth,
            "profile": profile,
        });
        pets.push(pet);
    }
    Ok(json!({
        "active": active,
        "pets": pets,
        // 数据目录与 schema 版本：诊断页/设置页展示用，也方便排查「宠物数据到底在哪」
        "dataDir": engine.data_dir().to_string_lossy().replace('\\', "/"),
        "dbPath": engine.db_path().to_string_lossy().replace('\\', "/"),
        "schemaVersion": engine.schema_version()?,
        // 核心版本：界面上要能回答「这个包要求的核心版本装得上吗」
        "coreVersion": crate::PET_CORE_VERSION,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TickParams {
    pet_id: String,
    dt_ms: u32,
    #[serde(default)]
    playing: bool,
    #[serde(default)]
    elapsed_ms: u32,
    #[serde(default)]
    lyric_active: bool,
    #[serde(default)]
    track_hash: u64,
    #[serde(default)]
    pointer_x: Option<i32>,
    #[serde(default)]
    pointer_y: Option<i32>,
    #[serde(default)]
    clicked: bool,
    /// 指针相对宠物的方向（0..16，0 = 正上、顺时针；None = 没在看）
    #[serde(default)]
    look_dir: Option<u8>,
    /// 正在往哪边走（-1 左 / 0 没走 / 1 右；None = 没在走）
    #[serde(default)]
    walk_dir: Option<i8>,
}

/// `pet.tick`：推进一步，回一帧（`Frame` 直接序列化）。
fn tick(engine: &mut Engine, params: Value, now_ms: u64) -> PetResult<Value> {
    let params: TickParams = parse(params)?;
    let pointer = match (params.pointer_x, params.pointer_y) {
        (Some(x), Some(y)) => Some((x, y)),
        _ => None,
    };
    let input = Input {
        dt_ms: params.dt_ms,
        playback: PlaybackHint {
            playing: params.playing,
            elapsed_ms: params.elapsed_ms,
            lyric_active: params.lyric_active,
            track_hash: params.track_hash,
        },
        pointer,
        clicked: params.clicked,
        look_dir: params.look_dir.map(|dir| dir % 16),
        walk_dir: params.walk_dir.map(|dir| dir.signum()),
    };
    let frame = engine.tick(&params.pet_id, &input, now_ms)?;
    // 气泡给的是**文案表下标**：宿主既要拿到 key 也要拿到号，才能做 i18n
    let bubble = frame.bubble.and_then(|index| {
        engine
            .text_key(&params.pet_id, index)
            .map(|key| json!({ "index": index, "key": key }))
    });
    Ok(json!({ "frame": frame, "bubble": bubble }))
}

#[derive(Debug, Deserialize)]
struct InstallParams {
    /// `pet.json` 原文（字符串：解析与校验都在核心，前端不预解析）
    spec: String,
    /// 可选的图集素材（sprite）：文件名 + base64 字节
    #[serde(default)]
    atlas: Option<AtlasParams>,
    /// 非 sprite 素材（GIF / APNG / WebP）
    #[serde(default)]
    assets: Vec<AssetParams>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasParams {
    file: String,
    /// base64（不压缩）：Tauri 命令参数是 JSON，直接传字节不现实
    #[serde(default)]
    data_base64: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AssetParams {
    file: String,
    kind: AssetKind,
    #[serde(default)]
    data_base64: String,
}

/// `pet.install`：校验并安装（覆盖安装保留资料；素材落盘到 `packages/<id>/`）。
fn install(engine: &mut Engine, params: Value, now_ms: u64) -> PetResult<Value> {
    let params: InstallParams = parse(params)?;
    let atlas = params
        .atlas
        .map(|atlas| -> PetResult<crate::PetAtlasInput> {
            Ok(crate::PetAtlasInput {
                file: atlas.file,
                data: crate::base64::decode(&atlas.data_base64)?,
            })
        })
        .transpose()?;
    let assets = params
        .assets
        .into_iter()
        .map(|asset| -> PetResult<crate::PetAssetInput> {
            Ok(crate::PetAssetInput {
                file: asset.file,
                kind: asset.kind,
                data: crate::base64::decode(&asset.data_base64)?,
            })
        })
        .collect::<PetResult<Vec<_>>>()?;
    let spec = engine.install_with_assets(&params.spec, atlas, assets, now_ms)?;
    let has_atlas = engine.atlas_of(&spec.id)?.is_some();
    Ok(json!({ "spec": spec, "active": engine.active_pet(), "hasAtlas": has_atlas }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasIdParams {
    id: String,
}

/// `pet.atlas{id}`：取某只宠物的图集（文件名 + base64 字节）；没有图集回 `null`。
///
/// 为什么走 base64 而不是回环 URL：宠物引擎**不依赖**音乐核心的媒体代理（ADR 0010），
/// 图片又只有一张、上限 8 MiB，直传比再开一条代理链路简单得多。
fn atlas(engine: &Engine, params: Value) -> PetResult<Value> {
    let params: AtlasIdParams = parse(params)?;
    match engine.atlas_of(&params.id)? {
        Some((file, bytes)) => Ok(json!({ "file": file, "dataBase64": encode_base64(&bytes) })),
        None => Ok(Value::Null),
    }
}

/// `pet.assets{id}`：取某只宠物的全部素材（文件名 + 类型 + base64 字节）。
fn assets(engine: &Engine, params: Value) -> PetResult<Value> {
    let params: IdParams = parse(params)?;
    let files = engine
        .assets_of(&params.id)?
        .into_iter()
        .map(|(file, kind, bytes)| {
            json!({
                "file": file,
                "kind": kind.as_str(),
                "dataBase64": encode_base64(&bytes),
            })
        })
        .collect::<Vec<_>>();
    Ok(json!({ "files": files }))
}

/** 标准 base64 编码（只用于把素材送回前端；实现放这里，避免和 dispatch 的语义混在一起） */
fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3f) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3f) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ValidateParams {
    spec: String,
    #[serde(default)]
    atlas: Option<AtlasParams>,
    #[serde(default)]
    assets: Vec<AssetParams>,
}

/// `pet.validate`：纯校验，不写库、不安装。返回规范化 spec 与警告。
fn validate(params: Value) -> PetResult<Value> {
    let params: ValidateParams = parse(params)?;
    let spec = parse_spec(&params.spec)?;
    let atlas = params.atlas.map(decode_atlas).transpose()?;
    let assets = params.assets.into_iter().map(decode_asset).collect::<PetResult<Vec<_>>>()?;
    let mut warnings = Vec::new();
    if atlas.is_none() && !spec.atlas.is_empty() {
        warnings.push(format!("未提供图集文件 {}：只做了结构校验", spec.atlas));
    }
    match (spec.assets.is_empty(), assets.is_empty()) {
        (false, true) => warnings.push("未提供素材文件：只做了结构校验，导出前需要补齐 assets".to_string()),
        (true, false) => warnings.push("提供了素材但没有在 pet.json.assets 里声明：" 
            .to_string()
            + &assets.iter().map(|asset| asset.file.clone()).collect::<Vec<_>>().join(", ")),
        _ => {}
    }
    validate_package_inputs(&spec, atlas.as_ref(), &assets, false)?;
    Ok(json!({
        "spec": spec,
        "specJson": serde_json::to_string_pretty(&spec).map_err(|err| {
            PetError::internal(format!("规范化 pet.json 序列化失败：{err}"))
        })?,
        "warnings": warnings,
    }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportParams {
    dir: String,
    spec: String,
    #[serde(default)]
    atlas: Option<AtlasParams>,
    #[serde(default)]
    assets: Vec<AssetParams>,
    #[serde(default)]
    overwrite: bool,
}

/// `pet.export{dir, spec, atlas?, assets?, overwrite?}`：把完整 Pet 包写到用户选择的目录。
///
/// 目录必须是绝对路径；目标 `<dir>/<id>/` 已存在时默认拒绝，确认后才允许覆盖。
fn export(params: Value, now_ms: u64) -> PetResult<Value> {
    let params: ExportParams = parse(params)?;
    let dir = PathBuf::from(&params.dir);
    if !dir.is_absolute() {
        return Err(PetError::invalid_argument("导出目录必须是绝对路径"));
    }
    if !dir.is_dir() {
        return Err(PetError::io(format!("导出目录不存在或不是目录：{}", dir.display())));
    }
    let spec = parse_spec(&params.spec)?;
    let atlas = params.atlas.map(decode_atlas).transpose()?;
    let assets = params.assets.into_iter().map(decode_asset).collect::<PetResult<Vec<_>>>()?;
    validate_package_inputs(&spec, atlas.as_ref(), &assets, true)?;

    let target = dir.join(&spec.id);
    if target.exists() && !params.overwrite {
        return Err(PetError::invalid_argument(format!(
            "目标已存在：{}（确认覆盖后传 overwrite:true）",
            target.display()
        )));
    }
    let temp = dir.join(format!(".{}.export-{now_ms}", spec.id));
    let _ = std::fs::remove_dir_all(&temp);
    std::fs::create_dir_all(&temp)?;

    let spec_json = serde_json::to_string_pretty(&spec)
        .map_err(|err| PetError::internal(format!("pet.json 序列化失败：{err}")))?;
    std::fs::write(temp.join("pet.json"), spec_json.as_bytes())?;
    let mut total_bytes = spec_json.len() as u64;
    let mut files = vec!["pet.json".to_string()];
    if let Some(atlas) = &atlas {
        let file = atlas.validate()?;
        std::fs::write(temp.join(&file), &atlas.data)?;
        total_bytes = total_bytes.saturating_add(atlas.data.len() as u64);
        files.push(file);
    }
    for asset in &assets {
        let file = asset.validate()?;
        std::fs::write(temp.join(&file), &asset.data)?;
        total_bytes = total_bytes.saturating_add(asset.data.len() as u64);
        files.push(file);
    }

    if target.exists() {
        std::fs::remove_dir_all(&target)?;
    }
    std::fs::rename(&temp, &target)?;
    Ok(json!({
        "dir": target.to_string_lossy().replace('\\', "/"),
        "files": files,
        "bytes": total_bytes,
    }))
}

fn parse_spec(spec_json: &str) -> PetResult<PetSpec> {
    if spec_json.len() > crate::spec::MAX_SPEC_BYTES {
        return Err(PetError::limit_exceeded(format!(
            "pet.json 超过上限（{} > {} 字节）",
            spec_json.len(),
            crate::spec::MAX_SPEC_BYTES
        )));
    }
    if crate::codex::CodexManifest::looks_like_codex(spec_json) {
        crate::codex::CodexManifest::normalize(spec_json)
    } else {
        PetSpec::from_json(spec_json)
    }
}

fn decode_atlas(params: AtlasParams) -> PetResult<PetAtlasInput> {
    Ok(PetAtlasInput { file: params.file, data: crate::base64::decode(&params.data_base64)? })
}

fn decode_asset(params: AssetParams) -> PetResult<PetAssetInput> {
    Ok(PetAssetInput {
        file: params.file,
        kind: params.kind,
        data: crate::base64::decode(&params.data_base64)?,
    })
}

/// 校验「规格声明的素材」与「实际提供的素材」一一对应。
fn validate_package_inputs(
    spec: &PetSpec,
    atlas: Option<&PetAtlasInput>,
    assets: &[PetAssetInput],
    strict: bool,
) -> PetResult<()> {
    let mut provided: std::collections::BTreeMap<String, AssetKind> = std::collections::BTreeMap::new();
    let mut total = 0usize;
    if let Some(atlas) = atlas {
        let file = atlas.validate()?;
        if !spec.atlas.is_empty() && file != spec.atlas {
            return Err(PetError::invalid_package(format!(
                "图集文件名与 pet.json 不一致：{file} ≠ {}",
                spec.atlas
            )));
        }
        total = total.saturating_add(atlas.data.len());
        provided.insert(file, AssetKind::Sprite);
    } else if strict && !spec.atlas.is_empty() {
        return Err(PetError::invalid_package(format!(
            "pet.json 声明了 atlas {}，但没有提供文件",
            spec.atlas
        )));
    }
    for asset in assets {
        let file = asset.validate()?;
        total = total.saturating_add(asset.data.len());
        if provided.insert(file, asset.kind).is_some() {
            return Err(PetError::invalid_package("素材文件重复"));
        }
    }
    if total as u64 > crate::spec::MAX_PACKAGE_BYTES {
        return Err(PetError::limit_exceeded(format!(
            "宠物包超过上限（{total} > {} 字节）",
            crate::spec::MAX_PACKAGE_BYTES
        )));
    }
    for asset in &spec.assets {
        if provided.get(&asset.file) != Some(&asset.kind) && strict {
            return Err(PetError::invalid_package(format!(
                "pet.json 声明的素材没有按类型提供：{} ({})",
                asset.file,
                asset.kind.as_str()
            )));
        }
    }
    if strict {
        for file in provided.keys() {
            if *file != spec.atlas && !spec.assets.iter().any(|asset| &asset.file == file) {
                return Err(PetError::invalid_package(format!(
                    "提供了 pet.json 未声明的素材：{file}"
                )));
            }
        }
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IdParams {
    id: String,
}

fn set_active(engine: &mut Engine, params: Value) -> PetResult<Value> {
    let params: IdParams = parse(params)?;
    engine.set_active(&params.id)?;
    Ok(json!({ "active": engine.active_pet() }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct InteractParams {
    id: String,
    /// `feed` / `touch`
    kind: String,
}

/// `pet.interact`：喂食（有冷却，冷却内报错）或摸一下（冷却内静默）。
fn interact(engine: &mut Engine, params: Value, now_ms: u64) -> PetResult<Value> {
    let params: InteractParams = parse(params)?;
    let limits = engine.limits();
    let profile = match params.kind.as_str() {
        "feed" => engine.feed(&params.id, now_ms)?,
        "touch" => engine.touch(&params.id, now_ms)?,
        other => {
            return Err(PetError::invalid_argument(format!(
                "未知的互动类型：{other}（只支持 feed / touch）"
            )))
        }
    };
    let growth = growth_json(&profile, &limits);
    Ok(json!({
        "profile": profile,
        // 互动后立刻带回派生心情，界面不必再问一次
        "mood": profile.mood(&limits).as_str(),
        "hungry": profile.is_hungry(&limits),
        "growth": growth,
    }))
}

/// 养成账本的对外形状（等级/下一级经验是派生值，不落库）。
fn growth_json(profile: &PetProfile, limits: &PetProfileLimits) -> Value {
    let growth = profile.growth();
    json!({
        "xp": growth.xp,
        "level": profile.level(limits),
        "nextLevelXp": profile.next_level_xp(limits),
        "feeds": growth.feeds,
        "touches": growth.touches,
        "bestAffection": growth.best_affection,
        "streakDays": growth.streak_days,
        "daysVisited": growth.days_visited,
        "todayFed": growth.today_fed,
        "todayTouched": growth.today_touched,
        "unlocked": growth.unlocked,
    })
}

fn remove(engine: &mut Engine, params: Value) -> PetResult<Value> {
    let params: IdParams = parse(params)?;
    let removed = engine.remove(&params.id)?;
    if !removed {
        return Err(PetError::not_found(format!("这个宠物没有安装：{}", params.id)));
    }
    Ok(json!({ "removed": true, "active": engine.active_pet() }))
}

fn parse<T: serde::de::DeserializeOwned>(params: Value) -> PetResult<T> {
    serde_json::from_value(params)
        .map_err(|err| PetError::invalid_argument(format!("参数不合法：{err}")))
}



