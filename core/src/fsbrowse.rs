//! 交互式路径选择的核心能力（R146）：列目录 / 检查路径 / 新建目录。
//!
//! 为什么放在核心而不是前端：目录枚举与「能不能写」需要真实文件系统语义，
//! 浏览器预览拿不到；同时契约里已有的 `library.local.scan{dirs}`、`download.create{dir}`、
//! `system.dataDir.move{target}` 都只接受**绝对路径字符串**——用户不该为了拿到一个路径
//! 去手抄。这里提供三条只读/受限命令，让界面能先「浏览着选」，手输只作为兜底。
//!
//! 安全边界（都在本模块落实）：
//! - 只列**目录**，不读文件内容；不递归、不跟随符号链接目录（按 `is_dir` 展示，
//!   进入时再解析）；
//! - 路径必须绝对、长度受限、非法字符/保留设备名直接拒绝（Windows）；
//! - 列出失败（权限不足等）**如实回报** `readable=false` + 原因，不抛「假空目录」；
//! - 写探测只在 `pathCheck`（用户明确点「校验」）里做，且只创建一个临时文件后立刻删除，
//!   不在每次浏览时扰动用户目录。

use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::contract::{CoreError, ErrorCode, Fallible};

/// 路径最大长度：Windows 的经典上限是 260，但长路径前缀（`\\?\`）不在支持范围内；
/// 1024 足够覆盖正常音乐库路径，同时挡住「一整段 JSON 被粘进来」。
const MAX_PATH_LEN: usize = 1024;

/// 目录浏览器里的一项（只表示目录）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowseEntry {
    pub name: String,
    pub path: String,
}

/// 快捷位置。`kind` 让前端换成 i18n 文案（`home` / `desktop` / `downloads` / `music` / `drive` / `data`），
/// `name` 只是核心侧给的可读名字（盘符就是 `C:`）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowsePlace {
    pub kind: String,
    pub name: String,
    pub path: String,
}

/// `system.browse` 的返回体。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowseDir {
    /// 规范化后的当前目录（绝对路径）
    pub current: String,
    /// 上级目录；已经在根上时为 `null`
    pub parent: Option<String>,
    pub entries: Vec<BrowseEntry>,
    pub places: Vec<BrowsePlace>,
    /// 当前目录是否读得动（`false` 时 `entries` 为空、`error` 说明原因）
    pub readable: bool,
    /// 是否可写：目录浏览器不主动写盘，这里恒为 `null`（未知）；
    /// 需要确定可写时由界面调 `system.pathCheck`
    pub writable: Option<bool>,
    pub error: Option<String>,
}

/// `system.pathCheck` 的返回体：**手输兜底**的校验结果。
///
/// `problems` 是机器可读的键（前端映射 i18n），不是给人看的句子——
/// 这样同一套校验能在桌面 / 手机 / 不同语言下复用。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathCheck {
    /// 规范化后的路径（非法时尽力而为，供界面回填）
    pub normalized: String,
    pub valid: bool,
    pub exists: bool,
    pub is_dir: bool,
    pub readable: bool,
    pub writable: bool,
    /// 敏感位置（盘根 / 系统目录 / 用户主目录本身 / 应用数据目录）：允许但需要提示
    pub sensitive: bool,
    /// `notAbsolute` / `invalidChars` / `tooLong` / `reservedName` / `empty` /
    /// `notFound` / `notDir` / `notReadable` / `notWritable`
    pub problems: Vec<String>,
}

/// `system.pathCreate` 的返回体。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedDir {
    pub path: String,
    pub created: bool,
}

/// 路径分析结果：规范化路径 + 机器可读的问题列表。
struct Analysis {
    path: Option<PathBuf>,
    problems: Vec<String>,
}

fn clean_input(raw: &str) -> String {
    let trimmed = raw.trim();
    /* 从资源管理器「复制路径」常常带引号；粘贴进来时一并去掉，避免用户以为自己填错了 */
    let unquoted = trimmed
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .or_else(|| trimmed.strip_prefix('\'').and_then(|rest| rest.strip_suffix('\'')))
        .unwrap_or(trimmed);
    unquoted.trim().to_string()
}

