//! 订阅与社区仓库索引（契约 §6）。
//!
//! 分发不依赖我们的服务器：社区把 `repository.json` + `*.js` 放在任意静态托管上，
//! 用户自己填地址（ADR-0005：**不预置任何订阅**）。
//!
//! 索引来自陌生人，因此这里按不可信输入处理：
//! - `fileName` 必须是**纯文件名**（拒绝路径分隔符与 `..`，防目录穿越）；
//! - `downloadUrl` 必须是 **HTTPS**，且**不得指向回环/内网地址**（防 SSRF）；
//! - `sha256` 有则校验，缺则记录「无校验」提示（不阻断，用户自己决定）。

use serde::{Deserialize, Serialize};

use crate::contract::{CoreError, ErrorCode, Fallible};

use super::transport::host_of;

/// 索引里的单个插件条目（字段与 Legado 社区仓库规范同构，字段只增不改）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionSourceEntry {
    pub name: String,
    pub file_name: String,
    pub download_url: String,
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub group: String,
    #[serde(default)]
    pub logo: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub file_size: u64,
    #[serde(default)]
    pub updated_at: String,
    /// 可选：有则安装后校验内容
    #[serde(default)]
    pub sha256: Option<String>,
    /// 可选：便于安装前展示网络范围
    #[serde(default)]
    pub hosts: Vec<String>,
    #[serde(default)]
    pub qualities: Vec<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionIndex {
    pub name: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub url: Option<String>,
    pub sources: Vec<SubscriptionSourceEntry>,
    /// 解析时被跳过的条目说明（非致命；例如某条 url 是 http 或私有地址）。
    /// 只用于日志 / 未来的 UI 提示，不参与安装决策。
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
}

impl SubscriptionIndex {
    pub fn find(&self, file_name: &str) -> Option<&SubscriptionSourceEntry> {
        self.sources.iter().find(|entry| entry.file_name == file_name)
    }
}

/// 解析并校验索引（自有 `repository.json` 格式）。任何非法条目都会让整份索引被拒
/// （避免「安静地少了一半条目」）。
/// 把用户常粘贴的 **GitHub 仓库页 / 文件页**转成原始文件地址。
///
/// 为什么需要：用户分享的是仓库主页（`https://github.com/<owner>/<repo>`），直接拉会拿到 HTML，
/// 订阅解析必然失败。这里只做**通用形状**转换，不内置任何具体仓库：
/// - 仓库主页 → `.../HEAD/plugins.json`（MusicFree 社区的约定文件名）；
/// - `blob/<ref>/<path>` → `raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>`；
/// - 其它地址原样返回（非 GitHub 的自有 `repository.json` 不受影响）。
pub fn normalize_subscription_url(input: &str) -> String {
    let trimmed = input.trim();
    /* 不把 http 自动升级成 https：那会掩盖用户填错协议，也绕过了「必须 HTTPS」
       的安全约定（订阅与插件下载都走同一条规则）。用户应粘贴 https 地址。 */

    /* GitHub 仓库页 / 文件页 / raw 页：用户从浏览器地址栏复制过来的常见形态。
       只做通用形状转换，不内置任何具体仓库（ADR-0005）。 */
    if let Some(rest) = trimmed.strip_prefix("https://github.com/") {
        let parts: Vec<&str> = rest.trim_end_matches('/').split('/').collect();
        if parts.len() == 2 && !parts[0].is_empty() && !parts[1].is_empty() {
            return format!(
                "https://raw.githubusercontent.com/{}/{}/HEAD/plugins.json",
                parts[0], parts[1]
            );
        }
        if parts.len() >= 5 && (parts[2] == "blob" || parts[2] == "raw") && !parts[3].is_empty() {
            let path = parts[4..].join("/");
            return format!(
                "https://raw.githubusercontent.com/{}/{}/{}/{}",
                parts[0], parts[1], parts[3], path
            );
        }
    }

    /* gist 页面 → raw。多文件 gist 需要具体文件名，这里只处理单文件默认入口，
       失败时由下载状态码给出可读错误。 */
    if let Some(rest) = trimmed.strip_prefix("https://gist.github.com/") {
        let parts: Vec<&str> = rest.trim_end_matches('/').split('/').collect();
        if parts.len() == 2 && !parts[0].is_empty() && !parts[1].is_empty() {
            return format!(
                "https://gist.githubusercontent.com/{}/{}/raw",
                parts[0], parts[1]
            );
        }
    }

    trimmed.to_string()
}

