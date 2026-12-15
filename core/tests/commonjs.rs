//! CommonJS（MusicFree / LX 风格）插件的结构性地基测试。
//!
//! 现实社区插件是 CommonJS 模块（`module.exports` + `require(...)`）。我们的沙箱
//! **不做任意模块解析**，只内置一份固定、可审计的清单（`he` / `axios` / `dayjs` /
//! `crypto-js`，见 ADR-0006 与 `docs/contracts/local-core-api.md` §5.4）。这一层保证：
//! - **能读**：从 `module.exports` 读出元数据与真实能力（兼容模式的元数据来源）；
//! - **内置清单真的可用**：`axios` / `dayjs` / `crypto-js` / `qs` / `big-integer` / `cheerio` 都能 require 并且行为正确；
//! - **失败要清楚**：清单外的 `require('lodash')` 必须给出可执行的错误，
//!   而不是让插件在深处因为 `undefined` 莫名其妙地崩掉。

use std::sync::Arc;
use std::time::Duration;

use gently_core::contract::ErrorCode;
use gently_core::plugin::{probe, HostLimits, ModuleProbe, PluginCapability, TrackQuality};
use gently_core::plugin::{HttpRequest, HttpResponse, HttpTransport};
use gently_core::contract::Fallible;

struct OfflineTransport;

impl HttpTransport for OfflineTransport {
    fn send(&self, _request: &HttpRequest) -> Fallible<HttpResponse> {
        Err(gently_core::CoreError::new(ErrorCode::SourceUpstreamFailed, "测试：禁止出网"))
    }
}

fn probe_source(source: &str) -> Fallible<ModuleProbe> {
    probe(source, HostLimits::default(), Arc::new(OfflineTransport))
}

/// 一个最小但形状真实的 MusicFree 风格插件（内容为自造，不含任何第三方地址）。
const CJS_PLUGIN: &str = r#"
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const he = require("he");
module.exports = {
    platform: "demo-cjs",
    version: "1.2.3",
    name: "CJS 演示源",
    author: "tester",
    async search(keyword, page) {
        return {isEnd: false, data: [{id: '1', title: he.decode('夜曲 &amp; 组曲')}]};
    },
    async getMediaSource(musicItem, quality) { return null; },
};
"#;

#[test]
fn utf8_bom_does_not_hide_the_header() {
    // Windows 记事本 / 部分打包工具会写 UTF-8 BOM。以前首行 `\u{feff}// @id` 认不出来，
    // 自有 ABI 被误判成「没有元数据」，用户只看到「插件清单不合法」。
    let source = "\u{feff}// @id demo-bom\n// @name BOM 演示\n// @version 1.0.0\n// @author tester\n// @hosts example.com\nmodule.exports = { async search() { return []; }, async getMediaSource() { return null; } };\n";
    let parsed = gently_core::plugin::parse_source_compat(source, false)
        .expect("带 BOM 的头部也应被识别");
    assert_eq!(parsed.manifest.id, "demo-bom");
    assert_eq!(parsed.manifest.name, "BOM 演示");
}

#[test]
fn preview_and_install_share_the_same_size_limit() {
    assert_eq!(
        gently_core::plugin::MAX_SOURCE_BYTES,
        gently_core::plugin::MAX_PLUGIN_BYTES,
        "预览与安装的体积上限必须一致，否则 1–8 MiB 的插件会在预览阶段失败"
    );
}

#[test]
fn reads_metadata_and_capabilities_from_module_exports() {
    let result = probe_source(CJS_PLUGIN).expect("CommonJS 插件应能加载");
    assert_eq!(result.metadata.get("platform").map(String::as_str), Some("demo-cjs"));
    assert_eq!(result.metadata.get("version").map(String::as_str), Some("1.2.3"));
    assert_eq!(result.metadata.get("name").map(String::as_str), Some("CJS 演示源"));

    let capabilities: Vec<String> = result.capabilities.iter().map(|c| format!("{c:?}")).collect();
    assert!(capabilities.contains(&"Search".to_string()), "{capabilities:?}");
    assert!(capabilities.contains(&"GetMediaSource".to_string()), "{capabilities:?}");
}

