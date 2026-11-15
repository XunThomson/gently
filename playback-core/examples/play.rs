//! 手工验证：播放一个本地文件并把位置打出来。
//!
//! ```bash
//! cargo run --manifest-path playback-core/Cargo.toml --example play -- <file.wav>
//! ```

use std::time::Duration;

use playback_core::Engine;

fn main() {
    let Some(path) = std::env::args().nth(1) else {
        eprintln!("用法：cargo run --example play -- <音频文件>");
        std::process::exit(2);
    };

    let engine = match Engine::open(&path) {
        Ok(engine) => engine,
        Err(err) => {
            eprintln!("打不开：{err}");
            std::process::exit(1);
        }
    };

    println!(
        "duration={:?}s state={:?}",
        engine.duration(),
        engine.state()
    );
    engine.play();

    for step in 0..10 {
        std::thread::sleep(Duration::from_millis(300));
        println!(
            "t={:>3}ms pos={:5.2}s state={:?} finished={}",
            step * 300,
            engine.position(),
            engine.state(),
            engine.is_finished()
        );
    }

    engine.pause();
    println!("paused at {:.2}s", engine.position());
}