pub fn parse_index(json: &str) -> Fallible<SubscriptionIndex> {
    let mut index: SubscriptionIndex = serde_json::from_str(json).map_err(|err| {
        CoreError::new(ErrorCode::SubscriptionInvalidIndex, format!("索引不是合法 JSON：{err}"))
            .with_details(serde_json::json!({ "reason": err.to_string() }))
    })?;

    // 先规范化每条下载地址（GitHub 文件页 / raw 页），再做安全校验。
    for entry in &mut index.sources {
        entry.download_url = normalize_subscription_url(&entry.download_url);
    }
    validate_index(&index)?;
    Ok(index)
}

/// 解析**任意受支持格式**的索引（R139）。
///
/// 先按自有 `repository.json` 解析；失败时再尝试 MusicFree 风格的
/// `{desc?, plugins:[{name,url,version?}]}`。这样「用户自己填一个社区列表」不必先转格式，
/// 也不必在仓库里预置任何第三方地址（ADR-0005）。
///
/// MusicFree 列表没有 `fileName` / `hosts` / `sha256`：
/// - `fileName` 从 URL 的 basename 确定性派生（冲突时加序号），刷新前后保持稳定；
/// - `hosts` 留空 → 安装后走兼容模式，由实际观测到的域名收敛（TOFU，见 host.rs）；
/// - `sha256` 留空 → 现有逻辑会提示「无校验和」，不阻断用户。
pub fn parse_index_any(json: &str) -> Fallible<SubscriptionIndex> {
    match parse_index(json) {
        Ok(index) => Ok(index),
        Err(primary) => {
            match parse_plugin_list_index(json) {
                Ok(Some(index)) => Ok(index),
                Ok(None) => match parse_sources_list_index(json) {
                    Ok(Some(index)) => Ok(index),
                    Ok(None) => Err(primary),
                    Err(err) => Err(err),
                },
                Err(err) => Err(err),
            }
        }
    }
}

/// MusicFree 风格的插件列表；不是该形状时返回 `Ok(None)`（让调用方回原始错误）。
fn parse_plugin_list_index(json: &str) -> Fallible<Option<SubscriptionIndex>> {
    #[derive(Deserialize)]
    struct RawList {
        #[serde(default)]
        desc: String,
        #[serde(default)]
        plugins: Vec<RawPlugin>,
    }

    #[derive(Deserialize)]
    struct RawPlugin {
        #[serde(default)]
        name: String,
        #[serde(default)]
        url: String,
        #[serde(default)]
        version: String,
    }

    let Ok(raw) = serde_json::from_str::<RawList>(json) else {
        return Ok(None);
    };
    if raw.plugins.is_empty() {
        return Ok(None);
    }

    let name = if raw.desc.trim().is_empty() {
        "插件列表".to_string()
    } else {
        raw.desc.trim().to_string()
    };

    let mut sources = Vec::with_capacity(raw.plugins.len());
    let mut problems: Vec<serde_json::Value> = Vec::new();
    let mut used_names: std::collections::HashSet<String> = std::collections::HashSet::new();

    for (position, plugin) in raw.plugins.iter().enumerate() {
        let url = normalize_subscription_url(&plugin.url);
        let invalid_reason = if plugin.name.trim().is_empty() {
            Some("缺少 name")
        } else if host_of(&url).is_none() {
            Some("url 不是绝对地址")
        } else if !url.starts_with("https://") {
            Some("url 不是 HTTPS")
        } else if is_private_host(&host_of(&url).unwrap_or_default()) {
            Some("url 指向回环/内网地址")
        } else {
            None
        };
        if let Some(reason) = invalid_reason {
            problems.push(serde_json::json!({
                "index": position, "field": "url", "value": plugin.url, "expect": reason
            }));
            // 单条坏地址不再拖垮整份列表：跳过它，其余条目照常可装。
            continue;
        }

        let mut file_name = plugin_file_name(&url, position);
        while used_names.contains(&file_name) {
            let stem = file_name.strip_suffix(".js").unwrap_or(&file_name);
            file_name = format!("{stem}-{}.js", position + 1);
        }
        used_names.insert(file_name.clone());

        sources.push(SubscriptionSourceEntry {
            name: plugin.name.trim().to_string(),
            file_name,
            download_url: url,
            /* 版本只用于「有没有更新」的展示；不是语义化版本时退回 0.0.0（不阻断安装） */
            version: normalize_list_version(&plugin.version),
            author: String::new(),
            url: String::new(),
            group: String::new(),
            logo: String::new(),
            description: String::new(),
            tags: Vec::new(),
            enabled: true,
            file_size: 0,
            updated_at: String::new(),
            sha256: None,
            hosts: Vec::new(),
            qualities: Vec::new(),
        });
    }

    if sources.is_empty() {
        return Err(invalid(
            "插件列表没有可用条目",
            serde_json::json!({ "format": "plugin-list", "problems": problems }),
        ));
    }

    let warnings = problems
        .iter()
        .map(|problem| format!("已跳过一条非法条目：{problem}"))
        .collect::<Vec<_>>();

    Ok(Some(SubscriptionIndex {
        name,
        version: String::new(),
        updated_at: String::new(),
        url: None,
        sources,
        warnings,
    }))
}

