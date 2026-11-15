//! 主题：**唯一来源**仍是 `src/config/theme/theme.config.json`。
//!
//! 与 React 侧 `src/theme/**` 读同一份文件，不复制任何颜色常量——否则就会出现
//! 两份主题，改一处另一处不跟着变。CSS 变量在这里换成 Bevy 的
//! `BackgroundColor` / `TextColor`：组件只声明**角色**（`RoleBg("surface")`），
//! 由 [`apply_theme`] 按当前明暗模式解析，因此明暗切换不需要重建任何节点。

use std::collections::HashMap;

use bevy::color::Srgba;
use bevy::prelude::*;

/// 与 `src/theme/` 里注入的 CSS 变量同源。
const THEME_JSON: &str = include_str!("../../src/config/theme/theme.config.json");

/// 明暗模式（CSS 侧是 `data-theme`）。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Mode {
    #[default]
    Dark,
    Light,
}

impl Mode {
    pub fn toggled(self) -> Self {
        match self {
            Mode::Dark => Mode::Light,
            Mode::Light => Mode::Dark,
        }
    }
}

#[derive(Resource)]
pub struct Theme {
    light: HashMap<String, Color>,
    dark: HashMap<String, Color>,
    numbers: HashMap<String, f32>,
}

impl Theme {
    pub fn load() -> Self {
        let root: serde_json::Value =
            serde_json::from_str(THEME_JSON).expect("theme.config.json 不是合法 JSON");

        let mut light = HashMap::new();
        let mut dark = HashMap::new();
        let mut numbers = HashMap::new();

        // 品牌色两种模式共用，直接摊平到两张表里（`color("brand")` 不看模式）。
        if let Some(palette) = root.get("palette") {
            collect_colors(palette, "", &mut light);
            collect_colors(palette, "", &mut dark);
        }
        if let Some(scheme) = root.get("scheme") {
            if let Some(table) = scheme.get("light") {
                collect_colors(table, "", &mut light);
            }
            if let Some(table) = scheme.get("dark") {
                collect_colors(table, "", &mut dark);
            }
        }
        collect_numbers(&root, "", &mut numbers);

        Self { light, dark, numbers }
    }

    /// 取颜色角色：当前模式优先，缺失时退回深色表（再缺就是白色，便于一眼看出配错）。
    pub fn color(&self, mode: Mode, key: &str) -> Color {
        let table = match mode {
            Mode::Dark => &self.dark,
            Mode::Light => &self.light,
        };
        table
            .get(key)
            .copied()
            .or_else(|| self.dark.get(key).copied())
            .unwrap_or(Color::WHITE)
    }

    /// 取数值度量（如 `components.sidebar.width`）。`"10px"` / `"0.75rem"` 也会解析。
    pub fn num(&self, path: &str) -> f32 {
        self.numbers.get(path).copied().unwrap_or(0.0)
    }

    pub fn num_or(&self, path: &str, fallback: f32) -> f32 {
        self.numbers.get(path).copied().unwrap_or(fallback)
    }
}

/// 当前明暗模式；改它即触发 [`apply_theme`] 重算所有角色节点。
#[derive(Resource)]
pub struct UiTheme {
    pub mode: Mode,
}

/// 表面是否半透明（视频背景要透出来时才开）。
#[derive(Resource)]
pub struct Translucent(pub bool);