/// Windows 上的非法字符（`:` 只允许出现在盘符位置）。
#[cfg(windows)]
fn has_invalid_chars(raw: &str) -> bool {
    raw.chars().enumerate().any(|(index, ch)| {
        if ch.is_control() {
            return true;
        }
        if ch == ':' {
            /* 只允许 `C:` 这种盘符冒号（长度为 2 的段首） */
            return !(index == 1 && raw.chars().next().is_some_and(|first| first.is_ascii_alphabetic()));
        }
        matches!(ch, '<' | '>' | '"' | '|' | '?' | '*')
    })
}

#[cfg(not(windows))]
fn has_invalid_chars(raw: &str) -> bool {
    raw.chars().any(|ch| ch.is_control() || ch == '\0')
}

/// Windows 保留设备名（`CON`、`PRN`、`AUX`、`NUL`、`COM1..9`、`LPT1..9`）。
#[cfg(windows)]
fn has_reserved_name(raw: &str) -> bool {
    const RESERVED: &[&str] = &["CON", "PRN", "AUX", "NUL"];
    raw.split(['\\', '/']).any(|segment| {
        let stem = segment.split('.').next().unwrap_or(segment).trim().to_ascii_uppercase();
        if stem.is_empty() {
            return false;
        }
        if RESERVED.contains(&stem.as_str()) {
            return true;
        }
        let bytes = stem.as_bytes();
        bytes.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && bytes[3].is_ascii_digit()
            && bytes[3] != b'0'
    })
}

#[cfg(not(windows))]
fn has_reserved_name(_raw: &str) -> bool {
    false
}

/// 去掉 Windows 的长路径前缀（`\\?\C:\...` → `C:\...`）。
#[cfg(windows)]
fn strip_long_prefix(raw: &str) -> &str {
    if let Some(rest) = raw.strip_prefix(r"\\?\") {
        /* `\\?\UNC\server\share` 要还原成 `\\server\share` */
        if let Some(unc) = rest.strip_prefix("UNC\\") {
            return unc;
        }
        return rest;
    }
    raw
}

#[cfg(not(windows))]
fn strip_long_prefix(raw: &str) -> &str {
    raw
}

/// 把 `.` / `..` 按词法折叠掉（不访问磁盘，用于还不存在的路径）。
fn lexical_normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                /* 根上再 `..` 还是根 */
                if !out.pop() {
                    out.push(component);
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn analyze(raw: &str) -> Analysis {
    let cleaned = clean_input(raw);
    if cleaned.is_empty() {
        return Analysis {path: None, problems: vec!["empty".into()]};
    }

    let mut problems = Vec::new();
    let stripped = strip_long_prefix(&cleaned);
    if stripped.chars().count() > MAX_PATH_LEN {
        problems.push("tooLong".to_string());
    }
    if has_invalid_chars(stripped) {
        problems.push("invalidChars".to_string());
    }
    if has_reserved_name(stripped) {
        problems.push("reservedName".to_string());
    }

    let candidate = PathBuf::from(stripped);
    if !candidate.is_absolute() {
        problems.push("notAbsolute".to_string());
        return Analysis {path: None, problems};
    }

    /* 存在的路径用 `canonicalize`（消掉符号链接 / 相对段）；不存在的按词法折叠 */
    let normalized = candidate
        .canonicalize()
        .unwrap_or_else(|_| lexical_normalize(&candidate));
    /* canonicalize 在 Windows 上会带 `\\?\`；返回给界面/扫描前就剥掉，
       否则 `normalize_source_path_str` 折叠分隔符后会得到 `/?/D:/…`（R149）。 */
    let normalized = crate::paths::strip_windows_verbatim(&normalized.to_string_lossy());
    Analysis {path: Some(PathBuf::from(normalized)), problems}
}

fn display(path: &Path) -> String {
    crate::paths::strip_windows_verbatim(&path.to_string_lossy())
}

#[cfg(windows)]
fn windows_drives() -> Vec<PathBuf> {
    /* 直接问系统「有哪些逻辑盘」：逐个探测 `A:` 会在软驱 / 断开的网络盘上卡住 */
    extern "system" {
        fn GetLogicalDrives() -> u32;
    }
    let mask = unsafe { GetLogicalDrives() };
    let mut out = Vec::new();
    for index in 0..26u32 {
        if mask & (1 << index) != 0 {
            let letter = (b'A' + index as u8) as char;
            out.push(PathBuf::from(format!("{letter}:\\")));
        }
    }
    out
}

#[cfg(not(windows))]
fn windows_drives() -> Vec<PathBuf> {
    vec![PathBuf::from("/")]
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        std::env::var_os("USERPROFILE").map(PathBuf::from).or_else(|| {
            let drive = std::env::var_os("HOMEDRIVE")?;
            let home = std::env::var_os("HOMEPATH")?;
            let mut path = PathBuf::from(drive);
            path.push(home);
            Some(path)
        })
    }
    #[cfg(not(windows))]
    {
        std::env::var_os("HOME").map(PathBuf::from)
    }
}

