//! gently 播放引擎（宿主无关）。
//!
//! 边界（ADR 0012 D1）：
//! - **不依赖 tauri / bevy**：只做解码、重采样、输出、状态；
//! - 宿主（Tauri / Bevy）只负责「调命令 + 画状态」；
//! - 时间/位置由引擎自己维护，不再依赖 WebView 的 `<audio>`。
//!
//! 现在的能力：打开本地文件 → 播放 / 暂停 / seek / 位置 / 时长 / 播完标记。
//! 还没做：队列、无缝衔接、音量、设备切换、插件远程流（都由宿主喂 URL 后接入）。

pub mod converter;
pub mod decoder;
pub mod engine;

pub use converter::{ChannelMap, LinearResampler, StreamConverter};
pub use decoder::AudioDecoder;
pub use engine::{Engine, EngineError, PlaybackState};
