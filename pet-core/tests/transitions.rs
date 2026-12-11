//! 动画过场：`transitions[from → to]` 先演 bridge，再进目标动画。

use pet_core::{Input, PetProfile, PetSpec, PlaybackHint, Sim};

const SPEC: &str = r##"{
    "id": "pet-transition-bridge",
    "name": "过场宠物",
    "version": "1.0.0",
    "atlas": "atlas.png",
    "atlasLayout": {"frameWidth": 64, "frameHeight": 64, "columns": 2, "rows": 1},
    "animations": [
        {"name": "idle", "frames": 2, "frameMs": 100, "loop": true, "row": 0},
        {"name": "walk", "frames": 2, "frameMs": 100, "loop": true, "row": 0},
        {"name": "bridge", "frames": 2, "frameMs": 50, "loop": true, "row": 0}
    ],
    "behaviors": [
        {"when": {"kind": "walking", "dir": 1}, "then": {"kind": "play", "animation": "walk"}, "cooldownMs": 100},
        {"when": {"kind": "idle"}, "then": {"kind": "play", "animation": "idle"}, "cooldownMs": 100}
    ],
    "transitions": [
        {"from": "idle", "to": "walk", "animation": "bridge"}
    ]
}"##;

fn input(dt_ms: u32) -> Input {
    Input {
        dt_ms,
        playback: PlaybackHint::default(),
        pointer: None,
        clicked: false,
        look_dir: None,
        walk_dir: Some(1),
    }
}

#[test]
fn transition_bridge_plays_before_target() {
    let spec = PetSpec::from_json(SPEC).expect("规格应当合法");
    let profile = PetProfile::new("pet-transition-bridge", "过场宠物", 0);
    let mut sim = Sim::new(spec, 1);
    let mut names = Vec::new();
    for _ in 0..10 {
        let frame = sim.tick(&input(50), &profile);
        let name = sim
            .spec()
            .animations
            .get(frame.animation as usize)
            .map(|animation| animation.name.clone())
            .unwrap_or_default();
        names.push(name);
    }
    assert!(names.iter().any(|name| name == "bridge"), "应当经过 bridge：{names:?}");
    let bridge_index = names.iter().position(|name| name == "bridge").unwrap();
    assert!(
        names[bridge_index..].iter().any(|name| name == "walk"),
        "bridge 结束后应进入 walk：{names:?}"
    );
}

#[test]
fn invalid_transition_is_rejected() {
    let broken = SPEC.replace(r#""from": "idle", "to": "walk", "animation": "bridge""#, r#""from": "idle", "to": "nope", "animation": "bridge""#);
    let error = PetSpec::from_json(&broken).expect_err("不存在的目标动画应被拒绝");
    assert_eq!(error.code.as_str(), "pet.invalid_package");
}
