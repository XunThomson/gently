//! 视频背景：mp4 解复用 → openh264 解码 → RGBA（缩放）→ Bevy 纹理。
//!
//! 这是 ADR 0012 D2 的落地：默认后端 openh264（只解 H.264），失败时**不弹错**，
//! 背景退回纯色（调用方不注册纹理即可）。
//!
//! 为什么不用 `<video>`：Bevy 宿主没有浏览器；为什么不用 ffmpeg：许可与体积不适合默认分发。
//! 这里只做「能解、能出帧、能上屏」的最小闭环；播放控制（暂停/循环/多文件）留给后续。

use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, TryRecvError};
use std::sync::Mutex;
use std::time::Duration;

use bevy::asset::RenderAssetUsages;
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
use mp4::{MediaType, Mp4Reader};
use openh264::formats::YUVSource;

/// 一帧 RGBA（已缩放到目标尺寸，行优先，可直接上传为纹理）。
pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// 背景视频的来源：纹理句柄 + 解码线程的最新帧通道。
#[derive(Resource)]
pub struct VideoSource {
    pub image: Handle<Image>,
    rx: Mutex<Receiver<Frame>>,
}

impl VideoSource {
    pub fn new(image: Handle<Image>, rx: Receiver<Frame>) -> Self {
        Self {
            image,
            rx: Mutex::new(rx),
        }
    }

    /// 取最新一帧（丢弃积压的旧帧：背景只关心「现在」）。
    fn latest(&self) -> Option<Frame> {
        let Ok(rx) = self.rx.lock() else {
            return None;
        };
        let mut latest = None;
        loop {
            match rx.try_recv() {
                Ok(frame) => latest = Some(frame),
                Err(TryRecvError::Empty) | Err(TryRecvError::Disconnected) => break,
            }
        }
        latest
    }
}

/// 读 mp4 头拿视频尺寸（不解码，只解析 moov）。
pub fn probe_dimensions(path: &Path) -> Option<(u32, u32)> {
    let file = File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    let reader = Mp4Reader::read_header(BufReader::new(file), size).ok()?;
    let track = reader
        .tracks()
        .values()
        .find(|track| matches!(track.media_type(), Ok(MediaType::H264)))?;
    Some((u32::from(track.width()), u32::from(track.height())))
}

/// 解码线程：循环播放，把最新一帧塞进通道（容量 1，慢了就丢）。
pub fn spawn_decoder(path: PathBuf, target_width: u32, target_height: u32) -> Receiver<Frame> {
    let (tx, rx) = mpsc::sync_channel::<Frame>(1);

    std::thread::Builder::new()
        .name("gently-video".into())
        .spawn(move || {
            let file = match File::open(&path) {
                Ok(file) => file,
                Err(err) => {
                    warn!(path = %path.display(), %err, "背景视频打不开");
                    return;
                }
            };
            let size = file.metadata().map(|meta| meta.len()).unwrap_or(0);
            let mut reader = match Mp4Reader::read_header(BufReader::new(file), size) {
                Ok(reader) => reader,
                Err(err) => {
                    warn!(%err, "背景视频不是合法 mp4");
                    return;
                }
            };

            let Some(track_id) = reader
                .tracks()
                .iter()
                .find(|(_, track)| matches!(track.media_type(), Ok(MediaType::H264)))
                .map(|(id, _)| *id)
            else {
                warn!("背景视频没有 H.264 轨（ADR 0012：其它编码暂不支持）");
                return;
            };

            let (sps, pps, count) = {
                let track = reader.tracks().get(&track_id).expect("轨道刚刚还在");
                (
                    track.sequence_parameter_set().map(<[u8]>::to_vec).unwrap_or_default(),
                    track.picture_parameter_set().map(<[u8]>::to_vec).unwrap_or_default(),
                    track.sample_count(),
                )
            };
            if count == 0 {
                return;
            }

            let mut decoder = match openh264::decoder::Decoder::new() {
                Ok(decoder) => decoder,
                Err(err) => {
                    warn!(%err, "openh264 解码器创建失败");
                    return;
                }
            };

            loop {
                for sample_id in 1..=count {
                    let Ok(Some(sample)) = reader.read_sample(track_id, sample_id) else {
                        continue;
                    };
                    let mut packet = Vec::with_capacity(sample.bytes.len() + 64);
                    if sample.is_sync {
                        packet.extend_from_slice(&[0, 0, 0, 1]);
                        packet.extend_from_slice(&sps);
                        packet.extend_from_slice(&[0, 0, 0, 1]);
                        packet.extend_from_slice(&pps);
                    }
                    annex_b(&sample.bytes, &mut packet);

                    match decoder.decode(&packet) {
                        Ok(Some(yuv)) => {
                            let rgba = to_rgba(&yuv, target_width, target_height);
                            let frame = Frame {
                                width: target_width,
                                height: target_height,
                                rgba,
                            };
                            let _ = tx.try_send(frame);
                        }
                        Ok(None) => {}
                        Err(err) => {
                            warn!(%err, sample_id, "背景视频解码失败，停止背景");
                            return;
                        }
                    }
                    std::thread::sleep(Duration::from_millis(40));
                }
            }
        })
        .ok();

    rx
}

