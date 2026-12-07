---
status: active
kind: state
last_verified: 2026-12-07
owner: gently
scope: 未提交改动归属 + 本次整改的接受债务与下一步
tldr: 2026-12-07 按团队规范整改的交接卡；未提交项逐条列在 §1，接受债务在 §3，基线文件在仓库根 .verify-baseline.json。
---

# HANDOFF — 2026-12-07 规范整改

## 1. 未提交改动归属

本次整改已全部提交（`git log --oneline f833088..HEAD`，含 wip 快照共 5 个提交）：

| 提交 | 内容 |
|---|---|
| `chore(env)` | `.nvmrc` / `rust-toolchain.toml` / `.gitignore` 临时区 |
| `docs` | AGENTS 153→86、STATE 74→47、`CONVENTIONS.md` 下沉、ROADMAP 与草稿归档、gotchas 元信息与 10 条 check |
| `feat(docs)` | `verify-docs` 接入（单职责 checks + 基线）、package.json 的 `verify:docs` 与 `engines/packageManager` |

当前工作区无未提交项。再出现未提交项时按下面格式逐条登记，否则 `verify-docs` 的 handoff-ownership 会失败：
`- \`路径\`：原因 / 谁接 / 期限`

## 2. 本次做完的

- 第三方仓移出 `public/`（1.9 MB，含两个 `.git`，会被 vite 原样复制进 `dist/`）→ `C:\path\to\workspace\public\gently-external\public-skills\`；并删除过期产物 `dist/skills`。
- 工具链锁定：`.nvmrc`(24.22.2)、`rust-toolchain.toml`(1.97.1 + rustfmt/clippy)、`package.json` 的 `engines` 与 `packageManager`（此前 pnpm 解析到另一个仓库的 node_modules）。
- 文档压缩：`AGENTS.md` 153→100 行（细则下沉 `docs/CONVENTIONS.md`）；`STATE.md` 74→49 行（长 tldr 收成一句，逐轮正文留在 archive/rounds）。
- 文档归档：`ROADMAP.md` → `docs/archive/roadmap-m0-m5.md`；`docs/tmp.md` → `docs/archive/drafts/`（带 historical 元信息）。
- 无主文件出仓：26.9 MB 录屏与调试图移到 `gently-external/media/`；`.gitignore` 增加 `.tmp/`、`examples/Recording*.mp4`、`examples/bug/`。
- gotchas：7 个分册补齐 `status/owner/scope/tldr`；**10 条高频条目**补 `- check:`（4 条指向现有脚本/测试，6 条 `none:` 带复核日期）。
- 接入检查器：`scripts/verify-docs.mjs` + `scripts/verify-docs.config.json` + `scripts/checks/`；`package.json` 加 `verify:docs`；`scripts/verify.mjs` 增加一步（紧跟 docs:check），不覆盖既有 verify。
- **工具链修复（本次引入并已修复）**：新增 `rust-toolchain.toml` 后 rustup 重同步把命名的 `1.97.1` 工具链装成残缺状态（缺 `rustc` / `rustdoc`），`cargo test` 的 doctest 报 `rustdoc.exe ... 系统找不到指定的文件`。已 `rustup toolchain uninstall 1.97.1` 后按默认 profile 重装，`rustc/rustdoc +1.97.1` 均可用。代价：每台机器首次会下载一次该工具链。
- **验证**：`node scripts/verify.mjs` 全绿（11 步：docs:check / verify:docs / typecheck / typecheck:electron / smoke 643 / 契约 / 可达性 / 核心单测 / 宠物独立性 / 宠物单测 / 宿主单测 / sidecar 编译）。

## 3. 接受债务（已进基线，不是"已解决"）

| 项 | 现状 | 移除条件 |
|---|---|---|
| `docs/ARCHITECTURE.md` | 883 行 / 24k token（上限 500 行） | 拆「分层与数据流」+「模块索引」，拆前先确认 `check-commands` 的章节锚点 |
| `docs/contracts/local-core-api.md` | 776 行 / 27.5k token（上限 300 行） | 按命令域拆 `contracts/*.md`；`check-commands` 目前硬编码 §1–§3，必须先参数化 |
| `docs/adr/0001,0002,0006,0007,0010` | 超 100 行 | 逐条压到背景/决策/理由/被否决方案四段 |
| gotchas 存量 88 条 | 缺 `check:` 字段 | 复发时补齐；新条强制（本次已加 10 条高频） |
| `src/assets/bgc.mp4` 34 MB、`.m4s` 4.2 MB | 入 git | 评估 Git LFS 或移出仓库（会改构建路径，单独立项） |
| `src-tauri/gen/**` 生成物 | 48 个源文件入库、构建产物已 ignore | 保留（安卓工程文件需要入库） |

基线文件：仓库根 `.verify-baseline.json`（由 `verify:docs --update-baseline` 生成）。基线变更必须单独提交并写理由。

## 4. 下一步

1. 按 §3 的顺序拆 ARCHITECTURE 与契约（先让 `check-commands` 支持多文件）。
2. 把 `verify:docs` 的 fast profile 接进 pre-commit（`node scripts/verify-docs.mjs --profile fast --mode pre-commit`，3 秒内）。
3. 修复 `docs/README.md` 里指向 `docs/tmp.md` 的死链（已随归档改动）。
4. `git push` 前把本次整改拆成逻辑提交（当前分支 `chore/v3.0-remediation`）。

## 5. 回滚

- 整改前的工作区已固定为 `f833088`（wip snapshot）。
- 整条分支：`git reset --hard b689dd4`（丢弃整改）或 `git reset --hard f833088`（只丢整改、保留 WIP）。
- 第三方目录在 `C:\path\to\workspace\public\gently-external\`，需要还原时 `Move-Item` 回 `public/skills`。