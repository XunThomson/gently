//! 播放器桥：把 `playback-core` 的引擎放到独立线程，界面只读原子状态。
//!
//! 为什么不把 `Engine` 直接做成 Bevy 资源：引擎里持有 `cpal::Stream`，
//! 而 Bevy 资源要求 `Send + Sync`。放到线程里 + 原子快照是最稳的形态，
//! 也避免设备打开（几十毫秒）卡住渲染帧。

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bevy::prelude::*;
use playback_core::Engine;

pub enum Command {
    Play(PathBuf),
    Toggle,
    Pause,
    Seek(f64),
}

/// 界面读的状态快照（全部原子；音频线程不碰 UI）。
#[derive(Default)]
pub struct Shared {
    position_ms: AtomicU64,
    duration_ms: AtomicU64,
    playing: AtomicBool,
    finished: AtomicBool,
    has_track: AtomicBool,
}

#[derive(Resource)]
pub struct Player {
    tx: Mutex<Sender<Command>>,
    shared: Arc<Shared>,
    title: Mutex<String>,
    artist: Mutex<String>,
}

impl Player {
    pub fn play(&self, path: PathBuf, title: String, artist: String) {
        if let Ok(mut slot) = self.title.lock() {
            *slot = title;
        }
        if let Ok(mut slot) = self.artist.lock() {
            *slot = artist;
        }
        self.shared.has_track.store(true, Ordering::Release);
        self.shared.finished.store(false, Ordering::Release);
        self.send(Command::Play(path));
    }

    pub fn toggle(&self) {
        self.send(Command::Toggle);
    }

    pub fn pause(&self) {
        self.send(Command::Pause);
    }

    pub fn seek(&self, seconds: f64) {
        self.send(Command::Seek(seconds));
    }

    pub fn has_track(&self) -> bool {
        self.shared.has_track.load(Ordering::Acquire)
    }

    pub fn playing(&self) -> bool {
        self.shared.playing.load(Ordering::Acquire)
    }

    pub fn finished(&self) -> bool {
        self.shared.finished.load(Ordering::Acquire)
    }

    /// `(位置秒, 时长秒)`
    pub fn progress(&self) -> (f64, f64) {
        let position = self.shared.position_ms.load(Ordering::Relaxed) as f64 / 1000.0;
        let duration = self.shared.duration_ms.load(Ordering::Relaxed) as f64 / 1000.0;
        (position, duration)
    }

    pub fn title(&self) -> String {
        self.title
            .lock()
            .map(|slot| slot.clone())
            .unwrap_or_default()
    }

    pub fn artist(&self) -> String {
        self.artist
            .lock()
            .map(|slot| slot.clone())
            .unwrap_or_default()
    }

    fn send(&self, command: Command) {
        if let Ok(tx) = self.tx.lock() {
            let _ = tx.send(command);
        }
    }
}

pub fn spawn_player() -> Player {
    let (tx, rx) = mpsc::channel::<Command>();
    let shared = Arc::new(Shared::default());
    let thread_shared = Arc::clone(&shared);

    std::thread::Builder::new()
        .name("gently-player".into())
        .spawn(move || run(rx, thread_shared))
        .expect("无法启动播放线程");

    Player {
        tx: Mutex::new(tx),
        shared,
        title: Mutex::new(String::new()),
        artist: Mutex::new(String::new()),
    }
}

fn run(rx: Receiver<Command>, shared: Arc<Shared>) {
    let mut engine: Option<Engine> = None;

    loop {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(Command::Play(path)) => {
                /* 先放掉旧引擎：它会停掉输出流与解码线程 */
                engine = None;
                match Engine::open(&path) {
                    Ok(new_engine) => {
                        let duration = new_engine.duration().unwrap_or(0.0);
                        shared
                            .duration_ms
                            .store((duration * 1000.0) as u64, Ordering::Release);
                        shared.position_ms.store(0, Ordering::Release);
                        shared.playing.store(true, Ordering::Release);
                        shared.finished.store(false, Ordering::Release);
                        new_engine.play();
                        engine = Some(new_engine);
                    }
                    Err(err) => {
                        eprintln!("[player] 打不开「{}」：{err}", path.display());
                        shared.playing.store(false, Ordering::Release);
                        shared.duration_ms.store(0, Ordering::Release);
                    }
                }
            }
            Ok(Command::Toggle) => {
                if let Some(engine) = &engine {
                    if engine.is_finished() {
                        engine.seek(0.0);
                        engine.play();
                    } else {
                        engine.toggle();
                    }
                }
            }
            Ok(Command::Pause) => {
                if let Some(engine) = &engine {
                    engine.pause();
                }
            }
            Ok(Command::Seek(seconds)) => {
                if let Some(engine) = &engine {
                    engine.seek(seconds);
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }

        if let Some(engine) = &engine {
            shared
                .position_ms
                .store((engine.position() * 1000.0) as u64, Ordering::Release);
            shared.playing.store(engine.is_playing(), Ordering::Release);
            shared.finished.store(engine.is_finished(), Ordering::Release);
        }
    }
}
