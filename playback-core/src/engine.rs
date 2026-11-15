//! 播放引擎：解码线程 + cpal 输出 + 共享状态。
//!
//! 线程分工：
//! - **解码线程**：symphonia 读包 → 重采样/声道适配 → 塞进有界队列（约 1 秒缓冲）；
//! - **音频回调**：从队列取样本写进设备缓冲；队列空就补静音，播完置 finished。
//!
//! 位置由「已呈现帧数 / 设备采样率」算，不依赖任何 UI 的计时器。

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use crate::converter::StreamConverter;
use crate::decoder::AudioDecoder;

/// 队列容量（帧）：够扛一次回调抖动，又不至于让 seek 之后听见旧声音。
const BUFFER_FRAMES: usize = 48_000;

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("没有可用的音频输出设备：{0}")]
    NoDevice(String),
    #[error("不支持的设备格式：{0}")]
    Unsupported(String),
    #[error("解码失败：{0}")]
    Decode(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlaybackState {
    Paused,
    Playing,
    Finished,
}

struct Shared {
    queue: Mutex<VecDeque<f32>>,
    playing: AtomicBool,
    finished: AtomicBool,
    eof: AtomicBool,
    stop: AtomicBool,
    presented: AtomicU64,
    seek: Mutex<Option<f64>>,
    /// 音量（0..1 的 f32 位模式；音频回调里直接读，避免每帧加锁）
    volume: std::sync::atomic::AtomicU32,
    out_rate: u32,
    out_channels: usize,
}

impl Shared {
    fn new(out_rate: u32, out_channels: usize) -> Self {
        Self {
            queue: Mutex::new(VecDeque::with_capacity(BUFFER_FRAMES * out_channels)),
            playing: AtomicBool::new(false),
            finished: AtomicBool::new(false),
            eof: AtomicBool::new(false),
            stop: AtomicBool::new(false),
            presented: AtomicU64::new(0),
            seek: Mutex::new(None),
            volume: std::sync::atomic::AtomicU32::new(1.0_f32.to_bits()),
            out_rate,
            out_channels,
        }
    }

    fn queued_frames(&self) -> usize {
        self.queue
            .lock()
            .map(|queue| queue.len() / self.out_channels.max(1))
            .unwrap_or(0)
    }

    fn push(&self, samples: &[f32]) {
        if let Ok(mut queue) = self.queue.lock() {
            queue.extend(samples.iter().copied());
        }
    }

    fn take_seek(&self) -> Option<f64> {
        self.seek
            .lock()
            .ok()
            .and_then(|mut pending| pending.take())
    }

    /// 音频回调：把队列里的样本写进设备缓冲。
    fn fill(&self, data: &mut [f32]) {
        if !self.playing.load(Ordering::Acquire) {
            data.fill(0.0);
            return;
        }
        let channels = self.out_channels.max(1);
        let mut queue = match self.queue.lock() {
            Ok(queue) => queue,
            Err(_) => {
                data.fill(0.0);
                return;
            }
        };

        let take = data.len().min(queue.len());
        let gain = f32::from_bits(self.volume.load(Ordering::Relaxed));
        for slot in data.iter_mut().take(take) {
            *slot = queue.pop_front().unwrap_or(0.0) * gain;
        }
        for slot in data.iter_mut().skip(take) {
            *slot = 0.0;
        }
        let underrun = take < data.len();
        drop(queue);

        self.presented
            .fetch_add((take / channels) as u64, Ordering::Relaxed);
        if underrun && self.eof.load(Ordering::Acquire) {
            self.finished.store(true, Ordering::Release);
        }
    }
}

/// 播放引擎句柄。`Drop` 会停掉解码线程与音频流。
pub struct Engine {
    shared: Arc<Shared>,
    stream: cpal::Stream,
    thread: Option<JoinHandle<()>>,
    duration: Option<f64>,
    path: PathBuf,
}

impl Engine {
    /// 打开本地文件并启动输出。设备不可用时报错（宿主据此降级）。
    pub fn open(path: impl AsRef<Path>) -> Result<Self, EngineError> {
        let path = path.as_ref().to_path_buf();
        let decoder = AudioDecoder::open(&path).map_err(EngineError::Decode)?;
        let duration = decoder.duration_secs();

        let host = cpal::default_host();
        let device = host
            .default_output_device()
            .ok_or_else(|| EngineError::NoDevice("default_output_device 返回空".into()))?;
        let supported = device
            .default_output_config()
            .map_err(|err| EngineError::NoDevice(err.to_string()))?;
        let sample_format = supported.sample_format();
        let config: cpal::StreamConfig = supported.into();

        let shared = Arc::new(Shared::new(config.sample_rate.0, usize::from(config.channels)));

        let stream = match sample_format {
            cpal::SampleFormat::F32 => {
                let state = Arc::clone(&shared);
                device
                    .build_output_stream(
                        &config,
                        move |data: &mut [f32], _: &cpal::OutputCallbackInfo| state.fill(data),
                        |err| eprintln!("[playback] 输出流错误：{err}"),
                        None,
                    )
                    .map_err(|err| EngineError::NoDevice(err.to_string()))?
            }
            cpal::SampleFormat::I16 => {
                let state = Arc::clone(&shared);
                device
                    .build_output_stream(
                        &config,
                        move |data: &mut [i16], _: &cpal::OutputCallbackInfo| {
                            let mut scratch = vec![0.0_f32; data.len()];
                            state.fill(&mut scratch);
                            for (slot, sample) in data.iter_mut().zip(scratch) {
                                *slot = (sample.clamp(-1.0, 1.0) * f32::from(i16::MAX)) as i16;
                            }
                        },
                        |err| eprintln!("[playback] 输出流错误：{err}"),
                        None,
                    )
                    .map_err(|err| EngineError::NoDevice(err.to_string()))?
            }
            other => {
                return Err(EngineError::Unsupported(format!(
                    "设备默认采样格式 {other:?}（当前只支持 f32/i16）"
                )));
            }
        };

        stream
            .play()
            .map_err(|err| EngineError::NoDevice(err.to_string()))?;

        let pump_state = Arc::clone(&shared);
        let thread = std::thread::Builder::new()
            .name("gently-playback".into())
            .spawn(move || pump(decoder, pump_state))
            .map_err(|err| EngineError::Decode(format!("解码线程起不来：{err}")))?;

        Ok(Self {
            shared,
            stream,
            thread: Some(thread),
            duration,
            path,
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn duration(&self) -> Option<f64> {
        self.duration
    }

    pub fn position(&self) -> f64 {
        let frames = self.shared.presented.load(Ordering::Relaxed);
        frames as f64 / f64::from(self.shared.out_rate.max(1))
    }

    pub fn is_playing(&self) -> bool {
        self.shared.playing.load(Ordering::Acquire)
    }

    pub fn is_finished(&self) -> bool {
        self.shared.finished.load(Ordering::Acquire)
    }

    pub fn state(&self) -> PlaybackState {
        if self.is_finished() {
            PlaybackState::Finished
        } else if self.is_playing() {
            PlaybackState::Playing
        } else {
            PlaybackState::Paused
        }
    }

    pub fn play(&self) {
        self.shared.finished.store(false, Ordering::Release);
        self.shared.playing.store(true, Ordering::Release);
        /* `Stream::play` 已在 open 时调用；这里只控制「消费队列」 */
        let _ = self.stream.play();
    }

    pub fn pause(&self) {
        self.shared.playing.store(false, Ordering::Release);
    }

    pub fn toggle(&self) {
        if self.is_playing() {
            self.pause();
        } else {
            self.play();
        }
    }

    /// 跳转（秒）。位置立即更新；解码线程会在下一次循环里 seek 并清队列。
    pub fn seek(&self, seconds: f64) {
        let target = seconds.max(0.0);
        if let Ok(mut pending) = self.shared.seek.lock() {
            *pending = Some(target);
        }
        self.shared.presented.store(
            (target * f64::from(self.shared.out_rate)) as u64,
            Ordering::Release,
        );
        self.shared.finished.store(false, Ordering::Release);
    }

    /// 音量 0..1（在音频回调里做增益，不改解码数据）。
    pub fn set_volume(&self, volume: f32) {
        let clamped = volume.clamp(0.0, 1.0);
        self.shared
            .volume
            .store(clamped.to_bits(), Ordering::Relaxed);
    }

    pub fn volume(&self) -> f32 {
        f32::from_bits(self.shared.volume.load(Ordering::Relaxed))
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.shared.stop.store(true, Ordering::Release);
        self.shared.playing.store(false, Ordering::Release);
        if let Some(handle) = self.thread.take() {
            let _ = handle.join();
        }
    }
}

fn pump(mut decoder: AudioDecoder, shared: Arc<Shared>) {
    let mut converter = StreamConverter::new(
        decoder.sample_rate(),
        shared.out_rate,
        decoder.channels(),
        shared.out_channels,
    );
    let mut packet = Vec::new();
    let mut converted = Vec::new();

    while !shared.stop.load(Ordering::Acquire) {
        if let Some(seconds) = shared.take_seek() {
            if let Err(err) = decoder.seek(seconds) {
                eprintln!("[playback] seek 失败：{err}");
            }
            if let Ok(mut queue) = shared.queue.lock() {
                queue.clear();
            }
            shared.eof.store(false, Ordering::Release);
        }

        if shared.queued_frames() > BUFFER_FRAMES {
            std::thread::sleep(Duration::from_millis(8));
            continue;
        }

        packet.clear();
        match decoder.read_into(&mut packet) {
            Ok(true) => {
                converted.clear();
                converter.convert(&packet, &mut converted);
                shared.push(&converted);
            }
            Ok(false) => {
                shared.eof.store(true, Ordering::Release);
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(err) => {
                eprintln!("[playback] 解码错误：{err}");
                shared.eof.store(true, Ordering::Release);
                std::thread::sleep(Duration::from_millis(200));
            }
        }
    }
}