/// 把最新一帧写进纹理。
pub fn pump_video(source: Res<VideoSource>, mut images: ResMut<Assets<Image>>) {
    let Some(frame) = source.latest() else {
        return;
    };
    let Some(mut image) = images.get_mut(&source.image) else {
        return;
    };
    if image.width() != frame.width || image.height() != frame.height {
        return;
    }
    image.data = Some(frame.rgba);
}

/// AVCC（4 字节大端长度前缀）→ Annex B。
fn annex_b(packet: &[u8], out: &mut Vec<u8>) {
    let mut offset = 0;
    while offset + 4 <= packet.len() {
        let len = u32::from_be_bytes([
            packet[offset],
            packet[offset + 1],
            packet[offset + 2],
            packet[offset + 3],
        ]) as usize;
        offset += 4;
        if len == 0 || offset + len > packet.len() {
            break;
        }
        out.extend_from_slice(&[0, 0, 0, 1]);
        out.extend_from_slice(&packet[offset..offset + len]);
        offset += len;
    }
}

/// YUV（BT.601 limited range）→ RGBA，同时用最近邻缩放。
fn to_rgba(yuv: &impl YUVSource, width: u32, height: u32) -> Vec<u8> {
    let (src_w, src_h) = yuv.dimensions();
    let (y_stride, uv_stride, _) = yuv.strides();
    let (yp, up, vp) = (yuv.y(), yuv.u(), yuv.v());

    let mut out = vec![0_u8; (width as usize) * (height as usize) * 4];
    for ty in 0..height as usize {
        let sy = (ty * src_h / height as usize).min(src_h.saturating_sub(1));
        for tx in 0..width as usize {
            let sx = (tx * src_w / width as usize).min(src_w.saturating_sub(1));
            let y = f32::from(yp[sy * y_stride + sx]);
            let u = f32::from(up[(sy / 2) * uv_stride + (sx / 2)]) - 128.0;
            let v = f32::from(vp[(sy / 2) * uv_stride + (sx / 2)]) - 128.0;

            let r = y + 1.402 * v;
            let g = y - 0.344 * u - 0.714 * v;
            let b = y + 1.772 * u;

            let index = (ty * width as usize + tx) * 4;
            out[index] = r.clamp(0.0, 255.0) as u8;
            out[index + 1] = g.clamp(0.0, 255.0) as u8;
            out[index + 2] = b.clamp(0.0, 255.0) as u8;
            out[index + 3] = 255;
        }
    }
    out
}

/// 建背景用纹理（先填黑，解码线程很快就会覆盖第一帧）。
pub fn create_image(images: &mut Assets<Image>, width: u32, height: u32) -> Handle<Image> {
    images.add(Image::new_fill(
        Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        TextureDimension::D2,
        &[8, 8, 10, 255],
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::default(),
    ))
}