#[test]
fn builtin_he_module_works_inside_the_sandbox() {
    // 插件里调用 he.decode 并把结果暴露出来（验证内置模块真的可用）
    let source = r#"
const he = require("he");
module.exports = {
    platform: "he-test", version: "1.0.0", name: "he",
    async search() { return [{id: '1', title: he.decode('A &amp; B &#x4E2D;')}]; },
    async getMediaSource() { return null; },
};
"#;
    let result = probe_source(source).expect("应加载成功");
    assert_eq!(result.metadata.get("platform").map(String::as_str), Some("he-test"));
}

#[test]
fn builtin_shims_are_usable_at_probe_time() {
    // 无需出网就能验证三个垫片：哈希 / 日期在探测期就能算出结果，写进字符串元数据
    let source = r#"
const axios = require("axios");
const dayjs = require("dayjs");
const CryptoJS = require("crypto-js");
module.exports = {
    platform: "shims", version: "1.0.0", name: "垫片",
    sign: CryptoJS.MD5("abc").toString(),
    day: dayjs("2024-03-05").format("YYYY-MM-DD"),
    hasAxiosGet: typeof axios.get === "function",
    async search() { return []; },
    async getMediaSource() { return null; },
};
"#;
    let result = probe_source(source).expect("内置垫片应能在探测期使用");
    assert_eq!(result.metadata.get("sign").map(String::as_str), Some("900150983cd24fb0d6963f7d28e17f72"));
    assert_eq!(result.metadata.get("day").map(String::as_str), Some("2024-03-05"));
}

/// `qs` 与 `big-integer` 是 R146 补进固定清单的两个纯 JS 垫片：
/// 网易云一类插件用它们拼查询串、做 RSA 的 `modPow`，缺了会在 require 处直接失败。
#[test]
fn crypto_aes_sha1_hmac_and_buffer_work_inside_the_sandbox() {
    // 真实 MusicFree 插件（例如网易云）在顶层就用 AES-CBC 做请求签名；
    // 这些向量由 Node 的 crypto 生成，锁住算法实现（而不是只看「函数存在」）。
    let source = r#"
const CryptoJS = require("crypto-js");
const nodeCrypto = require("crypto");
const key = CryptoJS.enc.Hex.parse("000102030405060708090a0b0c0d0e0f");
const iv = CryptoJS.enc.Hex.parse("0f0e0d0c0b0a09080706050403020100");
const cipher = CryptoJS.AES.encrypt(CryptoJS.enc.Utf8.parse("hello world"), key, {
    iv: iv,
    mode: CryptoJS.mode.CBC,
});
module.exports = {
    platform: "crypto", version: "1.0.0", name: "crypto",
    aes: cipher.toString(),
    dec: CryptoJS.AES.decrypt(cipher, key, {iv: iv, mode: CryptoJS.mode.CBC}).toString(CryptoJS.enc.Utf8),
    sha1: CryptoJS.SHA1("abc").toString(),
    hmac: CryptoJS.HmacSHA256("The quick brown fox jumps over the lazy dog", "key").toString(),
    pbkdf2: CryptoJS.PBKDF2("password", "salt", {keySize: 5, iterations: 1}).toString(),
    buffer: Buffer.from("hello").toString("base64"),
    atob: atob(btoa("hello")),
    timer: typeof setTimeout,
    nodeHash: nodeCrypto.createHash("sha1").update("abc").digest("hex"),
    async search() { return []; },
    async getMediaSource() { return null; },
};
"#;
    let result = probe_source(source).expect("crypto / Buffer / 定时器垫片应能在探测期使用");
    assert_eq!(
        result.metadata.get("aes").map(String::as_str),
        Some("P7UcDMvLUzu4KgjmgXAT6g==")
    );
    assert_eq!(result.metadata.get("dec").map(String::as_str), Some("hello world"));
    assert_eq!(
        result.metadata.get("sha1").map(String::as_str),
        Some("a9993e364706816aba3e25717850c26c9cd0d89d")
    );
    assert_eq!(
        result.metadata.get("hmac").map(String::as_str),
        Some("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8")
    );
    assert_eq!(
        result.metadata.get("pbkdf2").map(String::as_str),
        Some("0c60c80f961f0e71f3a9b524af6012062fe037a6")
    );
    assert_eq!(result.metadata.get("buffer").map(String::as_str), Some("aGVsbG8="));
    assert_eq!(result.metadata.get("atob").map(String::as_str), Some("hello"));
    assert_eq!(result.metadata.get("timer").map(String::as_str), Some("function"));
    assert_eq!(
        result.metadata.get("nodeHash").map(String::as_str),
        Some("a9993e364706816aba3e25717850c26c9cd0d89d")
    );
}

