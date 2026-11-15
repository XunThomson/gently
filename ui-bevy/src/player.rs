//! 播放器桥：把 `playback-core` 的引擎放到独立线程，界面只读原子状态。
//!
//! 为什么要有队列：播放条的「上一首/下一首」与「播完自动续播」都绕不开它；
//! 队列只存**能直接打开的来源**（本地路径），插件曲目要先走 `playback.resolve`，留给后续。
//!
//! 线程模型：
//! - 播放线程持有 `Engine` 与队列，50ms 轮询一次引擎状态写进原子快照；
//! - 界面线程只发命令、只读快照（`cpal::Stream` 因此不需要 `Send + Sync`）。

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use bevy::prelude::*;
use playback_core::Engine;

/// 队列里的一项：能直接交给引擎的本地文件。
#[derive(Clone, Debug)]
pub struct QueueItem {
    pub path: PathBuf,
    pub title: String,
    pub artist: String,
}

pub enum Command {
    PlayQueue(Vec<QueueItem>, usize),
    Toggle,
    Pause,
    Next,
    Prev,
    Seek(f64),
    SetMode(PlayMode),
    SetVolume(f32),
}

/// 播放顺序：顺序 / 列表循环 / 单曲循环 / 随机（单按钮循环切换）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlayMode {
    Sequential,
    RepeatAll,
    RepeatOne,
    Shuffle,
}

impl PlayMode {
    pub fn cycled(self) -> Self {
        match self {
            PlayMode::Sequential => PlayMode::RepeatAll,
            PlayMode::RepeatAll => PlayMode::RepeatOne,
            PlayMode::RepeatOne => PlayMode::Shuffle,
            PlayMode::Shuffle => PlayMode::Sequential,
        }
    }

    pub fn to_u8(self) -> u8 {
        match self {
            PlayMode::Sequential => 0,
            PlayMode::RepeatAll => 1,
            PlayMode::RepeatOne => 2,
            PlayMode::Shuffle => 3,
        }
    }

    pub fn from_u8(value: u8) -> Self {
        match value {
            1 => PlayMode::RepeatAll,
            2 => PlayMode::RepeatOne,
            3 => PlayMode::Shuffle,
            _ => PlayMode::Sequential,
        }
    }
}

/// 界面读的状态快照（全部原子/短锁；音频线程不碰 UI）。
#[derive(Default)]
pub struct Shared {
    position_ms: AtomicU64,
    duration_ms: AtomicU64,
    playing: AtomicBool,
    finished: AtomicBool,
    has_track: AtomicBool,
    queue_index: AtomicUsize,
    queue_len: AtomicUsize,
    mode: AtomicU8,
    volume: AtomicU32,
    title: Mutex<String>,
    artist: Mutex<String>,
}

#[derive(Resource)]
pub struct Player {
    tx: Mutex<Sender<Command>>,
    shared: Arc<Shared>,
}

impl Player {
    /// 用整张列表当队列，从 `start` 开始播。
    pub fn play_queue(&self, items: Vec<QueueItem>, start: usize) {
        if items.is_empty() {
            return;
        }
        self.shared.has_track.store(true, Ordering::Release);
        self.shared.finished.store(false, Ordering::Release);
        self.send(Command::PlayQueue(items, start));
    }

    pub fn toggle(&self) {
        self.send(Command::Toggle);
    }

    pub fn pause(&self) {
        self.send(Command::Pause);
    }

    pub fn next(&self) {
        self.send(Command::Next);
    }

    pub fn prev(&self) {
        self.send(Command::Prev);
    }

    pub fn seek(&self, seconds: f64) {
        self.send(Command::Seek(seconds));
    }

    pub fn mode(&self) -> PlayMode {
        PlayMode::from_u8(self.shared.mode.load(Ordering::Relaxed))
    }

    pub fn cycle_mode(&self) {
        let next = self.mode().cycled();
        self.shared.mode.store(next.to_u8(), Ordering::Release);
        self.send(Command::SetMode(next));
    }

    pub fn volume(&self) -> f32 {
        f32::from_bits(self.shared.volume.load(Ordering::Relaxed))
    }

