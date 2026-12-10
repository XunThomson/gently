//! 逐帧时长关键帧：`frameDurations` 覆盖统一 `frameMs`，且导出/回读不丢。

use pet_core::{Input, PetProfile, PetSpec, PlaybackHint, Sim};

const SPEC: &str = r##"{
    "id": "pet-frame-durations",
    "name": "逐帧时长",
    "version": "1.0.0",
    "atlas": "atlas.png",
    "atlasLayout": {"frameWidth": 64, "frameHeight": 64, "columns": 2, "rows": 1},
    "animations": [
        {"name": "idle", "frames": 2, "frameMs": 1000, "frameDurations": [100, 300], "loop": true, "row": 0}
    ],
    "behaviors": [
        {"when": {"kind": "idle"}, "then": {"kind": "play", "animation": "idle"}, "cooldownMs": 1000}
    ]
}"##;

fn input(dt_ms: u32) -> Input {
    Input {
        dt_ms,
        playback: PlaybackHint::default(),
        pointer: None,
        clicked: false,
        look_dir: None,
        walk_dir: None,
    }
}

#[test]
fn per_frame_durations_advance_on_their_own_boundaries() {
    let spec = PetSpec::from_json(SPEC).expect("规格应当合法");
    let profile = PetProfile::new("pet-frame-durations", "逐帧时长", 0);
    let mut sim = Sim::new(spec, 1);

    assert_eq!(sim.tick(&input(99), &profile).frame, 0, "第一帧未到 100ms 不应前进");
    assert_eq!(sim.tick(&input(1), &profile).frame, 1, "第一帧 100ms 后切到第二帧");
    assert_eq!(sim.tick(&input(299), &profile).frame, 1, "第二帧未到 300ms 不应前进");
    assert_eq!(sim.tick(&input(1), &profile).frame, 0, "第二帧 300ms 后循环回第一帧");
}

#[test]
fn frame_durations_round_trip_through_json() {
    let spec = PetSpec::from_json(SPEC).expect("规格应当合法");
    let json = serde_json::to_string(&spec).expect("规格应可序列化");
    let parsed = PetSpec::from_json(&json).expect("导出的 JSON 应可再次解析");
    assert_eq!(parsed.animations[0].frame_durations, vec![100, 300]);
}

#[test]
fn mismatched_frame_durations_are_rejected() {
    let broken = SPEC.replace("[100, 300]", "[100]");
    let error = PetSpec::from_json(&broken).expect_err("数量不匹配应被拒绝");
    assert_eq!(error.code.as_str(), "pet.invalid_package");
}
