//! 采样率与声道适配：把解码出来的「源格式」变成「设备格式」。
//!
//! 为什么自己写而不是引重采样库：这里只需要「播放位置正确、没有明显爆音」的线性插值；
//! 引入 rubato 这类多相重采样器会带来整套配置面（块长、延迟、质量档），对背景播放是过度设计。
//! 音质要求提高时替换本模块即可，引擎接口不变。

/// 线性插值重采样器（有状态：跨块连续，避免每块边界爆音）。
pub struct LinearResampler {
    step: f64,
    /// 相对 `tail` 的位置（0 = 上一块最后一帧）。
    position: f64,
    channels: usize,
    tail: Vec<f32>,
    primed: bool,
}

impl LinearResampler {
    pub fn new(in_rate: u32, out_rate: u32, channels: usize) -> Self {
        let step = if out_rate == 0 {
            1.0
        } else {
            f64::from(in_rate) / f64::from(out_rate)
        };
        Self {
            step: step.max(1e-9),
            position: 0.0,
            channels,
            tail: vec![0.0; channels],
            primed: false,
        }
    }

    pub fn step(&self) -> f64 {
        self.step
    }

    /// `input` 与 `out` 都是交错 f32（帧 × 声道）。
    pub fn process(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if input.is_empty() || self.channels == 0 {
            return;
        }
        let channels = self.channels;
        let frames = input.len() / channels;
        if frames == 0 {
            return;
        }

        /* 把上一块的尾帧「搬」出来用：闭包里同时借用 tail 与 input，不能同时可变借用 self */
        let mut tail = std::mem::take(&mut self.tail);
        if tail.len() != channels {
            tail = vec![0.0; channels];
        }

        if !self.primed {
            tail.copy_from_slice(&input[..channels]);
            self.position = 1.0;
            self.primed = true;
        }

        let total = frames + 1;
        let last_frame: Vec<f32>;
        {
            let frame_at = |index: usize| -> &[f32] {
                if index == 0 {
                    &tail
                } else {
                    let start = (index - 1) * channels;
                    &input[start..start + channels]
                }
            };

            while self.position + 1.0 < total as f64 {
                let index = self.position.floor() as usize;
                let fraction = (self.position - index as f64) as f32;

                let a = frame_at(index);
                let b = frame_at(index + 1);
                for channel in 0..channels {
                    let value = a[channel] + (b[channel] - a[channel]) * fraction;
                    out.push(value);
                }
                self.position += self.step;
            }

            last_frame = frame_at(total - 1).to_vec();
        }

        tail.copy_from_slice(&last_frame);
        self.tail = tail;
        self.position -= (total - 1) as f64;
        if self.position < 0.0 {
            self.position = 0.0;
        }
    }
}

/// 声道映射：单声道复制到双声道，多余声道取前两路（够用且不猜「环绕」语义）。
pub struct ChannelMap {
    input: usize,
    output: usize,
}

impl ChannelMap {
    pub fn new(input: usize, output: usize) -> Self {
        Self {
            input: input.max(1),
            output: output.max(1),
        }
    }

    pub fn write(&self, frame: &[f32], out: &mut Vec<f32>) {
        match (self.input, self.output) {
            (1, 2) => {
                out.push(frame[0]);
                out.push(frame[0]);
            }
            (i, o) if i == o => out.extend_from_slice(&frame[..o]),
            (i, o) => {
                for channel in 0..o {
                    out.push(frame[channel.min(i - 1)]);
                }
            }
        }
    }
}

/// 解码块 → 设备格式（重采样 + 声道映射）。
pub struct StreamConverter {
    resampler: LinearResampler,
    map: ChannelMap,
    in_channels: usize,
    scratch: Vec<f32>,
}

impl StreamConverter {
    pub fn new(in_rate: u32, out_rate: u32, in_channels: usize, out_channels: usize) -> Self {
        Self {
            resampler: LinearResampler::new(in_rate, out_rate, in_channels),
            map: ChannelMap::new(in_channels, out_channels),
            in_channels,
            scratch: Vec::new(),
        }
    }

    pub fn convert(&mut self, input: &[f32], out: &mut Vec<f32>) {
        self.scratch.clear();
        self.resampler.process(input, &mut self.scratch);
        let frames = self.scratch.len() / self.in_channels;
        for frame in 0..frames {
            let start = frame * self.in_channels;
            self.map
                .write(&self.scratch[start..start + self.in_channels], out);
        }
    }

    pub fn in_channels(&self) -> usize {
        self.in_channels
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passthrough_keeps_length_and_values() {
        let mut converter = StreamConverter::new(48_000, 48_000, 2, 2);
        let input: Vec<f32> = (0..64).map(|value| value as f32 / 64.0).collect();
        let mut out = Vec::new();
        converter.convert(&input, &mut out);
        /* 流式重采样会留最后一帧给下一块插值，单块输入因此少 1 帧（EOF 时丢 1 帧可接受） */
        assert!(
            (out.len() as i64 - input.len() as i64).abs() <= 2,
            "长度 {} vs {}",
            out.len(),
            input.len()
        );
        for (index, value) in out.iter().enumerate() {
            assert!((value - input[index]).abs() < 1e-3, "第 {index} 个样本漂移");
        }
    }

    #[test]
    fn down_and_up_sampling_keep_approximate_duration() {
        let input = vec![0.25_f32; 48_000 * 2];
        let mut down = StreamConverter::new(48_000, 24_000, 2, 2);
        let mut out = Vec::new();
        down.convert(&input, &mut out);
        let frames = out.len() / 2;
        assert!(
            (frames as i64 - 24_000).abs() < 64,
            "半采样率应得到约一半帧数，实际 {frames}"
        );

        let mut up = StreamConverter::new(24_000, 48_000, 2, 2);
        let mut out = Vec::new();
        up.convert(&input, &mut out);
        let frames = out.len() / 2;
        assert!(
            (frames as i64 - 96_000).abs() < 64,
            "倍采样率应得到约两倍帧数，实际 {frames}"
        );
    }

    #[test]
    fn mono_is_duplicated_to_both_channels() {
        let map = ChannelMap::new(1, 2);
        let mut out = Vec::new();
        map.write(&[0.5], &mut out);
        assert_eq!(out, vec![0.5, 0.5]);
    }

    #[test]
    fn resampler_is_continuous_across_chunks() {
        // 分段喂入一段正弦，输出长度应与一次性喂入一致（±1 帧）。
        let total: Vec<f32> = (0..4_800)
            .map(|index| ((index as f32) * 0.01).sin())
            .collect();

        let mut once = StreamConverter::new(48_000, 44_100, 1, 1);
        let mut once_out = Vec::new();
        once.convert(&total, &mut once_out);

        let mut chunked = StreamConverter::new(48_000, 44_100, 1, 1);
        let mut chunked_out = Vec::new();
        for chunk in total.chunks(477) {
            chunked.convert(chunk, &mut chunked_out);
        }

        assert!(
            (once_out.len() as i64 - chunked_out.len() as i64).abs() <= 2,
            "分块与整块输出长度不一致：{} vs {}",
            once_out.len(),
            chunked_out.len()
        );
    }
}

