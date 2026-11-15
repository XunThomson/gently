//! 解码：symphonia → 交错 f32（保持源采样率与源声道数）。

use std::fs::File;
use std::path::Path;

use symphonia::core::audio::{AudioBuffer, AudioBufferRef, Signal};
use symphonia::core::codecs::{Decoder, DecoderOptions};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;
use symphonia::core::units::{Duration, Time};

/// 一个可随机 seek 的音轨解码器。
pub struct AudioDecoder {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn Decoder>,
    track_id: u32,
    sample_rate: u32,
    channels: usize,
    total_frames: Option<u64>,
}

impl AudioDecoder {
    pub fn open(path: &Path) -> Result<Self, String> {
        let file = File::open(path).map_err(|err| format!("打开失败：{err}"))?;
        let stream = MediaSourceStream::new(Box::new(file), Default::default());

        let mut hint = Hint::new();
        if let Some(extension) = path.extension().and_then(|value| value.to_str()) {
            hint.with_extension(extension);
        }

        let probed = symphonia::default::get_probe()
            .format(
                &hint,
                stream,
                &FormatOptions::default(),
                &MetadataOptions::default(),
            )
            .map_err(|err| format!("无法识别音频格式：{err}"))?;
        let format = probed.format;

        let track = format
            .tracks()
            .iter()
            .find(|track| track.codec_params.codec != symphonia::core::codecs::CODEC_TYPE_NULL)
            .ok_or_else(|| "文件里没有可解码的音轨".to_string())?;

        let track_id = track.id;
        let params = &track.codec_params;
        let sample_rate = params.sample_rate.unwrap_or(44_100);
        let channels = params.channels.map(|layout| layout.count()).unwrap_or(2);
        let total_frames = params.n_frames;

        let decoder = symphonia::default::get_codecs()
            .make(params, &DecoderOptions::default())
            .map_err(|err| format!("解不了这个编码：{err}"))?;

        Ok(Self {
            format,
            decoder,
            track_id,
            sample_rate,
            channels,
            total_frames,
        })
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn channels(&self) -> usize {
        self.channels
    }

    pub fn duration_secs(&self) -> Option<f64> {
        self.total_frames
            .map(|frames| frames as f64 / f64::from(self.sample_rate))
    }

    /// 读一段，追加到 `out`（交错 f32，源声道）。返回 `false` 表示文件结束。
    pub fn read_into(&mut self, out: &mut Vec<f32>) -> Result<bool, String> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(packet) => packet,
                Err(SymphoniaError::IoError(err))
                    if err.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(false);
                }
                Err(err) => return Err(format!("读包失败：{err}")),
            };

            if packet.track_id() != self.track_id {
                continue;
            }

            let buffer: AudioBufferRef<'_> = match self.decoder.decode(&packet) {
                Ok(buffer) => buffer,
                // 单个坏包不该终止整首歌：跳过，继续下一个
                Err(SymphoniaError::DecodeError(_)) => continue,
                Err(err) => return Err(format!("解码失败：{err}")),
            };

            let converted_spec = *buffer.spec();
            /* `make_equivalent` 只给容量、不拷样本（symphonia 0.5 的语义），必须用 convert */
            let mut converted =
                AudioBuffer::<f32>::new(buffer.capacity() as Duration, converted_spec);
            buffer.convert(&mut converted);

            let frames = converted.frames();
            let channels = converted.spec().channels.count();
            out.reserve(frames * channels);
            for frame in 0..frames {
                for channel in 0..channels {
                    out.push(converted.chan(channel)[frame]);
                }
            }
            return Ok(true);
        }
    }

    /// 跳到指定秒数（Accurate 模式：会回到最近关键帧再解到目标位置）。
    pub fn seek(&mut self, seconds: f64) -> Result<(), String> {
        let time = Time::from(seconds.max(0.0));
        self.format
            .seek(
                SeekMode::Accurate,
                SeekTo::Time {
                    time,
                    track_id: Some(self.track_id),
                },
            )
            .map_err(|err| format!("seek 失败：{err}"))?;
        self.decoder.reset();
        Ok(())
    }
}
