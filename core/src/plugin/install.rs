//! 插件安装：文件落盘（暂存 → 校验 → 原子替换）与来源校验和。
//!
//! 三条不可妥协的约束（对应 ADR-0005 与契约 §5.3）：
//! 1. **只在用户显式同意后落盘**（同意由命令层把关，本模块假定已被授权）；
//! 2. **自有 ABI 路径绝不执行任何代码或安装脚本**：只读字节、解析元数据、复制文件。
//!    唯一的例外是用户显式开启的**兼容模式**（ADR-0006）：头部缺元数据时用 `probe`
//!    在无出网通道的沙箱里只读执行一次，从 `module.exports` 合成清单；
//! 3. **失败不留半成品**：先写 `plugins/.staging/<ts>/`，校验通过后再原子 rename 进
//!    `plugins/<id>/`；替换旧版本时旧目录先移到 `.trash/` 再删除。
//!
//! 落盘布局统一为目录（单文件形态也归一化成 `plugins/<id>/plugin.js`），
//! 这样「加载插件」只有一种路径，M1b 不需要分情况处理。

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::contract::{CoreError, ErrorCode, Fallible};
use crate::paths::AppPaths;

use super::manifest::{parse_manifest_json, PluginManifest};

/// 单个插件的体积上限（含资源文件）：插件是脚本，超过这个体量基本可以确定有问题。
pub const MAX_PLUGIN_BYTES: u64 = 8 * 1024 * 1024;

/// 单文件形态归一化后的入口文件名。
pub const ENTRY_FILE: &str = "plugin.js";

/// 新装插件的默认优先级（数值越小越优先）。
pub const DEFAULT_PRIORITY: i64 = 100;

/// 已安装插件的记录（与 `plugin_state` 表一一对应）。
#[derive(Debug, Clone)]
pub struct InstalledPlugin {
    pub manifest: PluginManifest,
    pub enabled: bool,
    pub priority: i64,
    pub origin_kind: String,
    pub origin_value: String,
    pub sha256: Option<String>,
    pub installed_at: i64,
    pub updated_at: i64,
}

impl InstalledPlugin {
    pub fn id(&self) -> &str {
        &self.manifest.id
    }
}