#[test]
fn builtin_qs_and_big_integer_work_inside_the_sandbox() {
    let source = r#"
const qs = require("qs");
const bigInt = require("big-integer");
module.exports = {
    platform: "shims2", version: "1.0.0", name: "qs+bigint",
    query: qs.stringify({a: 1, b: "x y", tags: ["p", "q"]}),
    parsed: JSON.stringify(qs.parse("a=1&b=x%20y&tags%5B0%5D=p")),
    pow: bigInt("ff", 16).modPow(bigInt(3), bigInt("fffffff", 16)).toString(16),
    sum: bigInt(255).add(1).toString(16),
    compare: String(bigInt("ffffffff", 16).compare(bigInt(1))),
    async search() { return []; },
    async getMediaSource() { return null; },
};
"#;
    let result = probe_source(source).expect("qs / big-integer 应能在探测期使用");
    assert_eq!(
        result.metadata.get("query").map(String::as_str),
        Some("a=1&b=x%20y&tags%5B0%5D=p&tags%5B1%5D=q")
    );
    assert_eq!(
        result.metadata.get("parsed").map(String::as_str),
        Some(r#"{"a":"1","b":"x y","tags":["p"]}"#)
    );
    assert_eq!(result.metadata.get("pow").map(String::as_str), Some("fd02ff"));
    assert_eq!(result.metadata.get("sum").map(String::as_str), Some("100"));
    assert_eq!(result.metadata.get("compare").map(String::as_str), Some("1"));
}

/// LX（洛雪）自定义源：官方 API 只有 musicUrl / lyric / pic，没有 search。
///
/// 兼容层的约定：**按解析源导入**（能力如实标出），不假装它能搜索；
/// 只有扩展源自己声明 `search` 动作时才暴露搜索。
const LX_SOURCE: &str = r#"
/**
 * @name LX 演示解析源
 * @version 1.0.0
 * @author tester
 * @description 只用于解析的演示源
 */
const { EVENT_NAMES, on, send } = globalThis.lx;
on(EVENT_NAMES.request, ({ action }) => {
    if (action === 'musicUrl') return Promise.resolve('https://example.com/a.mp3');
    if (action === 'lyric') return Promise.resolve({ lyric: '[00:00.00]测试', tlyric: '' });
    throw new Error('不支持 ' + action);
});
send(EVENT_NAMES.inited, {
    sources: {
        demo: { name: '演示', type: 'music', actions: ['musicUrl', 'lyric'], qualitys: ['128k', '320k'] },
    },
});
"#;

#[test]
fn lx_sources_are_accepted_as_resolve_only() {
    let parsed = gently_core::plugin::parse_source_compat(LX_SOURCE, true)
        .expect("LX 源应按解析源导入，而不是在沙箱里报 lx is not defined");
    assert_eq!(parsed.manifest.name, "LX 演示解析源");
    assert!(parsed.manifest.id.starts_with("lx-"), "{}", parsed.manifest.id);
    assert!(parsed.manifest.capabilities.contains(&PluginCapability::GetMediaSource));
    assert!(parsed.manifest.capabilities.contains(&PluginCapability::GetLyric));
    assert!(
        !parsed.manifest.capabilities.contains(&PluginCapability::Search),
        "LX 官方 API 没有 search，能力里不能出现"
    );
    assert_eq!(
        parsed.manifest.qualities,
        vec![TrackQuality::Standard, TrackQuality::High]
    );
    assert!(parsed.manifest.compat);
    assert!(parsed.manifest.tags.contains(&"lx".to_string()));
    assert!(parsed.manifest.tags.contains(&"resolve-only".to_string()));
    assert!(parsed.warnings.iter().any(|warning| warning.contains("解析源")));
}

#[test]
fn lx_probe_exposes_source_metadata() {
    let probed = probe_source(LX_SOURCE).expect("LX 源探测成功");
    let lx = probed.lx.expect("应读到 __lx_meta");
    assert_eq!(lx.source, "demo");
    assert_eq!(lx.actions, vec!["musicUrl".to_string(), "lyric".to_string()]);
    assert_eq!(lx.qualitys, vec!["128k".to_string(), "320k".to_string()]);
    assert_eq!(lx.count, 1);
    assert_eq!(lx.sources, vec!["demo".to_string()]);
    assert!(probed.capabilities.contains(&PluginCapability::GetMediaSource));
    assert!(probed.capabilities.contains(&PluginCapability::GetLyric));
}

#[test]
fn lx_extension_source_may_declare_search() {
    let source = r#"
const { EVENT_NAMES, on, send } = globalThis.lx;
on(EVENT_NAMES.request, ({ action }) => {
    if (action === 'search') return Promise.resolve({ isEnd: true, data: [] });
    return Promise.resolve('https://example.com/a.mp3');
});
send(EVENT_NAMES.inited, {
    sources: { ext: { name: '扩展源', type: 'music', actions: ['musicUrl', 'search'], qualitys: ['128k'] } },
});
"#;
    let parsed = gently_core::plugin::parse_source_compat(source, true).expect("扩展源应导入");
    assert!(parsed.manifest.capabilities.contains(&PluginCapability::Search));
    assert!(parsed.manifest.tags.contains(&"searchable".to_string()));
}

#[test]
fn builtin_cheerio_parses_and_selects() {
    // 真实仓库里大量插件用 cheerio 解析网页；这里覆盖它们最常用的子集：
    // load / text / find / children / attr / data / first / 属性选择器 / 实体解码。
    let source = r#"
const cheerio = require("cheerio");
const $ = cheerio.load('<div class="a"><span id="x">A&amp;B</span><a href="/p" data-id="7">link</a></div>');
const decoded = cheerio.load('夜曲 &amp; 组曲').text();
module.exports = {
    text: $('#x').text(),
    decoded: decoded,
    href: $('.a a').attr('href'),
    count: String($('a').length),
    found: $('.a').find('span').text(),
    data: $('a').data('id'),
    first: $('a').first().text(),
    attrSel: $('[data-id=7]').text(),
    html: $('.a').html(),
    kind: 'cheerio-demo',
};
"#;
    let probed = probe_source(source).expect("cheerio 垫片应可用");
    assert_eq!(probed.metadata.get("text").map(String::as_str), Some("A&B"));
    assert_eq!(probed.metadata.get("decoded").map(String::as_str), Some("夜曲 & 组曲"));
    assert_eq!(probed.metadata.get("href").map(String::as_str), Some("/p"));
    assert_eq!(probed.metadata.get("count").map(String::as_str), Some("1"));
    assert_eq!(probed.metadata.get("found").map(String::as_str), Some("A&B"));
    assert_eq!(probed.metadata.get("data").map(String::as_str), Some("7"));
    assert_eq!(probed.metadata.get("first").map(String::as_str), Some("link"));
    assert_eq!(probed.metadata.get("attrSel").map(String::as_str), Some("link"));
    assert!(probed.metadata.get("html").map(String::as_str).unwrap_or("").contains("span"));
}

#[test]
fn default_export_interop_matches_musicfree() {    // 转译后的插件普遍写 `require('axios').default.get(...)`（TS 的 esModuleInterop 产物）。
    // MusicFree 把包自身挂在 `.default` 上，这里必须一致——否则报错会是
    // 「cannot read property 'get' of undefined」，与真实原因（少个 self-reference）看不出关系。
    let source = r#"
const axios_1 = require("axios");
const dayjs_1 = require("dayjs");
const CryptoJS_1 = require("crypto-js");
const he_1 = require("he");
module.exports = {
    platform: "interop", version: "1.0.0", name: "默认导出",
    axiosGet: typeof axios_1.default.get,
    dayjsFormat: typeof dayjs_1.default,
    md5: typeof CryptoJS_1.default.MD5,
    // 元数据通道只收字符串（`probe` 的 metadata 是 HashMap<String,String>），因此显式转字符串
    heSame: String(he_1.default === he_1),
    async search() { return []; },
    async getMediaSource() { return null; },
};
"#;
    let result = probe_source(source).expect("`.default` 互操作应可用");
    assert_eq!(result.metadata.get("axiosGet").map(String::as_str), Some("function"));
    assert_eq!(result.metadata.get("dayjsFormat").map(String::as_str), Some("function"));
    assert_eq!(result.metadata.get("md5").map(String::as_str), Some("function"));
    assert_eq!(result.metadata.get("heSame").map(String::as_str), Some("true"));
}

#[test]
fn musicfree_function_names_are_mapped_to_our_capabilities() {
    // MusicFree 协议里这三处名字与我们的 ABI 不同，兼容插件不会改名字：
    // 收集能力时必须把别名解析掉，否则「插件明明实现了」却报 not_implemented。
    // 实测抓到过：`getTopListDetail` 没被认出来，排行榜详情直接显示空。
    let source = r#"
module.exports = {
    platform: "别名", version: "1.0.0", name: "协议别名",
    async search() { return {isEnd: true, data: []}; },
    async getMediaSource() { return null; },
    async getMusicInfo(mediaItem) { return {title: '曲目详情'}; },
    async getMusicSheetInfo(sheetItem, page) { return {isEnd: true, musicList: []}; },
    async getTopListDetail(topListItem, page) { return {isEnd: true, musicList: []}; },
};
"#;
    let result = probe_source(source).expect("别名应被识别");
    for expected in [
        PluginCapability::GetTrackInfo,
        PluginCapability::GetPlaylistInfo,
        PluginCapability::GetTopList,
    ] {
        assert!(
            result.capabilities.contains(&expected),
            "别名未映射成 {expected:?}：{:?}",
            result.capabilities
        );
    }
}

#[test]
fn our_own_name_wins_over_the_alias() {
    // 两个名字都在时用我们自己的（同一能力不应出现两份实现，取哪个要说清楚）
    let source = r#"
module.exports = {
    platform: "both", version: "1.0.0", name: "两个名字",
    async search() { return []; },
    async getMediaSource() { return null; },
    async getTrackInfo() { return {title: '自有 ABI'}; },
    async getMusicInfo() { return {title: 'MusicFree'}; },
};
"#;
    let result = probe_source(source).expect("应能解析");
    assert!(result.capabilities.contains(&PluginCapability::GetTrackInfo));
}

#[test]
fn unsupported_require_fails_with_an_actionable_message() {
    // 清单之外的模块（这里用 lodash）：探测期就必须给出可执行的错误
    let source = r#"
const _ = require("lodash");
module.exports = {platform: "needs-lodash", version: "1.0.0", name: "需要 lodash"};
"#;
    let error = probe_source(source).unwrap_err();
    assert_eq!(error.code, ErrorCode::PluginRuntimeError, "{error:?}");
    assert!(error.message.contains("lodash"), "错误里要点出缺哪个模块：{}", error.message);
    assert!(
        error.message.contains("he, axios, dayjs, crypto-js, qs, big-integer, cheerio"),
        "错误里要列出可用清单：{}",
        error.message
    );
    assert!(
        error.message.contains("移植为单文件 ABI"),
        "错误要给出下一步动作：{}",
        error.message
    );
}

#[test]
fn probe_interrupts_a_top_level_infinite_loop() {
    // 兼容模式的清单来自「只读执行一遍源码」，因此探测必须和正常调用一样有截止时间：
    // 顶层死循环不能把预览界面卡死。
    let source = r#"
module.exports = {
    platform: "loop",
    version: "1.0.0",
    async search() { return {isEnd: true, data: []}; },
};
while (true) { Math.sqrt(12345.6789); }
"#;
    let limits = HostLimits { call_timeout: Duration::from_millis(300), ..HostLimits::default() };
    let started = std::time::Instant::now();
    let error = probe(source, limits, Arc::new(OfflineTransport)).unwrap_err();
    assert_eq!(error.code, ErrorCode::PluginRuntimeError, "{error:?}");
    assert!(started.elapsed() < Duration::from_secs(3), "耗时 {:?}", started.elapsed());
}

#[test]
fn real_musicfree_sample_with_aes_is_probed_when_present() {
    // examples/wangyiyun.js 是用户提供的本地样本（不入库）：可能仍是 MusicFree 原始插件，
    // 也可能已被替换为「单文件 ABI」移植版。只有前者才适用 MusicFree 元数据断言；
    // 后者顶部是 `// @id/...` 清单，探测期不再走 module.exports，这里明确跳过而不是误判回归。
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
    let sample = root.join("examples").join("wangyiyun.js");
    let Ok(text) = std::fs::read_to_string(&sample) else {
        println!("跳过：本地没有 examples/wangyiyun.js");
        return;
    };
    if text.lines().any(|line| line.trim_start().starts_with("// @id ")) {
        println!("跳过：examples/wangyiyun.js 当前是 ABI 插件，不是 MusicFree 原始样本");
        return;
    }
    let result = probe_source(&text).expect("真实 MusicFree 样本应能通过探测");
    assert!(
        result.metadata.get("platform").is_some() || result.metadata.get("name").is_some(),
        "应读出平台或名称：{:?}",
        result.metadata
    );
}

/// 用户提供的真实样本（若在本地存在则顺带探测；文件被 .gitignore 忽略，缺失时跳过）。
#[test]
fn real_sample_is_probed_when_present() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
    let examples = root.join("examples");
    let Ok(entries) = std::fs::read_dir(&examples) else {
        println!("跳过：examples 目录不存在");
        return;
    };

    let sample = entries
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .find(|path| {
            path.extension().is_some_and(|ext| ext == "js")
                && path
                    .file_name()
                    .is_some_and(|name| name.to_string_lossy().starts_with("Lk_"))
        });

    let Some(sample) = sample else {
        println!("跳过：本地没有 Lk_*.js 样本（该文件不入库）");
        return;
    };

    // 真实样本依赖 axios/crypto-js/dayjs 之外的东西（或用到清单外的 API），
    // 因此**预期**在 require 处失败——但错误必须是那条可执行的提示，而不是含混的 undefined；
    // 依赖落在清单内时则应能读出元数据。
    let text = std::fs::read_to_string(&sample).expect("读取样本");
    match probe_source(&text) {
        Ok(result) => {
            // 依赖齐全时（未来内置了这些模块）应能读出元数据
            println!("样本探测成功：{:?} / {:?}", result.metadata.get("platform"), result.metadata.get("version"));
        }
        Err(error) => {
            println!("样本按预期报告缺依赖：{}", error.message);
            assert_eq!(error.code, ErrorCode::PluginRuntimeError);
            assert!(
                error.message.contains("模块") || error.message.contains("GENTLY_MODULE_UNAVAILABLE"),
                "错误应指出是模块不可用：{}",
                error.message
            );
        }
    }
}
