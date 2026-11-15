//! 无设备也能跑的测试：解码、时长、seek。

use std::io::Write;
use std::path::Path;

use playback_core::AudioDecoder;

/// 写一个 16-bit PCM WAV（单声道/双声道），用来做解码输入。
fn write_wav(path: &Path, seconds: f64, rate: u32, channels: u16) {
    let frames = (seconds * f64::from(rate)) as u32;
    let data_len = frames * u32::from(channels) * 2;
    let mut file = std::fs::File::create(path).expect("建 WAV");

    file.write_all(b"RIFF").unwrap();
    file.write_all(&(36 + data_len).to_le_bytes()).unwrap();
    file.write_all(b"WAVE").unwrap();
    file.write_all(b"fmt ").unwrap();
    file.write_all(&16u32.to_le_bytes()).unwrap();
    file.write_all(&1u16.to_le_bytes()).unwrap();
    file.write_all(&channels.to_le_bytes()).unwrap();
    file.write_all(&rate.to_le_bytes()).unwrap();
    file.write_all(&(rate * u32::from(channels) * 2).to_le_bytes())
        .unwrap();
    file.write_all(&(channels * 2).to_le_bytes()).unwrap();
    file.write_all(&16u16.to_le_bytes()).unwrap();
    file.write_all(b"data").unwrap();
    file.write_all(&data_len.to_le_bytes()).unwrap();

    for frame in 0..frames {
        let value = ((f64::from(frame) * 0.05).sin() * 8000.0) as i16;
        for _ in 0..channels {
            file.write_all(&value.to_le_bytes()).unwrap();
        }
    }
}

fn temp_dir() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join("gently-playback-tests");
    std::fs::create_dir_all(&dir).expect("建临时目录");
    dir
}

#[test]
fn decodes_wav_and_reports_duration() {
    let path = temp_dir().join("tone-2s.wav");
    write_wav(&path, 2.0, 44_100, 2);

    let mut decoder = AudioDecoder::open(&path).expect("打开失败");
    assert_eq!(decoder.sample_rate(), 44_100);
    assert_eq!(decoder.channels(), 2);
    let duration = decoder.duration_secs().expect("应有总帧数");
    assert!((duration - 2.0).abs() < 0.01, "时长 {duration}");

    let mut frames = 0_usize;
    let mut buffer = Vec::new();
    loop {
        buffer.clear();
        if !decoder.read_into(&mut buffer).expect("解码失败") {
            break;
        }
        frames += buffer.len() / 2;
    }
    assert!(
        (frames as f64 - 2.0 * 44_100.0).abs() < 2_000.0,
        "解出的帧数 {frames} 与 2 秒不符"
    );
}

#[test]
fn seek_then_read_keeps_going() {
    let path = temp_dir().join("tone-3s.wav");
    write_wav(&path, 3.0, 22_050, 1);

    let mut decoder = AudioDecoder::open(&path).expect("打开失败");
    let mut buffer = Vec::new();
    assert!(decoder.read_into(&mut buffer).expect("首块解码"));

    decoder.seek(1.5).expect("seek 失败");

    buffer.clear();
    let mut frames = 0_usize;
    loop {
        buffer.clear();
        if !decoder.read_into(&mut buffer).expect("seek 后解码失败") {
            break;
        }
        frames += buffer.len();
    }
    assert!(
        (frames as f64 - 1.5 * 22_050.0).abs() < 2_000.0,
        "从 1.5s 起应还剩约 1.5 秒，实际 {frames} 帧"
    );
}

#[test]
fn missing_file_reports_error_instead_of_panicking() {
    let path = temp_dir().join("missing.wav");
    let error = match AudioDecoder::open(&path) { Ok(_) => panic!("不存在的文件不该打开成功"), Err(error) => error };
    assert!(error.contains("打开失败"), "错误信息：{error}");
}