/// 规范化后的安装来源。
pub enum InstallSource<'a> {
    /// 粘贴的源文件文本
    Paste(&'a str),
    /// 单个 `.js` 文件
    File(&'a Path),
    /// 目录包（含 `plugin.json`）
    Dir(&'a Path),
    /// 压缩包（`.zip`）：解压后按目录包 / 单文件两种形态之一安装
    Archive(&'a Path),
    /// 由核心下载到的内容（订阅条目或 URL 直链）；引用信息由调用方给出
    Bytes { origin_kind: &'static str, origin_value: String, content: &'a [u8] },
}

impl InstallSource<'_> {
    pub fn origin(&self) -> (&'static str, String) {
        match self {
            Self::Paste(_) => ("paste", String::new()),
            Self::File(path) => ("file", path.to_string_lossy().replace('\\', "/")),
            Self::Dir(path) => ("dir", path.to_string_lossy().replace('\\', "/")),
            Self::Archive(path) => ("archive", path.to_string_lossy().replace('\\', "/")),
            Self::Bytes { origin_kind, origin_value, .. } => (origin_kind, origin_value.clone()),
        }
    }
}

pub struct InstallOutcome {
    pub record: InstalledPlugin,
    pub warnings: Vec<String>,
    /// 是否覆盖了同 id 的已装插件
    pub replaced: bool,
}

/// 安装（或覆盖安装）一个插件。**调用方必须已取得用户同意**。
///
/// `compat` 是用户显式开启的兼容模式（ADR-0006）：为真且源码头部缺元数据时，
/// 用 `probe` 只读执行一次源码，从 `module.exports` 合成清单（探测期无法出网）。
/// 自有 ABI 的路径**依然不执行任何代码**。
pub fn install(paths: &AppPaths, source: InstallSource<'_>, compat: bool) -> Fallible<InstallOutcome> {
    clean_leftovers(paths);

    let stamp = timestamp();
    let staging = paths.plugins.join(".staging").join(format!("pkg-{stamp}"));
    std::fs::create_dir_all(&staging)?;

    // 任何失败都要把暂存目录清掉，绝不留半成品
    let staged = stage_source(&staging, &source, compat);
    let (manifest, warnings, entry_sha256) = match staged {
        Ok(value) => value,
        Err(err) => {
            discard_staging(&staging);
            return Err(err);
        }
    };

    let target = paths.plugins.join(&manifest.id);
    let replaced = target.exists();

    // 旧版本先移走（不直接删：rename 之后才删，缩短「两个版本都不完整」的窗口）
    let trash = paths.plugins.join(".trash").join(format!("{}-{stamp}", manifest.id));
    if replaced {
        std::fs::create_dir_all(trash.parent().unwrap_or(&paths.plugins))?;
        if let Err(err) = std::fs::rename(&target, &trash) {
            discard_staging(&staging);
            return Err(CoreError::new(
                ErrorCode::PluginImportFailed,
                format!("替换旧版本失败（目录被占用？）：{err}"),
            ));
        }
    }

    if let Err(err) = std::fs::rename(&staging, &target) {
        // 回滚：把旧目录放回去，删掉暂存
        if replaced {
            let _ = std::fs::rename(&trash, &target);
        }
        discard_staging(&staging);
        return Err(CoreError::new(
            ErrorCode::PluginImportFailed,
            format!("写入插件目录失败：{err}"),
        ));
    }

    if replaced {
        let _ = std::fs::remove_dir_all(&trash);
    }

    // 收尾：把空的 .staging / .trash 父目录一并清掉（remove_dir 只在目录为空时成功）
    for name in [".staging", ".trash"] {
        let dir = paths.plugins.join(name);
        if dir.is_dir() {
            let _ = std::fs::remove_dir(&dir);
        }
    }

    let now = timestamp();
    let (origin_kind, origin_value) = source.origin();
    tracing::info!(id = %manifest.id, version = %manifest.version, replaced, "插件已安装");

    Ok(InstallOutcome {
        record: InstalledPlugin {
            manifest,
            enabled: true,
            priority: DEFAULT_PRIORITY,
            origin_kind: origin_kind.to_string(),
            origin_value,
            sha256: entry_sha256,
            installed_at: now,
            updated_at: now,
        },
        warnings,
        replaced,
    })
}

/// 卸载时删除插件目录（失败不致命：库记录已删，文件残留只影响磁盘占用）。
pub fn remove_files(paths: &AppPaths, id: &str) -> Fallible<()> {
    let dir = paths.plugins.join(id);
    if dir.exists() {
        std::fs::remove_dir_all(&dir)?;
    }
    Ok(())
}

/// 入口文件的绝对路径（加载插件时用）。
pub fn entry_path(paths: &AppPaths, manifest: &PluginManifest) -> PathBuf {
    let dir = paths.plugins.join(&manifest.id);
    match manifest.entry.as_deref() {
        Some(entry) if !entry.is_empty() => dir.join(entry),
        _ => dir.join(ENTRY_FILE),
    }
}

// ---------------------------------------------------------------- 内部

/// 把来源写进暂存目录，并**从暂存的内容**解析清单（校验的就是将要落盘的东西）。
fn stage_source(
    staging: &Path,
    source: &InstallSource<'_>,
    compat: bool,
) -> Fallible<(PluginManifest, Vec<String>, Option<String>)> {
    match source {
        InstallSource::Paste(content) => {
            let parsed =
                super::compat::parse_source_compat(super::manifest::strip_bom(content), compat)?;
            std::fs::write(staging.join(ENTRY_FILE), content.as_bytes())?;
            Ok((with_entry(parsed.manifest), parsed.warnings, Some(sha256_hex(content.as_bytes()))))
        }
        InstallSource::File(path) => {
            let bytes = read_limited(path)?;
            let text = String::from_utf8(bytes.clone()).map_err(|_| {
                CoreError::new(ErrorCode::PluginInvalidSource, "插件文件不是 UTF-8 文本")
            })?;
            let parsed =
                super::compat::parse_source_compat(super::manifest::strip_bom(&text), compat)?;
            std::fs::write(staging.join(ENTRY_FILE), &bytes)?;
            Ok((with_entry(parsed.manifest), parsed.warnings, Some(sha256_hex(&bytes))))
        }
        InstallSource::Bytes { content, .. } => {
            let bytes = content.to_vec();
            if bytes.len() as u64 > MAX_PLUGIN_BYTES {
                return Err(CoreError::invalid_argument(format!(
                    "插件超过 {MAX_PLUGIN_BYTES} 字节上限"
                ))
                .with_details(serde_json::json!({ "bytes": bytes.len(), "limit": MAX_PLUGIN_BYTES })));
            }
            let text = String::from_utf8(bytes.clone()).map_err(|_| {
                CoreError::new(ErrorCode::PluginInvalidSource, "下载的插件不是 UTF-8 文本")
            })?;
            let parsed =
                super::compat::parse_source_compat(super::manifest::strip_bom(&text), compat)?;
            std::fs::write(staging.join(ENTRY_FILE), &bytes)?;
            Ok((with_entry(parsed.manifest), parsed.warnings, Some(sha256_hex(&bytes))))
        }
        InstallSource::Dir(path) => {
            if !path.is_dir() {
                return Err(CoreError::invalid_argument("目录包来源必须是目录"));
            }
            // 1) 先整体复制（跳过符号链接与超大文件），保持相对结构
            copy_tree(path, staging)?;
            stage_dir_package(staging, compat)
        }
        InstallSource::Archive(path) => {
            // 解压到暂存目录，再按形态走既有的两种路径（压缩包只是「取得插件目录」的第四种途径）
            match super::archive::extract(path, staging)? {
                super::archive::ArchiveShape::Dir => stage_dir_package(staging, compat),
                super::archive::ArchiveShape::Single(name) => {
                    // 归一化：目录里只留 `plugin.js`（README 之类的附件不属于安装目录）
                    super::archive::flatten_single(staging, &name)?;
                    let bytes = read_limited(&staging.join(ENTRY_FILE))?;
                    let text = String::from_utf8(bytes.clone()).map_err(|_| {
                        CoreError::new(ErrorCode::PluginInvalidSource, "插件文件不是 UTF-8 文本")
                    })?;
                    let parsed = super::compat::parse_source_compat(
                        super::manifest::strip_bom(&text),
                        compat,
                    )?;
                    Ok((with_entry(parsed.manifest), parsed.warnings, Some(sha256_hex(&bytes))))
                }
            }
        }
    }
}

/// 目录包（已复制/已解压到 `staging`）→ 清单。
///
/// 与预览路径共用同一套校验：**校验的就是将要落盘的东西**。
fn stage_dir_package(
    staging: &Path,
    compat: bool,
) -> Fallible<(PluginManifest, Vec<String>, Option<String>)> {
    let manifest_path = staging.join("plugin.json");
    let json = match std::fs::read_to_string(&manifest_path) {
        Ok(json) => json,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return stage_single_source_dir(staging, compat);
        }
        Err(err) => {
            return Err(CoreError::new(
                ErrorCode::PluginInvalidManifest,
                format!("目录包缺少可读的 plugin.json：{err}"),
            ))
        }
    };
    let json = super::manifest::strip_bom(&json);
    let raw: serde_json::Value = serde_json::from_str(json).unwrap_or(serde_json::Value::Null);
    let entry = raw.get("entry").and_then(|v| v.as_str()).map(str::to_string);
    let entry_source = entry
        .as_deref()
        .and_then(|name| std::fs::read_to_string(staging.join(name)).ok())
        .map(|text| super::manifest::strip_bom(&text).to_string());
    if let Some(name) = entry.as_deref() {
        if !staging.join(name).is_file() {
            return Err(CoreError::new(
                ErrorCode::PluginInvalidManifest,
                format!("plugin.json 声明的 entry 不存在：{name}"),
            ));
        }
    }
    let mut parsed = parse_manifest_json(json, entry_source.as_deref())?;
    // 目录包清单一定是完整的；但用户可能显式选了兼容模式（作者没写 @compat）
    if compat {
        super::compat::apply_explicit_compat(&mut parsed);
    }
    let sha = entry_source.as_deref().map(|text| sha256_hex(text.as_bytes()));
    Ok((parsed.manifest, parsed.warnings, sha))
}

/// 目录里没有 `plugin.json`：按「单文件插件目录」安装（入口 = 唯一的 `.js` / `.mjs`）。
///
/// 与预览侧的 `parse_single_source_dir` 同一判定；安装时直接把入口名写进清单，
/// 运行时 `entry_path` 就能找到它（不额外生成 plugin.json，避免悄悄改用户文件）。
fn stage_single_source_dir(
    staging: &Path,
    compat: bool,
) -> Fallible<(PluginManifest, Vec<String>, Option<String>)> {
    let mut candidates = Vec::new();
    for entry in std::fs::read_dir(staging)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_ascii_lowercase();
        if name.starts_with('.') || !(lower.ends_with(".js") || lower.ends_with(".mjs")) {
            continue;
        }
        candidates.push((name, entry.path()));
    }
    candidates.sort_by(|left, right| left.0.cmp(&right.0));
    match candidates.len() {
        0 => Err(CoreError::new(
            ErrorCode::PluginInvalidManifest,
            "目录里既没有 plugin.json，也没有 .js / .mjs 插件文件",
        )),
        1 => {
            let (name, path) = candidates.remove(0);
            let bytes = read_limited(&path)?;
            let text = String::from_utf8(bytes.clone()).map_err(|_| {
                CoreError::new(ErrorCode::PluginInvalidSource, "插件文件不是 UTF-8 文本")
            })?;
            let mut parsed = super::compat::parse_source_compat(
                super::manifest::strip_bom(&text),
                compat,
            )?;
            parsed.manifest.entry = Some(name);
            Ok((parsed.manifest, parsed.warnings, Some(sha256_hex(&bytes))))
        }
        _ => Err(CoreError::new(
            ErrorCode::PluginInvalidManifest,
            "目录里有多个 .js / .mjs 文件，无法判断入口；请直接选择其中一个文件，或补一个 plugin.json",
        )
        .with_details(serde_json::json!({
            "candidates": candidates.into_iter().map(|(name, _)| name).collect::<Vec<_>>(),
        }))),
    }
}

