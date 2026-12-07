---
status: active
kind: state
last_verified: 2026-12-07
owner: gently
scope: 交接包：接手顺序、门禁怎么工作、接受债务、已知坑、外部产物、下一步、回滚
tldr: 交给 gentlyagent。接手先读 AGENTS.md → docs/STATE.md → 本文件；门禁是 `pnpm verify`（含 `verify:docs` 的基线），101 条已知债新增即失败；分支 chore/v3.0-remediation，工作区干净、未 push。
---

# HANDOFF — gently 交接包（2026-12-07）

> 读者是接手开发维护的 gentlyagent。规范来自 skill `team-dev-standards`（入口 `AGENTS.md`，细则 `docs/CONVENTIONS.md`，文档地图 `docs/README.md`）。

## 0. 三分钟上手

```bash
pnpm verify          # 全量门禁（11 步，约 3–5 分钟；新机器首次会下载 Rust 1.97.1）
pnpm verify:docs     # 只跑文档治理（带基线；新增 error 即失败）
node scripts/verify-docs.mjs --profile fast --mode pre-commit   # ~0.1s，pre-commit 用
pnpm docs:index && pnpm docs:check   # 项目自己的文档生成器与守卫（改文档后必跑）
```

- 当前分支：`chore/v3.0-remediation`，工作区干净；`master` 是它的祖先（本分支比 master 多 16 个提交，其中 11 个是原本未合并的 Electron 宿主工作）。
- **未 push**。合主线是分支策略决定，没做。

## 1. 提交构成（谁改的）

| 提交 | 来源 | 内容 |
|---|---|---|
| `b689dd4` 及其之前的 11 个 | 项目原工作（Electron 宿主） | `feat/electron-host` 上的功能，非本次整理 |
| `f833088` | 本次整理 | **安全快照**：整理前工作区的 96 改 / 4 删 / 14 新增源码。混了备份卡、播放模式、目录选择器、Electron 宿主等多件事，**合主线前请按目的拆分** |
| `2d4feab` | 本次整理 | 工具链锁定：`.nvmrc` 24.22.2、`rust-toolchain.toml` 1.97.1、`.gitignore` 临时区 |
| `c03d0e6` | 本次整理 | AGENTS 153→86 行、STATE 74→47 行、19 条约束下沉 `CONVENTIONS.md`、ROADMAP 与草稿归档、gotchas 元信息 + 10 条 `check:` |
| `00fb3c8` | 本次整理 | 接入 `verify-docs`（7 个单职责 check + 基线），`verify.mjs` 加一步，不覆盖既有 verify |
| `3a5b823`/`382c19a` | 本次整理 | 交接记录与数字修正 |

## 2. 门禁怎么工作（接活前先读这段）

- 唯一入口 `pnpm verify`（`scripts/verify.mjs` 的 `steps` 数组）。文档治理那一步在 `docs:check` 之后。
- `verify-docs` = 团队 skill 装进来的检查器：`scripts/checks/`（7 个单职责脚本）+ `scripts/verify-docs.config.json` + 仓库根 `.verify-baseline.json`。
- **基线语义**：基线里的 101 条是「已接受的债」，判定只看 **新增 error = 0**；修好一条会从「已解决」里显示。**改基线必须单独提交并写理由**。
- 加文档类别 / 调上限：改 `verify-docs.config.json` 的 `classes`。上限按采用时实测 ×1.15 写死，**之后不随实测涨**。
- 加检查：优先扩展现有 check；单文件 >400 行、或阻断/告警语义不同，才新建脚本。
- 想让 Agent 自动跑：命令写进 `AGENTS.md`（agents.md 约定：列出的命令会被尝试执行）。

## 3. 接受债务（是「已登记」，不是「已解决」）