/// Legado / LX 社区常见的 `{name?, sources:[{name,url,version?}]}` 形状，
/// 以及顶层直接的 `[{name,url}]` 数组。
///
/// 与 MusicFree 列表同一策略：坏条目跳过并记 warning，只有**一条都用不了**才报错。
fn parse_sources_list_index(json: &str) -> Fallible<Option<SubscriptionIndex>> {
    #[derive(Deserialize)]
    struct RawSource {
        #[serde(default)]
        name: String,
        #[serde(default)]
        url: String,
        #[serde(default, alias = "downloadUrl")]
        download_url: String,
        #[serde(default)]
        version: String,
        #[serde(default, alias = "fileName")]
        file_name: String,
        #[serde(default)]
        author: String,
        #[serde(default)]
        description: String,
    }

    #[derive(Deserialize)]
    struct RawEnvelope {
        #[serde(default)]
        name: String,
        #[serde(default)]
        desc: String,
        sources: Option<Vec<RawSource>>,
    }

    let (title, raw_sources) = if let Ok(list) = serde_json::from_str::<Vec<RawSource>>(json) {
        if list.is_empty() {
            return Ok(None);
        }
        (String::new(), list)
    } else {
        let Ok(envelope) = serde_json::from_str::<RawEnvelope>(json) else {
            return Ok(None);
        };
        let Some(sources) = envelope.sources else {
            return Ok(None);
        };
        let title = if !envelope.name.trim().is_empty() {
            envelope.name
        } else {
            envelope.desc
        };
        (title, sources)
    };

    if raw_sources.is_empty() {
        return Ok(None);
    }
    /* 带 `downloadUrl` / `fileName` 的 sources 是**自有 repository.json 的形状**。
       它若已被 `parse_index` 拒绝（例如路径穿越），不能在这里用「派生安全文件名」
       绕过原错误——那会让一次本该失败的刷新静默成功。 */
    if raw_sources
        .iter()
        .any(|source| !source.download_url.is_empty() || !source.file_name.is_empty())
    {
        return Ok(None);
    }

    let mut sources = Vec::with_capacity(raw_sources.len());
    let mut warnings: Vec<String> = Vec::new();
    let mut used_names: std::collections::HashSet<String> = std::collections::HashSet::new();

    for (position, raw) in raw_sources.iter().enumerate() {
        let raw_url = if !raw.download_url.trim().is_empty() {
            raw.download_url.as_str()
        } else {
            raw.url.as_str()
        };
        let url = normalize_subscription_url(raw_url);
        let invalid_reason = if raw.name.trim().is_empty() {
            Some("缺少 name")
        } else if url.is_empty() || host_of(&url).is_none() {
            Some("url 不是绝对地址")
        } else if !url.starts_with("https://") {
            Some("url 不是 HTTPS")
        } else if is_private_host(&host_of(&url).unwrap_or_default()) {
            Some("url 指向回环/内网地址")
        } else {
            None
        };
        if let Some(reason) = invalid_reason {
            warnings.push(format!(
                "第 {} 条（{}，{}）已跳过：{reason}",
                position + 1,
                raw.name,
                raw_url
            ));
            continue;
        }

        let mut file_name = if is_plain_file_name(raw.file_name.trim()) {
            raw.file_name.trim().to_string()
        } else {
            plugin_file_name(&url, position)
        };
        while used_names.contains(&file_name) {
            let stem = file_name.strip_suffix(".js").unwrap_or(&file_name);
            file_name = format!("{stem}-{}.js", position + 1);
        }
        used_names.insert(file_name.clone());

        sources.push(SubscriptionSourceEntry {
            name: raw.name.trim().to_string(),
            file_name,
            download_url: url,
            version: normalize_list_version(&raw.version),
            author: raw.author.trim().to_string(),
            url: String::new(),
            group: String::new(),
            logo: String::new(),
            description: raw.description.trim().to_string(),
            tags: Vec::new(),
            enabled: true,
            file_size: 0,
            updated_at: String::new(),
            sha256: None,
            hosts: Vec::new(),
            qualities: Vec::new(),
        });
    }

    if sources.is_empty() {
        return Err(invalid(
            "订阅列表没有可用条目",
            serde_json::json!({ "format": "sources-list", "warnings": warnings }),
        ));
    }

    Ok(Some(SubscriptionIndex {
        name: if title.trim().is_empty() {
            "插件列表".to_string()
        } else {
            title.trim().to_string()
        },
        version: String::new(),
        updated_at: String::new(),
        url: None,
        sources,
        warnings,
    }))
}