    pub fn set_volume(&self, volume: f32) {
        let clamped = volume.clamp(0.0, 1.0);
        self.shared
            .volume
            .store(clamped.to_bits(), Ordering::Release);
        self.send(Command::SetVolume(clamped));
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

    /// `(当前第几首(从 1 起), 队列长度)`
    pub fn queue_position(&self) -> (usize, usize) {
        let index = self.shared.queue_index.load(Ordering::Relaxed);
        let len = self.shared.queue_len.load(Ordering::Relaxed);
        (index + 1, len)
    }

    pub fn title(&self) -> String {
        self.shared
            .title
            .lock()
            .map(|slot| slot.clone())
            .unwrap_or_default()
    }

    pub fn artist(&self) -> String {
        self.shared
            .artist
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
    shared.volume.store(1.0_f32.to_bits(), Ordering::Relaxed);
    let thread_shared = Arc::clone(&shared);

    std::thread::Builder::new()
        .name("gently-player".into())
        .spawn(move || run(rx, thread_shared))
        .expect("无法启动播放线程");

    Player {
        tx: Mutex::new(tx),
        shared,
    }
}

fn run(rx: Receiver<Command>, shared: Arc<Shared>) {
    let mut engine: Option<Engine> = None;
    let mut queue: Vec<QueueItem> = Vec::new();
    let mut current: Option<usize> = None;
    /* 随机模式用一个小 PRNG：不引 rand，种子取当前时间 */
    let mut rng: u64 = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos() as u64)
        .unwrap_or(0x9E37_79B9_7F4A_7C15)
        | 1;

    loop {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(Command::PlayQueue(items, start)) => {
                queue = items;
                if queue.is_empty() {
                    current = None;
                    engine = None;
                    shared.has_track.store(false, Ordering::Release);
                } else {
                    let index = start.min(queue.len() - 1);
                    current = Some(index);
                    start_item(&mut engine, &shared, &queue, index);
                }
            }
            Ok(Command::Toggle) => {
                if let Some(active) = &engine {
                    if active.is_finished() {
                        active.seek(0.0);
                        active.play();
                    } else {
                        active.toggle();
                    }
                } else if let Some(index) = current {
                    start_item(&mut engine, &shared, &queue, index);
                }
            }
            Ok(Command::Pause) => {
                if let Some(active) = &engine {
                    active.pause();
                }
            }
            Ok(Command::Next) => {
                if !queue.is_empty() {
                    let shuffle = PlayMode::from_u8(shared.mode.load(Ordering::Acquire))
                        == PlayMode::Shuffle;
                    let index = if shuffle {
                        random_index(&mut rng, queue.len(), current)
                    } else {
                        current.map_or(0, |value| (value + 1) % queue.len())
                    };
                    current = Some(index);
                    start_item(&mut engine, &shared, &queue, index);
                }
            }
            Ok(Command::Prev) => {
                if !queue.is_empty() {
                    let index = match current {
                        Some(value) if value > 0 => value - 1,
                        Some(_) => queue.len() - 1,
                        None => 0,
                    };
                    current = Some(index);
                    start_item(&mut engine, &shared, &queue, index);
                }
            }
            Ok(Command::Seek(seconds)) => {
                if let Some(active) = &engine {
                    active.seek(seconds);
                }
            }
            Ok(Command::SetMode(mode)) => {
                shared.mode.store(mode.to_u8(), Ordering::Release);
            }
            Ok(Command::SetVolume(volume)) => {
                shared
                    .volume
                    .store(volume.clamp(0.0, 1.0).to_bits(), Ordering::Release);
                if let Some(active) = &engine {
                    active.set_volume(volume);
                }
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }

        /* 自然播完 → 按当前模式决定：单曲重播 / 随机 / 列表循环 / 顺序停
           到队尾就停在 Finished（顺序模式） */
        if let Some(active) = &engine {
            if active.is_finished() && !queue.is_empty() {
                let mode = PlayMode::from_u8(shared.mode.load(Ordering::Acquire));
                match mode {
                    PlayMode::RepeatOne => {
                        if let Some(index) = current {
                            start_item(&mut engine, &shared, &queue, index);
                        }
                    }
                    PlayMode::Shuffle => {
                        let index = random_index(&mut rng, queue.len(), current);
                        current = Some(index);
                        start_item(&mut engine, &shared, &queue, index);
                    }
                    PlayMode::RepeatAll => {
                        let index = current.map_or(0, |value| (value + 1) % queue.len());
                        current = Some(index);
                        start_item(&mut engine, &shared, &queue, index);
                    }
                    PlayMode::Sequential => {
                        let next_index = current.map_or(0, |value| value + 1);
                        if next_index < queue.len() {
                            current = Some(next_index);
                            start_item(&mut engine, &shared, &queue, next_index);
                        }
                    }
                }
            }
        }

        if let Some(active) = &engine {
            shared
                .position_ms
                .store((active.position() * 1000.0) as u64, Ordering::Release);
            let playing = active.is_playing() && !active.is_finished();
            shared.playing.store(playing, Ordering::Release);
            shared.finished.store(active.is_finished(), Ordering::Release);
        }
    }
}

/// 随机挑下一个（尽量避免重复当前这首）。
fn random_index(state: &mut u64, len: usize, current: Option<usize>) -> usize {
    if len <= 1 {
        return 0;
    }
    let mut index = *state as usize % len;
    for _ in 0..4 {
        *state ^= *state << 13;
        *state ^= *state >> 7;
        *state ^= *state << 17;
        index = *state as usize % len;
        if Some(index) != current {
            break;
        }
    }
    index
}

fn start_item(engine: &mut Option<Engine>, shared: &Shared, queue: &[QueueItem], index: usize) {
    let Some(item) = queue.get(index) else {
        return;
    };

    /* 先放掉旧引擎：它会停掉输出流与解码线程 */
    *engine = None;

    match Engine::open(&item.path) {
        Ok(next) => {
            let duration = next.duration().unwrap_or(0.0);
            shared
                .duration_ms
                .store((duration * 1000.0) as u64, Ordering::Release);
            shared.position_ms.store(0, Ordering::Release);
            shared.finished.store(false, Ordering::Release);
            shared.playing.store(true, Ordering::Release);
            shared.has_track.store(true, Ordering::Release);
            shared.queue_index.store(index, Ordering::Release);
            shared.queue_len.store(queue.len(), Ordering::Release);
            if let Ok(mut slot) = shared.title.lock() {
                *slot = item.title.clone();
            }
            if let Ok(mut slot) = shared.artist.lock() {
                *slot = item.artist.clone();
            }
            next.set_volume(f32::from_bits(shared.volume.load(Ordering::Relaxed)));
            next.play();
            *engine = Some(next);
        }
        Err(err) => {
            eprintln!("[player] 打不开「{}」：{err}", item.path.display());
            shared.playing.store(false, Ordering::Release);
            shared.finished.store(true, Ordering::Release);
        }
    }
}



