//! 文案：复用 `src/i18n/locales/*.json`，**不新造**一套字符串表。
//!
//! 迁移后语言切换仍然是同一份 JSON，所以 zh/en 的键名、占位符（`{{count}}`）
//! 与 React 侧保持一致；缺键时回退成键名本身（一眼能看出漏了哪条）。

use bevy::prelude::*;

const ZH: &str = include_str!("../../src/i18n/locales/zh.json");
const EN: &str = include_str!("../../src/i18n/locales/en.json");

#[derive(Resource, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Lang {
    #[default]
    Zh,
    En,
}

impl Lang {
    pub fn toggled(self) -> Self {
        match self {
            Lang::Zh => Lang::En,
            Lang::En => Lang::Zh,
        }
    }
}

#[derive(Resource)]
pub struct Strings {
    zh: serde_json::Value,
    en: serde_json::Value,
}

impl Strings {
    pub fn load() -> Self {
        Self {
            zh: parse(ZH),
            en: parse(EN),
        }
    }

    /// 按点号路径取文案：`nav.local` / `page.local.subtitle`。
    pub fn t(&self, lang: Lang, key: &str) -> String {
        let root = match lang {
            Lang::Zh => &self.zh,
            Lang::En => &self.en,
        };
        let mut node = root;
        for part in key.split('.') {
            match node.get(part) {
                Some(next) => node = next,
                None => return key.to_string(),
            }
        }
        node.as_str()
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| key.to_string())
    }

    /// 带占位符的文案：`tf(lang, "page.local.subtitle", &[("count", "12".into())])`。
    pub fn tf(&self, lang: Lang, key: &str, args: &[(&str, String)]) -> String {
        let mut text = self.t(lang, key);
        for (name, value) in args {
            text = text.replace(&format!("{{{{{name}}}}}"), value);
        }
        text
    }
}

fn parse(raw: &str) -> serde_json::Value {
    serde_json::from_str(raw).expect("i18n locale JSON 解析失败")
}