/// 从插件 URL 派生一个**稳定、纯粹**的文件名（不含路径 / `..` / 协议）。
fn plugin_file_name(url: &str, position: usize) -> String {
    let without_query = url.split(['?', '#']).next().unwrap_or(url);
    let base = without_query.rsplit('/').next().unwrap_or_default();
    let sanitized: String = base
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = sanitized.trim_start_matches('.').to_string();
    if is_plain_file_name(&trimmed)
        && (trimmed.ends_with(".js") || trimmed.ends_with(".mjs"))
    {
        trimmed
    } else {
        format!("plugin-{}.js", position + 1)
    }
}

/// 列表里的版本可能为空 / 不是 semver：空或明显非版本号的给 `0.0.0`。
fn normalize_list_version(value: &str) -> String {
    let trimmed = value.trim();
    let looks_like_version = !trimmed.is_empty()
        && trimmed
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '-' || ch == '+');
    if looks_like_version {
        trimmed.to_string()
    } else {
        "0.0.0".to_string()
    }
}

fn validate_index(index: &SubscriptionIndex) -> Fallible<()> {
    if index.name.trim().is_empty() {
        return Err(invalid("索引缺少 name", serde_json::json!({ "field": "name" })));
    }

    let mut problems: Vec<serde_json::Value> = Vec::new();
    for (position, entry) in index.sources.iter().enumerate() {
        if entry.name.trim().is_empty() {
            problems.push(serde_json::json!({ "index": position, "field": "name" }));
        }
        if !is_plain_file_name(&entry.file_name) {
            problems.push(serde_json::json!({
                "index": position,
                "field": "fileName",
                "value": entry.file_name,
                "expect": "纯文件名（不含路径分隔符与 ..）"
            }));
        }
        match host_of(&entry.download_url) {
            None => problems.push(serde_json::json!({
                "index": position, "field": "downloadUrl", "value": entry.download_url,
                "expect": "https:// 开头的绝对地址"
            })),
            Some(_) if !entry.download_url.starts_with("https://") => problems.push(serde_json::json!({
                "index": position, "field": "downloadUrl", "value": entry.download_url,
                "expect": "必须是 HTTPS"
            })),
            Some(host) if is_private_host(&host) => problems.push(serde_json::json!({
                "index": position, "field": "downloadUrl", "value": entry.download_url,
                "expect": "不得指向回环/内网地址"
            })),
            Some(_) => {}
        }
        if entry.version.trim().is_empty() {
            problems.push(serde_json::json!({ "index": position, "field": "version" }));
        }
        if entry.sha256.as_deref().is_some_and(|value| value.len() != 64) {
            problems.push(serde_json::json!({
                "index": position, "field": "sha256", "expect": "64 位十六进制"
            }));
        }
    }

    if !problems.is_empty() {
        return Err(invalid("索引包含非法条目", serde_json::json!({ "problems": problems })));
    }

    Ok(())
}

fn invalid(message: &str, details: serde_json::Value) -> CoreError {
    CoreError::new(ErrorCode::SubscriptionInvalidIndex, message).with_details(details)
}

/// 纯文件名：不得包含路径分隔符、`..` 或协议前缀。
pub fn is_plain_file_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && !name.contains(':')
        && name != "."
}

