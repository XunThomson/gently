---
area: build
title: 构建与工具
when: 出包 / 脚本 / cargo
keywords: custom-protocol, cargo, 截图
last_verified: 2026-11-14
status: active
owner: gently
scope: build 领域踩坑（现象/根因/规避/验证）
tldr: 该领域踩坑条目；按触发词检索，勿整册顺读。
---

# 构建与工具 GOTCHAS

<!-- toc:start -->
> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。

| ID | 结论 | 触发词 |
|---|---|---|
| [G23](#g23) | 契约命令数有**三处**硬编码断言 | check:contract, cargo test, command_count, assert_eq |
| [G24](#g24) | 时钟偏斜会让 cargo 复用旧的 core rlib | cargo check, cannot find function, gently_core::paths, rlib |
| [G28](#g28) | Windows 上解 webp 只有 Chromium 可信 | webp, VP8L, System.Drawing, 参数无效 |
| [G29](#g29) | `capture-window.ps1` 的 `wait:` 单位是**秒** | capture-window.ps1, wait:, -Steps, 步骤超时 |
| [G40](#g40) | `pnpm ui:capture` 跑的是 `release/` 里的**打包版 exe** | ui:capture, 截图, 打包版 exe, release/gently.exe |
| [G41](#g41) | 本机回调端口的测试要在 connect 上重试 | cargo test --test oauth, 连接本机回调端口, connect_callback, 偶发失败 |
| [G73](#g73) | 普通 `cargo build` 出的是 dev 宿主：宠物页永远挂不上，窗口停在 200×160 | cargo build, custom-protocol, dev 宿主, localhost:1420 |
<!-- toc:end -->

<!-- entries:start -->
<a id="g23"></a>
## G23 契约命令数有**三处**硬编码断言

<!-- gotcha
area: build
triggers: check:contract, cargo test, command_count, assert_eq, 硬编码断言, contract.rs, 契约命令数
platform: all
source: R87
last_verified: 2026-11-14
-->

- 现象：新增命令后 `pnpm check:contract` 绿了，`cargo test` 却红。
- 根因：`core/tests/contract.rs`、`core/tests/dispatch.rs`、`core/tests/plugin_preview.rs` 各有一处 `assert_eq!(command_count()/implemented_count(), N)`。
- 规避：加命令时一次改全：文档 §2 + `COMMAND_NAMES` + 分发 + `IMPLEMENTED` + 上述三处断言。
- 验证：`pnpm verify` 里 `check:contract` 与三个 core 测试同时通过。
- check: script:pnpm verify

<a id="g24"></a>
## G24 时钟偏斜会让 cargo 复用旧的 core rlib

<!-- gotcha
area: build
triggers: cargo check, cannot find function, gently_core::paths, rlib, 时钟偏斜, mtime, cargo clean
platform: all
source: R87
last_verified: 2026-11-14
-->

- 现象：`core/src/paths.rs` 明明新增了 `pub fn`，`cargo check -p gently` 却报 `cannot find function ... in module gently_core::paths`；`cargo check -p gently-core` 秒过。
- 根因：本机时钟被改过，产物 mtime 比源码新，cargo 判定「已是最新」不重编。
- 规避：`cargo clean -p gently-core` 后重编（不必整仓 clean）。
- 验证：clean 后同一条 `cargo check -p gently` 通过。
- check: none:目前无自动化检查 2026-12-08

<a id="g28"></a>
## G28 Windows 上解 webp 只有 Chromium 可信

<!-- gotcha
area: build
triggers: webp, VP8L, System.Drawing, 参数无效, WIC, BitmapDecoder, msedge, 黑底彩色条纹
platform: windows
source: R93
last_verified: 2026-11-14
-->

- 现象：同一张 `examples/spritesheet.webp`，`System.Drawing` 直接报「参数无效」；WIC（`BitmapDecoder`）能开但解出来是黑底 + 彩色条纹，与真实像素完全不符。
- 根因：GDI+ 没有 webp 解码器；WIC 的 WebP 扩展对本机的 `VP8L`（无损）支持不完整。
- 规避：用 `msedge --headless=new --screenshot=out.png --window-size=W,H`（页面里 `<img>` 1:1 铺开）先转成普通 PNG，再用 WIC/GDI+ 处理。
- 验证：同一区域 Chromium 截图与 `read_image` 预览一致；WIC 直读结果与它不一致。
- check: none:需真机或人工复现 2026-12-08

<a id="g29"></a>
## G29 `capture-window.ps1` 的 `wait:` 单位是**秒**

<!-- gotcha
area: build
triggers: capture-window.ps1, wait:, -Steps, 步骤超时, 毫秒当秒, 180s
platform: windows
source: R93
last_verified: 2026-11-14
-->

- 现象：`-Steps "click:...;wait:1200"` 想等 1.2 秒，结果脚本卡到超时（>180s），什么都没有输出。
- 根因：步骤里 `wait:` 的参数是秒（`wait:1` = 1 秒），不是毫秒。
- 规避：要 0.3 秒写 `wait:0.3`；长等待最多写 `wait:5`，别把毫秒当秒。
- 验证：把同一串步骤改成 `wait:1`，脚本 15 秒内结束。
- check: none:目前无自动化检查 2026-12-08

<a id="g40"></a>
## G40 `pnpm ui:capture` 跑的是 `release/` 里的**打包版 exe**

<!-- gotcha
area: build
triggers: ui:capture, 截图, 打包版 exe, release/gently.exe, tauri build --no-bundle, package:portable, 旧界面
platform: windows
source: R104
last_verified: 2026-11-14
-->

- 现象：改完代码、`pnpm tauri build --no-bundle` 成功，截图却还是旧界面（新写进面板的那行没有），一度以为「自动探测没生效」，其实截的是上一轮的包。
- 根因：`scripts/capture-window.ps1` 的默认 `-Exe` 是 `release\gently-0.1.0-windows-x64\gently.exe`，而 `tauri build` 只更新 `src-tauri/target/release/`。
- 规避：改完代码要截图先 `pnpm package:portable`（或显式传 `-Exe src-tauri\target\release\gently.exe`）再跑 `pnpm ui:capture`；截图坐标是物理像素（1280×800 对应 1011×632 的 CSS 预览，约 1.266×），量出来的坐标要乘回去。
- 验证：截图上看本轮新增的那行文案是否出现——比看时间戳可靠。
- check: none:需真机或人工复现 2026-12-08

<a id="g41"></a>
## G41 本机回调端口的测试要在 connect 上重试

<!-- gotcha
area: build
triggers: cargo test --test oauth, 连接本机回调端口, connect_callback, 偶发失败, panic, 端口未监听, sleep
platform: all
source: R104
last_verified: 2026-11-14
-->

- 现象：`cargo test -p gently-core --test oauth` 偶发失败（`连接本机回调端口` panic），单独跑又必过。
- 根因：回调监听是 `auth.begin` 里新起的线程，绑端口是异步的；`begin` 返回后立刻 `connect`，机器忙（verify 里同时在编译别的 crate）时端口还没在监听。
- 规避：测试统一走 `connect_callback()`（最多重试 3 秒），**不要**用「`sleep` 固定毫秒再连」，那只是把抖动换成更长的等待。
- 验证：在 `--test oauth` 里 grep 不到固定 `sleep` 后再 `connect`、全部走 `connect_callback()`；`pnpm verify` 满载编译时跑它不再出现 `连接本机回调端口` panic。
- check: none:目前无自动化检查 2026-12-08

<a id="g73"></a>
## G73 普通 `cargo build` 出的是 dev 宿主：宠物页永远挂不上，窗口停在 200×160

<!-- gotcha
area: build
triggers: cargo build, custom-protocol, dev 宿主, localhost:1420, 200×160, 宠物窗口空白, frontendDist, set_size
platform: desktop
source: R138
last_verified: 2026-11-14
-->

- 现象：打包版 exe 双击后主窗口正常，但启用宠物后小窗一直是配置里的初始 200×160、里面什么都没有；改了前端重编 `cargo build` 仍然一样，看起来像「`set_size` 没生效」。
- 根因：`tauri` 的 `build.rs` 用 `custom_protocol` feature 判断 dev/prod：不带它编出来的是 **dev 宿主**，嵌的是 `devUrl`（`http://localhost:1420`）而不是 `frontendDist`；dev server 没开时两个 WebView 都加载失败，宠物渲染器根本没挂载，自然没人去 `set_size`。
- 规避：出包必须 `cargo build --features tauri/custom-protocol`（或 `pnpm tauri build --no-bundle`）；调试前先在设置页打开 `petEnabled`（默认关，`gently:ui` 里 `persisted.petEnabled === true`），否则驱动脚本会报「没找到宠物窗口」。
- 验证：主窗口渲染正常，且 exe 里搜不到 `localhost:1420`；只看 `cargo build` 成功不算数。

<!-- entries:end -->
- check: none:目前无自动化检查 2026-12-08