/// 快捷位置：主目录 / 桌面 / 下载 / 音乐 / 各盘符 / 应用数据目录。
pub fn places(data_dir: Option<&Path>) -> Vec<BrowsePlace> {
    let mut out: Vec<BrowsePlace> = Vec::new();
    let mut push = |kind: &str, name: String, path: PathBuf| {
        if out.iter().any(|place| place.path == display(&path)) {
            return;
        }
        out.push(BrowsePlace {kind: kind.to_string(), name, path: display(&path)});
    };

    if let Some(home) = home_dir() {
        push("home", home.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| display(&home)), home.clone());
        for (kind, dir_name) in [
            ("desktop", "Desktop"),
            ("downloads", "Downloads"),
            ("music", "Music"),
        ] {
            let candidate = home.join(dir_name);
            if candidate.is_dir() {
                push(kind, dir_name.to_string(), candidate);
            }
        }
    }

    for drive in windows_drives() {
        let name = display(&drive);
        push("drive", name, drive);
    }

    if let Some(dir) = data_dir {
        if dir.is_dir() {
            push("data", "gently".to_string(), dir.to_path_buf());
        }
    }

    out
}

/// 父目录（到根为 `None`）。
fn parent_of(path: &Path) -> Option<PathBuf> {
    path.parent()
        .filter(|parent| *parent != path)
        .map(Path::to_path_buf)
}

/// `system.browse{path?}`：列出**目录**（不列文件、不递归）。
///
/// `path` 缺省时回到主目录（没有主目录就第一个盘符根）。传进来的是文件时，
/// 自动退到它所在的目录——用户从别处粘贴了一个文件路径，不该看到「读不出目录」。
pub fn browse(path: Option<&str>, data_dir: Option<&Path>) -> Fallible<BrowseDir> {
    let target = match path.map(clean_input) {
        Some(raw) if !raw.is_empty() => {
            let analysis = analyze(&raw);
            if let Some(problem) = analysis.problems.first() {
                return Err(CoreError::new(ErrorCode::InvalidArgument, format!("路径不可用：{problem}"))
                    .with_details(serde_json::json!({"path": raw, "problems": analysis.problems})));
            }
            let Some(candidate) = analysis.path else {
                return Err(CoreError::new(ErrorCode::InvalidArgument, "路径不可用"));
            };
            if candidate.is_file() {
                parent_of(&candidate).unwrap_or(candidate)
            } else {
                candidate
            }
        }
        _ => home_dir().or_else(|| windows_drives().into_iter().next()).ok_or_else(|| {
            CoreError::new(ErrorCode::Internal, "找不到可浏览的起始目录")
        })?,
    };

    let mut entries = Vec::new();
    let mut readable = false;
    let mut error = None;

    match std::fs::read_dir(&target) {
        Ok(read_dir) => {
            readable = true;
            for item in read_dir.flatten() {
                let item_path = item.path();
                /* 只列目录；符号链接目录按 `is_dir()`（会跟随）展示 */
                if !item_path.is_dir() {
                    continue;
                }
                let name = item.file_name().to_string_lossy().to_string();
                entries.push(BrowseEntry {name, path: display(&item_path)});
            }
            entries.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        }
        Err(err) => {
            error = Some(match err.kind() {
                std::io::ErrorKind::PermissionDenied => "permissionDenied".to_string(),
                std::io::ErrorKind::NotFound => "notFound".to_string(),
                _ => format!("{err}"),
            });
        }
    }

    Ok(BrowseDir {
        current: display(&target),
        parent: parent_of(&target).map(|parent| display(&parent)),
        entries,
        places: places(data_dir),
        readable,
        writable: None,
        error,
    })
}