| 项 | 现状 | 移除条件 / 先决条件 |
|---|---|---|
| `docs/ARCHITECTURE.md` | 883 行 / 24k token（上限 500） | 拆「分层与数据流」+「模块索引」；**先**让 `check-commands` 支持多文件锚点 |
| `docs/contracts/local-core-api.md` | 776 行 / 27.5k token（上限 300） | 按命令域拆 `contracts/*.md`；`check-commands` 目前硬编码 §1–§3 |
| ADR 0001/0002/0006/0007/0010 | 超 100 行 | 压成「背景 / 决策 / 理由 / 被否决方案」四段 |
| gotchas 存量 88 条 | 缺 `check:` 字段 | 复发时补齐；**新条强制**（本轮已给 10 条高频补上） |
| `src/assets/bgc.mp4` 34 MB + `.m4s` 4.2 MB | 已入 git | 评估 Git LFS 或移出（会改构建路径，单独立项） |
| `public/logo.png`(300 KB) 与 `src-tauri/icons/icon.png` | 内容哈希相同 | 决定 canonical 源；**两条消费路径都要在**（web 与 Tauri），用构建期生成/同步，不要手删一个 |
| WebView2 discard 家系 G81/G90/G91/G96 | 同根因 4 条 | 合并成一条（`last_verified` 取最新），旧号留跳转 |

## 4. 已知坑（会咬人的）

1. **`rust-toolchain.toml` 首次下载**：新机器第一次 cargo 会下载 1.97.1（几百 MB）。若 rustup 被中断过，会留下缺 `rustc`/`rustdoc` 的残缺工具链（表现为 `cargo test` 的 doctest 报「找不到 rustdoc.exe」）→ `rustup toolchain uninstall 1.97.1` 后重装。
2. **cargo 测试泄漏临时目录**：每跑一次 `pnpm verify`，`%TEMP%` 下生成约 250 个 `gently-*` 夹具（约 50 MB）且不清理。本轮已手工清掉 306 个。**建议**在 `core/tests/common` 用 drop guard 自动清理（属代码改动，未做）。
3. **pnpm 解析**：`package.json` 已钉 `pnpm@11.28.5`。此前 `pnpm` 实际解析到另一个仓库的 `node_modules`，别再靠手动改 PATH 绕。
4. **两处本机环境副作用入库**：`.cargo/config.toml` 固定 `target-dir`（注释写「约 5 GB」，实测 34.4 GB）、`Cargo.toml` 为本机 MSVC bug 固化 `[profile.dev] debug = 0`。换机器前先复核，别当仓库约定。
5. **`check-commands` 与文档绑死**：它校验契约章节锚点，拆文档会先红它——拆文档前先参数化。

## 5. 仓库外的产物（本次会话移出的，不在 git 里）

- `C:\path\to\workspace\public\gently-external\public-skills\`：243 文件 / 1.9 MB，两个第三方仓副本（各带 `.git`）。原本在 `public/skills/`，会被 vite 原样复制进 `dist/`（本轮还删了一次过期产物 `dist/skills`）。要还原就移回 `public/skills`；确认不需要可整目录删除。
- `C:\path\to\workspace\public\gently-external\media\`：26.3 MB 录屏 + 1 张调试图（原 `examples/` 下未跟踪文件）。

## 6. 下一步（按顺序）

1. 拆 `f833088` 快照：按目的分提交（备份卡 / 播放模式 / 目录选择器 / Electron 宿主 / 其它），拆完再谈合主线。
2. `check-commands` 支持多文件锚点 → 拆契约与 ARCHITECTURE → 更新基线（单独提交）。
3. pre-commit 接 `node scripts/verify-docs.mjs --profile fast --mode pre-commit`（约 80 ms）。
4. 收尾债：cargo 测试夹具清理、logo canonical 源、WebView2 四条合并、`bgc.mp4` 的 LFS 评估。

## 7. 回滚

```bash
git reset --hard b689dd4     # 丢掉全部整理（含快照），回到原 Electron 宿主 HEAD
git reset --hard f833088     # 只丢整理，保留 WIP 快照
```

外置目录还原：`Move-Item ...\gently-external\public-skills .\public\skills`。

## 8. 本次整理的验证记录

- `node scripts/verify.mjs` **全绿**（11 步：docs:check / verify:docs / typecheck / typecheck:electron / smoke 643 / 契约 81 条 / 可达性 / 核心单测 / 宠物独立性 / 宠物单测 / 宿主单测 / sidecar 编译）。
- `pnpm verify:docs` → 新增 error 0（基线内 101 条已折叠）；`pnpm docs:check` 通过。
- 干净夹具 0 error、坏夹具 5 类各命中一次（检查器自身验收，记录在 skill 的 CHANGELOG）。