/// 回环 / 私有 / 链路本地地址：核心主动发起的下载必须拒绝（防 SSRF）。
pub fn is_private_host(host: &str) -> bool {
    let host = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".localhost") || host.ends_with(".local") {
        return true;
    }
    if host.is_empty() {
        return true;
    }
    // IPv4 字面量
    let octets: Vec<&str> = host.split('.').collect();
    if octets.len() == 4 && octets.iter().all(|part| part.parse::<u8>().is_ok()) {
        let first: u8 = octets[0].parse().unwrap_or(0);
        let second: u8 = octets[1].parse().unwrap_or(0);
        return first == 10
            || first == 127
            || (first == 169 && second == 254)
            || (first == 172 && (16..=31).contains(&second))
            || (first == 192 && second == 168)
            || first == 0;
    }
    // IPv6：只挡最常见的回环/唯一本地/链路本地
    if host.contains(':') {
        return host == "::1"
            || host.starts_with("fc")
            || host.starts_with("fd")
            || host.starts_with("fe80");
    }
    false
}

/// 订阅记录（`subscriptions` 表）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    pub id: String,
    pub name: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<i64>,
    pub count: i64,
    /// 最近一次刷新失败的原因（有值时 UI 提示，但旧索引仍可用）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// 索引条目 + 本地安装状态（`plugin.catalog.list` 的返回体）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    #[serde(flatten)]
    pub entry: SubscriptionSourceEntry,
    pub subscription_id: String,
    pub subscription_name: String,
    pub installed: bool,
    pub update_available: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = r#"{
        "name": "示例社区仓库", "version": "1.0.0", "updatedAt": "2026-10-07T00:00:00Z",
        "url": "https://example.com/community-index",
        "sources": [{
            "name": "示例音源", "fileName": "example.js",
            "downloadUrl": "https://example.com/plugins/example.js",
            "version": "1.0.0", "author": "someone", "tags": ["示例"], "enabled": true,
            "fileSize": 1234, "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
        }]
    }"#;

    #[test]
    fn github_repo_and_blob_urls_normalize_to_raw() {
        assert_eq!(
            normalize_subscription_url("https://github.com/acme/demo/"),
            "https://raw.githubusercontent.com/acme/demo/HEAD/plugins.json"
        );
        assert_eq!(
            normalize_subscription_url("https://github.com/acme/demo/blob/main/list.json"),
            "https://raw.githubusercontent.com/acme/demo/main/list.json"
        );
        assert_eq!(
            normalize_subscription_url("https://example.com/repository.json"),
            "https://example.com/repository.json"
        );
        // 非仓库根 / 非 blob：不猜
        assert_eq!(
            normalize_subscription_url("https://github.com/acme"),
            "https://github.com/acme"
        );
    }

    #[test]
    fn parses_a_valid_index() {
        let index = parse_index(GOOD).expect("应解析成功");
        assert_eq!(index.name, "示例社区仓库");
        assert_eq!(index.sources.len(), 1);
        assert!(index.find("example.js").is_some());
    }

    #[test]
    fn rejects_path_traversal_in_file_name() {
        for bad in ["../evil.js", "sub/evil.js", "..\\\\evil.js", "C:evil.js", ""] {
            let json = GOOD.replace("example.js", bad);
            let err = parse_index(&json).unwrap_err();
            assert_eq!(err.code, ErrorCode::SubscriptionInvalidIndex, "{bad}");
            assert!(
                err.details.unwrap().to_string().contains("fileName"),
                "应指出 fileName 非法：{bad}"
            );
        }
    }

    #[test]
    fn rejects_private_and_plain_http_download_urls() {
        for bad in [
            "http://example.com/a.js",
            "https://127.0.0.1/a.js",
            "https://localhost/a.js",
            "https://192.168.1.10/a.js",
            "https://10.0.0.5/a.js",
            "https://169.254.1.1/a.js",
        ] {
            let json = GOOD.replace("https://example.com/plugins/example.js", bad);
            let err = parse_index(&json).unwrap_err();
            assert_eq!(err.code, ErrorCode::SubscriptionInvalidIndex, "{bad}");
        }
    }

    #[test]
    fn private_host_detection_is_not_overzealous() {
        assert!(!is_private_host("example.com"));
        assert!(!is_private_host("api.example.com"));
        // 容易误判的边界：169.253 与 172.32 都是公网
        assert!(!is_private_host("169.253.1.1"));
        assert!(!is_private_host("172.32.0.1"));
        assert!(is_private_host("172.16.0.1"));
        assert!(is_private_host("172.31.255.255"));
    }

    #[test]
    fn malformed_json_is_invalid_index() {
        let err = parse_index("{ nope").unwrap_err();
        assert_eq!(err.code, ErrorCode::SubscriptionInvalidIndex);
    }

    #[test]
    fn musicfree_plugin_list_is_normalized() {
        let json = r#"{
            "desc": "示例插件列表",
            "plugins": [
                {"name": "A", "url": "https://example.com/a.js", "version": "1.2.0"},
                {"name": "B", "url": "https://example.com/a.js?v=2"},
                {"name": "C", "url": "https://example.com/path/c.js"}
            ]
        }"#;
        let index = parse_index_any(json).expect("MusicFree 列表应能识别");
        assert_eq!(index.name, "示例插件列表");
        assert_eq!(index.sources.len(), 3);
        /* fileName 从 URL 派生且去重（刷新前后稳定） */
        assert_eq!(index.sources[0].file_name, "a.js");
        assert_eq!(index.sources[1].file_name, "a-2.js");
        assert_eq!(index.sources[2].file_name, "c.js");
        /* 没有版本 → 0.0.0，不阻断安装 */
        assert_eq!(index.sources[2].version, "0.0.0");
        /* 列表不声明 hosts：安装后走兼容模式（TOFU 收敛） */
        assert!(index.sources[0].hosts.is_empty());
        assert!(index.sources[0].sha256.is_none());
    }

    #[test]
    fn musicfree_list_still_rejects_private_and_plain_http_urls() {
        for bad in ["http://example.com/a.js", "https://127.0.0.1/a.js"] {
            let json = format!(
                r#"{{"name": "x", "plugins": [{{"name": "A", "url": "{bad}"}}]}}"#
            );
            let err = parse_index_any(&json).unwrap_err();
            assert_eq!(err.code, ErrorCode::SubscriptionInvalidIndex, "{bad}");
        }
    }

    #[test]
    fn arbitrary_json_is_not_mistaken_for_a_plugin_list() {
        let err = parse_index_any(r#"{"hello": "world"}"#).unwrap_err();
        assert_eq!(err.code, ErrorCode::SubscriptionInvalidIndex);
    }

    #[test]
    fn legado_style_sources_list_is_accepted() {
        let json = r#"{
            "name": "示例订阅",
            "sources": [
                {"name": "A", "url": "https://example.com/a.js", "version": "1.2.0"},
                {"name": "B", "url": "https://example.com/b.js"}
            ]
        }"#;
        let index = parse_index_any(json).expect("Legado 风格 sources 列表应能识别");
        assert_eq!(index.name, "示例订阅");
        assert_eq!(index.sources.len(), 2);
        assert_eq!(index.sources[0].file_name, "a.js");
        assert_eq!(index.sources[1].version, "0.0.0");
        assert!(index.warnings.is_empty(), "{:?}", index.warnings);
    }

    #[test]
    fn top_level_plugin_array_is_accepted() {
        let json = r#"[
            {"name": "A", "url": "https://example.com/a.js"},
            {"name": "B", "url": "https://example.com/b.js"}
        ]"#;
        let index = parse_index_any(json).expect("顶层数组应能识别");
        assert_eq!(index.sources.len(), 2);
        assert_eq!(index.sources[1].version, "0.0.0");
    }

    #[test]
    fn mixed_list_skips_bad_entries_instead_of_rejecting_everything() {
        let json = r#"{"sources": [
            {"name": "A", "url": "https://example.com/a.js"},
            {"name": "bad", "url": "https://127.0.0.1/evil.js"},
            {"name": "B", "url": "https://example.com/b.js"}
        ]}"#;
        let index = parse_index_any(json).expect("坏条目应被跳过，好条目仍可装");
        assert_eq!(index.sources.len(), 2);
        assert_eq!(index.sources[0].name, "A");
        assert_eq!(index.sources[1].name, "B");
        assert_eq!(index.warnings.len(), 1, "{:?}", index.warnings);
        assert!(index.warnings[0].contains("127.0.0.1"), "{:?}", index.warnings);
    }

    #[test]
    fn own_index_normalizes_github_blob_download_urls() {
        let json = GOOD.replace(
            "https://example.com/plugins/example.js",
            "https://github.com/acme/demo/blob/main/plugin.js",
        );
        let index = parse_index(&json).expect("GitHub 文件页应被规范化为 raw 地址");
        assert_eq!(
            index.sources[0].download_url,
            "https://raw.githubusercontent.com/acme/demo/main/plugin.js"
        );
    }
}