/// 敏感位置：盘根、系统目录、主目录本身、应用数据目录。
fn is_sensitive(path: &Path, data_dir: Option<&Path>) -> bool {
    if path.parent().is_none() {
        return true;
    }
    if let Some(dir) = data_dir {
        if path == dir {
            return true;
        }
    }
    if let Some(home) = home_dir() {
        if path == home {
            return true;
        }
    }
    #[cfg(windows)]
    {
        let lowered = path.to_string_lossy().to_lowercase();
        for prefix in [
            r"c:\windows",
            r"c:\program files",
            r"c:\program files (x86)",
            r"c:\programdata",
            r"c:\$recycle.bin",
        ] {
            if lowered == prefix || lowered.starts_with(&format!("{prefix}\\")) {
                return true;
            }
        }
    }
    #[cfg(not(windows))]
    {
        for prefix in ["/usr", "/etc", "/bin", "/sbin", "/System", "/Library"] {
            if path.starts_with(prefix) {
                return true;
            }
        }
    }
    false
}

/// 目录是否可写：**只在显式校验时**建一个临时文件再删掉。
fn dir_writable(path: &Path) -> bool {
    if !path.is_dir() {
        return false;
    }
    let probe = path.join(format!(
        ".gently-write-probe-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0)
    ));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// `system.pathCheck{path}`：手输路径的完整校验（规范化 / 存在 / 目录 / 读写 / 敏感）。
///
/// 不存在的路径**不是**非法路径（下载目录可以先填后建），所以 `exists=false`
/// 只进 `problems`，由界面决定是否阻止提交（例如「迁移数据目录」必须已存在）。
pub fn path_check(raw: &str, data_dir: Option<&Path>) -> PathCheck {
    let analysis = analyze(raw);
    let normalized = analysis
        .path
        .as_ref()
        .map(|path| display(path))
        .unwrap_or_else(|| clean_input(raw));

    let mut problems = analysis.problems.clone();
    let path = analysis.path.as_ref();
    let exists = path.is_some_and(|path| path.exists());
    let is_dir = path.is_some_and(|path| path.is_dir());
    let readable = is_dir && std::fs::read_dir(path.unwrap()).is_ok();
    let writable = is_dir && dir_writable(path.unwrap());
    let sensitive = path.is_some_and(|path| is_sensitive(path, data_dir));

    if path.is_some() {
        if !exists {
            problems.push("notFound".to_string());
        } else if !is_dir {
            problems.push("notDir".to_string());
        } else {
            if !readable {
                problems.push("notReadable".to_string());
            }
            if !writable {
                problems.push("notWritable".to_string());
            }
        }
    }

    PathCheck {
        valid: problems.is_empty(),
        normalized,
        exists,
        is_dir,
        readable,
        writable,
        sensitive,
        problems,
    }
}

/// `system.pathCreate{path}`：在**已存在的父目录**下新建一层目录。
///
/// 不递归创建（避免「路径打错一个层级就悄悄造出一串空目录」）；
/// 已存在且是目录时返回 `created=false`（幂等，不报错）。
pub fn path_create(raw: &str) -> Fallible<CreatedDir> {
    let analysis = analyze(raw);
    if let Some(problem) = analysis.problems.first() {
        return Err(CoreError::new(ErrorCode::InvalidArgument, format!("路径不可用：{problem}"))
            .with_details(serde_json::json!({"path": raw, "problems": analysis.problems})));
    }
    let path = analysis
        .path
        .ok_or_else(|| CoreError::new(ErrorCode::InvalidArgument, "路径不可用"))?;

    if path.exists() {
        if path.is_dir() {
            return Ok(CreatedDir {path: display(&path), created: false});
        }
        return Err(CoreError::new(ErrorCode::InvalidArgument, "同名文件已存在"));
    }

    let parent = path
        .parent()
        .ok_or_else(|| CoreError::new(ErrorCode::InvalidArgument, "缺少父目录"))?;
    if !parent.is_dir() {
        return Err(CoreError::new(ErrorCode::InvalidArgument, "父目录不存在"));
    }

    std::fs::create_dir(&path).map_err(|err| {
        let code = if err.kind() == std::io::ErrorKind::PermissionDenied {
            ErrorCode::InvalidArgument
        } else {
            ErrorCode::LibraryIoError
        };
        CoreError::new(code, format!("新建目录失败：{err}"))
    })?;

    Ok(CreatedDir {path: display(&path), created: true})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn analyze_rejects_empty_and_relative() {
        assert_eq!(analyze("").problems, vec!["empty"]);
        assert_eq!(analyze("   ").problems, vec!["empty"]);
        assert!(analyze("music/foo").problems.contains(&"notAbsolute".to_string()));
    }

    #[test]
    fn analyze_strips_quotes_and_normalizes_dots() {
        #[cfg(windows)]
        let raw = r#""C:\Users\example\Music\..\Music\.""#;
        #[cfg(not(windows))]
        let raw = r#""/home/example/Music/../Music/.""#;
        let analysis = analyze(raw);
        assert!(analysis.problems.is_empty(), "{:?}", analysis.problems);
        #[cfg(windows)]
        assert_eq!(display(&analysis.path.unwrap()), r"C:\Users\example\Music");
        #[cfg(not(windows))]
        assert_eq!(display(&analysis.path.unwrap()), "/home/example/Music");
    }

    #[test]
    fn path_check_reports_missing_and_sensitive() {
        #[cfg(windows)]
        let missing = r"C:\gently-does-not-exist-146\sub";
        #[cfg(not(windows))]
        let missing = "/gently-does-not-exist-146/sub";
        let check = path_check(missing, None);
        assert!(!check.valid);
        assert!(!check.exists);
        assert!(check.problems.contains(&"notFound".to_string()));

        #[cfg(windows)]
        let root = r"C:\";
        #[cfg(not(windows))]
        let root = "/";
        let check = path_check(root, None);
        assert!(check.sensitive);
    }

    #[test]
    fn browse_lists_only_directories() {
        let temp = std::env::temp_dir().join(format!("gently-browse-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(temp.join("child")).unwrap();
        std::fs::write(temp.join("file.txt"), b"x").unwrap();

        let result = browse(Some(&display(&temp)), None).unwrap();
        assert!(result.readable);
        assert_eq!(result.entries.len(), 1);
        assert_eq!(result.entries[0].name, "child");
        assert!(result.places.iter().any(|place| place.kind == "home") || result.places.is_empty() == false);

        let _ = std::fs::remove_dir_all(&temp);
    }

    #[test]
    fn create_dir_is_single_level_and_idempotent() {
        let temp = std::env::temp_dir().join(format!("gently-create-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(&temp).unwrap();

        let target = temp.join("new-folder");
        let created = path_create(&display(&target)).unwrap();
        assert!(created.created);
        let again = path_create(&display(&target)).unwrap();
        assert!(!again.created);
        /* 多级不存在 → 报错（不静默造一串空目录） */
        assert!(path_create(&display(&temp.join("a/b"))).is_err());

        let _ = std::fs::remove_dir_all(&temp);
    }
}