/// 背景色角色。
#[derive(Component)]
pub struct RoleBg(pub &'static str);

/// 文字色角色。
#[derive(Component)]
pub struct RoleFg(pub &'static str);

/// 不透明背景角色：全屏页面用（视频背景的半透明只应作用于常规面板）。
#[derive(Component)]
pub struct RoleBgOpaque(pub &'static str);

/// 边框色角色。
#[derive(Component)]
pub struct RoleBorder(pub &'static str);

/// 透明：没有角色背景的节点用（如未悬浮的列表行）。
pub const TRANSPARENT: Color = Color::NONE;

/// 按当前模式把角色解析成实际颜色。只在主题/模式变化时跑。
pub fn apply_theme(
    theme: Res<Theme>,
    ui: Res<UiTheme>,
    translucent: Option<Res<Translucent>>,
    mut backgrounds: Query<(&RoleBg, &mut BackgroundColor), Without<RoleBgOpaque>>,
    mut opaque_backgrounds: Query<(&RoleBgOpaque, &mut BackgroundColor)>,
    mut texts: Query<(&RoleFg, &mut TextColor)>,
    mut borders: Query<(&RoleBorder, &mut BorderColor)>,
) {
    if !ui.is_changed() && !theme.is_changed() {
        return;
    }
    /* 背景视频要透出来：只给**背景**加透明度，文字与边框保持不透明。
       按角色分开：整窗背景最透（视频主要露在这里），内容面稍收一点保可读性。 */
    let translucent_on = translucent.is_some_and(|flag| flag.0);
    for (role, mut color) in &mut backgrounds {
        let alpha = if translucent_on {
            match role.0 {
                "app" => 0.55,
                "subtle" => 0.80,
                "surface" => 0.90,
                _ => 1.0,
            }
        } else {
            1.0
        };
        color.0 = with_alpha(theme.color(ui.mode, role.0), alpha);
    }
    for (role, mut color) in &mut opaque_backgrounds {
        color.0 = theme.color(ui.mode, role.0);
    }
    for (role, mut color) in &mut texts {
        color.0 = theme.color(ui.mode, role.0);
    }
    for (role, mut color) in &mut borders {
        color.set_all(theme.color(ui.mode, role.0));
    }
}

fn with_alpha(color: Color, alpha: f32) -> Color {
    if alpha >= 1.0 {
        return color;
    }
    let base = color.to_srgba();
    Color::from(Srgba::new(base.red, base.green, base.blue, base.alpha * alpha))
}

fn collect_colors(value: &serde_json::Value, prefix: &str, out: &mut HashMap<String, Color>) {
    let serde_json::Value::Object(map) = value else {
        return;
    };
    for (key, child) in map {
        let path = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{prefix}.{key}")
        };
        match child {
            serde_json::Value::String(text) if looks_like_color(text) => {
                out.insert(path, parse_color(text));
            }
            serde_json::Value::Object(_) => collect_colors(child, &path, out),
            _ => {}
        }
    }
}

fn looks_like_color(text: &str) -> bool {
    let text = text.trim();
    text.starts_with('#') || text.starts_with("rgb(") || text.starts_with("rgba(")
}

fn parse_color(text: &str) -> Color {
    let text = text.trim();

    if let Some(hex) = text.strip_prefix('#') {
        let digits: Vec<u8> = hex
            .chars()
            .filter_map(|ch| ch.to_digit(16).map(|d| d as u8))
            .collect();
        let (r, g, b) = match digits.len() {
            6 => (
                digits[0] * 16 + digits[1],
                digits[2] * 16 + digits[3],
                digits[4] * 16 + digits[5],
            ),
            3 => (digits[0] * 17, digits[1] * 17, digits[2] * 17),
            _ => return Color::WHITE,
        };
        return Color::from(Srgba::new(
            f32::from(r) / 255.0,
            f32::from(g) / 255.0,
            f32::from(b) / 255.0,
            1.0,
        ));
    }

    if let Some(inner) = text
        .strip_prefix("rgba(")
        .or_else(|| text.strip_prefix("rgb("))
    {
        let inner = inner.trim_end_matches(')');
        let parts: Vec<f32> = inner
            .split(',')
            .filter_map(|part| part.trim().parse::<f32>().ok())
            .collect();
        if parts.len() >= 3 {
            let alpha = parts.get(3).copied().unwrap_or(1.0);
            return Color::from(Srgba::new(
                parts[0] / 255.0,
                parts[1] / 255.0,
                parts[2] / 255.0,
                alpha,
            ));
        }
    }

    Color::WHITE
}

fn collect_numbers(value: &serde_json::Value, prefix: &str, out: &mut HashMap<String, f32>) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, child) in map {
                let path = if prefix.is_empty() {
                    key.clone()
                } else {
                    format!("{prefix}.{key}")
                };
                collect_numbers(child, &path, out);
            }
        }
        serde_json::Value::Number(number) => {
            if let Some(value) = number.as_f64() {
                out.insert(prefix.to_string(), value as f32);
            }
        }
        serde_json::Value::String(text) => {
            let text = text.trim();
            if let Some(px) = text.strip_suffix("px").and_then(|v| v.trim().parse::<f32>().ok()) {
                out.insert(prefix.to_string(), px);
            } else if let Some(rem) = text.strip_suffix("rem").and_then(|v| v.trim().parse::<f32>().ok()) {
                out.insert(prefix.to_string(), rem * 16.0);
            }
        }
        _ => {}
    }
}