/// 单文件形态落盘后入口固定为 `plugin.js`。
fn with_entry(mut manifest: PluginManifest) -> PluginManifest {
    if manifest.entry.is_none() {
        manifest.entry = Some(ENTRY_FILE.to_string());
    }
    manifest
}

fn read_limited(path: &Path) -> Fallible<Vec<u8>> {
    let meta = std::fs::metadata(path)?;
    if meta.len() > MAX_PLUGIN_BYTES {
        return Err(CoreError::invalid_argument(format!(
            "插件超过 {MAX_PLUGIN_BYTES} 字节上限"
        ))
        .with_details(serde_json::json!({ "bytes": meta.len(), "limit": MAX_PLUGIN_BYTES })));
    }
    Ok(std::fs::read(path)?)
}

/// 递归复制目录：**跳过符号链接**（避免把链接指向的外部内容装进来），累计体积受上限约束。
fn copy_tree(from: &Path, to: &Path) -> Fallible<()> {
    std::fs::create_dir_all(to)?;
    let mut total = 0u64;

    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let target = to.join(entry.file_name());

        if file_type.is_symlink() {
            tracing::warn!(path = %entry.path().display(), "跳过符号链接");
            continue;
        }
        if file_type.is_dir() {
            copy_tree(&entry.path(), &target)?;
            continue;
        }

        total += entry.metadata()?.len();
        if total > MAX_PLUGIN_BYTES {
            return Err(CoreError::invalid_argument(format!(
                "目录包累计超过 {MAX_PLUGIN_BYTES} 字节上限"
            ))
            .with_details(serde_json::json!({ "limit": MAX_PLUGIN_BYTES })));
        }
        std::fs::copy(entry.path(), target)?;
    }

    Ok(())
}

/// 丢弃暂存目录，并顺手清掉空的 `.staging` 父目录（失败路径不留任何痕迹）。
fn discard_staging(staging: &Path) {
    let _ = std::fs::remove_dir_all(staging);
    if let Some(parent) = staging.parent() {
        let _ = std::fs::remove_dir(parent);
    }
}

/// 清理上次失败留下的暂存/回收目录（尽力而为，失败只记日志）。
fn clean_leftovers(paths: &AppPaths) {
    for name in [".staging", ".trash"] {
        let dir = paths.plugins.join(name);
        if dir.exists() {
            if let Err(err) = std::fs::remove_dir_all(&dir) {
                tracing::warn!(dir = %dir.display(), %err, "清理临时目录失败");
            }
        }
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

fn timestamp() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}
