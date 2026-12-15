---
status: active
kind: state
last_verified: 2026-12-15
owner: gently
scope: 交接包：接手顺序、门禁怎么工作、接受债务、已知坑、外部产物、下一步、回滚、R150 未提交改动归属
tldr: 交给 gentlyagent。接手先读 AGENTS.md → docs/STATE.md → 本文件；门禁是 `pnpm verify`（11 步，含 `verify:docs` 的基线），基线已清空（0 条已知债），新增 error 即失败；整理结果已 FF 合入本地 master（原 WIP 快照按目的拆成 6 个提交，拆分前原样压在 tag pre-split-436a047）。2026-12-08 的 R150 未提交改动见 §9（宠物控制面板窗口化 / 开发面板 / 单独启动）。
---

# HANDOFF — gently 交接包（2026-12-07，R150 追加）

> **2026-12-15 状态**：仓库历史已在 2026-12-14 重写（移除本地路径；所有分支与标签均已改写），因此本文 2026-12-14 之前的提交哈希与远端记录仅供历史参考，不能再 `git show` 到同一对象；以当前 `git log` 为准。本轮修复与重构提交从 `81d9e604` 起，最新见 `cbf3acfa` / `565454cc`。

> 读者是接手开发维护的 gentlyagent。规范来自 skill `team-dev-standards`（入口 `AGENTS.md`，细则 `docs/CONVENTIONS.md`，文档地图 `docs/README.md`）。

## 0. 三分钟上手

```bash
pnpm verify          # 全量门禁（11 步，约 3–5 分钟；新机器首次会下载 Rust 1.97.1）
pnpm verify:docs     # 只跑文档治理（带基线；新增 error 即失败）
node scripts/verify-docs.mjs --profile fast --mode pre-commit   # ~0.1s，pre-commit 用
pnpm docs:index && pnpm docs:check   # 项目自己的文档生成器与守卫（改文档后必跑）
```

- 当前分支：`master`。构成见 §1：11 个原有 Electron 宿主工作 + 6 个「WIP 快照按目的拆分」+ 6 个文档 / 工具链整理，外加收尾期的文档与基线提交。
- 拆分前的原样只有两个 tag：`pre-split-436a047`（= `436a047`）、`remote-local_vm-master-80fff9c`（强推前的远端旧线）。
- **远端**：`local_vm` 已同步到 `924d0d2`（2026-12-07 与 2026-12-08 两轮推送）；之后两个提交（G81 合并 + 基线 85）**还没推出去**——2026-12-08 20:30 起 `192.0.2.10:3000` 不可达（ping 也不通，VM 应该没开）。`github` / `mini-server` 从未同步。

## 1. 提交构成（谁改的）

| 提交 | 来源 | 内容 |
|---|---|---|
| `b689dd4` 及其之前的 11 个 | 项目原工作 | 原 `feat/electron-host` 分支上的功能（该分支已删除，提交都在本分支里），非本次整理 |
| `d50b62b` | 本次拆分 | 安装根目录（`gently-root.json`）+ 系统目录选择器（`IFileOpenDialog`） |
| `48d3737` | 本次拆分 | 用户数据备份 / 恢复（`backup.export` / `backup.import`，不含凭据） |
| `3279439` | 本次拆分 | 播放顺序合并为单项四选一（`PlayModeButton` 取代 shuffle + repeat 两个按钮） |
| `7bd3761` | 本次拆分 | MusicFree 垫片补强（crypto-js / cheerio 子集）+ 导入前置层（BOM、单 `.js` 目录包、地址规范化与 HTTP 状态） |
| `304898d` | 本次拆分 | 外壳 / 诊断（debugLog、诊断卡、启动屏兜底）/ 开发名单 `devFeatures` / 文档同步；删除 4 张过期 mascot 草稿图 |
| `30c3e0c` | 本次拆分 | Electron 宿主与 `services/host` 抽象收口 |
| `2249eb4` | 本次整理 | 工具链锁定：`.nvmrc` 24.22.2、`rust-toolchain.toml` 1.97.1、`.gitignore` 临时区 |
| `b16c0a3` | 本次整理 | AGENTS 153→86 行、STATE 74→47 行、19 条约束下沉 `CONVENTIONS.md`、ROADMAP 与草稿归档、gotchas 元信息 + 10 条 `check:` |
| `1475523` | 本次整理 | 接入 `verify-docs`（7 个单职责 check + 基线），`verify.mjs` 加一步，不覆盖既有 verify |
| `b528691`/`a8ac174`/`75860d4` | 本次整理 | 交接记录与数字修正 |
| `5e2729f` 及之后的两次 | 本次拆分 | 交接卡更新：指向拆分后的历史、分支收敛为单分支 |

拆分说明（重要，别按名字调顺序）：

- 6 个拆分提交的**顺序有真实依赖**，不是按功能名排的：`picker` 提供 `PathScope` 的 `'backup'` 成员 → `backup` 依赖它；`other` 提供 `src/utils/debugLog.ts` → `host` 依赖它。因此顺序是 picker → backup → playmode → plugincompat → other → host。
- 每个拆分提交都单独跑过 `pnpm typecheck`（6/6 通过）；`git diff f833088` 在拆分末端为空，即六个提交合起来与原快照逐字节一致。
- 跨用途的文件按 hunk 拆分（`core/src/commands.rs`、`src/api/index.ts`、i18n、`docs/STATE.md` 等）；少数同一 hunk 内混了两件事的（如 i18n 的 `failureLocalMissing` 与播放顺序文案）按主要目的归属。

## 2. 门禁怎么工作（接活前先读这段）

- 唯一入口 `pnpm verify`（`scripts/verify.mjs` 的 `steps` 数组）。文档治理那一步在 `docs:check` 之后。
- `verify-docs` = 团队 skill 装进来的检查器：`scripts/checks/`（7 个单职责脚本）+ `scripts/verify-docs.config.json` + 仓库根 `.verify-baseline.json`。
- **基线语义**：基线现在**为空**（85 条已全部解决）：判定只看 **新增 error = 0**；新出现的超限先修，确实要接受才登记基线。**改基线必须单独提交并写理由**。
- 加文档类别 / 调上限：改 `verify-docs.config.json` 的 `classes`。上限按采用时实测 ×1.15 写死，**之后不随实测涨**。
- 加检查：优先扩展现有 check；单文件 >400 行、或阻断/告警语义不同，才新建脚本。
- 想让 Agent 自动跑：命令写进 `AGENTS.md`（agents.md 约定：列出的命令会被尝试执行）。

## 3. 接受债务（是「已登记」，不是「已解决」）

| 项 | 现状 | 移除条件 / 先决条件 |
|---|---|---|
| ~~`docs/ARCHITECTURE.md`~~ | **已拆**（2026-12-07）：总览 + 3 册（[界面](architecture-ui.md) / [功能页](architecture-features.md) / [核心与宿主](architecture-core.md)），每册 ≤311 行 / ≤8.1k token；`ANDROID-INFRA-ASSESSMENT.md` 随评估落地移入 `docs/archive/` | 已解决；基线两条随之移除 |
| ~~`docs/contracts/local-core-api.md`~~ | **已拆**（2026-12-07）：8 个分册，每册 ≤150 行 / ≤5k token；`check-commands` 改为跨分册按「命令清单 / 事件清单 / 信封与错误码」标题汇总；变更记录移入 `docs/archive/contracts-changelog.md` | 已解决；基线两条随之移除 |
| ~~ADR 0001/0002/0006/0007/0010~~ | **已压**（2026-12-07）：都按「背景 / 决策 / 理由 / 被否决方案 / 后果」重写，≤70 行 / ≤1.5k token；压缩前全文在 `docs/archive/adr/*-full.md` | 已解决；基线 9 条随之移除 |
| ~~gotchas 存量条目~~ | **已补齐**（2026-12-08）：95 条全部带 `check:`——3 条 `test:`、8 条 `script:`、74 条 `none:`（带复核日期与原因） | 已解决；基线随之清空 |
| `src/assets/bgc.mp4` 34 MB + `.m4s` 4.2 MB | 已入 git | **决定（2026-12-08）：不引入 Git LFS**——`local_vm` 的 Gitea 是否支持 LFS 未验证，且已推送历史要做 filter-repo 重写（远端当前不可达，风险不可控）。真正要省体积得先改构建（`BackgroundVideo` 的静态 import 改成可缺失），属独立立项；在此之前保持现状，`src/assets/README.md` 已说明可缺省。 |
| `public/logo.png`(300 KB) 与 `src-tauri/icons/icon.png` | 内容哈希相同 | **决定（2026-12-08）：canonical = `src-tauri/icons/icon.png`**（打包器直接消费它）；`public/logo.png` 是 web 派生物，应由构建前脚本拷贝生成、不进 git。实施需要改 `package.json` 的 `prebuild` 并验证一次打包，单独提交，不混在文档收尾里。 |
| ~~WebView2 discard 家系 G81/G90/G91/G96~~ | **已合并**（2026-12-07）：一条 G81（冻结 / 丢弃 / 唤醒重载 / Alt+Tab 黑屏，`last_verified` 取最新的 2026-12-05）；G90/G91/G96 按 schema「退役条目不留在检索面」删掉（编号不复用），archive 轮次里的 `§90` 引用改指 G81 | 已解决；基线 3 条 lessons 随之移除 |

## 4. 已知坑（会咬人的）

1. **`rust-toolchain.toml` 首次下载**：新机器第一次 cargo 会下载 1.97.1（几百 MB）。若 rustup 被中断过，会留下缺 `rustc`/`rustdoc` 的残缺工具链（表现为 `cargo test` 的 doctest 报「找不到 rustdoc.exe」）→ `rustup toolchain uninstall 1.97.1` 后重装。
2. **cargo 测试泄漏临时目录**：每跑一次 `pnpm verify`，`%TEMP%` 下生成约 250 个 `gently-*` 夹具（约 50 MB）且不清理。本轮已手工清掉 306 个。**建议**在 `core/tests/common` 用 drop guard 自动清理（属代码改动，未做）。
3. **pnpm 解析**：`package.json` 已钉 `pnpm@11.28.5`。此前 `pnpm` 实际解析到另一个仓库的 `node_modules`，别再靠手动改 PATH 绕。
4. **两处本机环境副作用入库**：`.cargo/config.toml` 固定 `target-dir`（注释写「约 5 GB」，实测 34.4 GB）、`Cargo.toml` 为本机 MSVC bug 固化 `[profile.dev] debug = 0`。换机器前先复核，别当仓库约定。
5. **`check-commands` 与文档绑死**：它校验契约章节锚点，拆文档会先红它——拆文档前先参数化。
6. **受限沙箱里 `pnpm verify` 会假失败**：`smoke` 经 vite 的 `optimizeSafeRealPathSync` 调 `spawn`，DSH 的 workspace-write 沙箱禁止子进程管道 → 报 `spawn EPERM`（本轮实测，换到完全访问后 11 步全绿）。看到这条先怀疑环境，不要改代码去「修」。
7. **Agent 切分支会短暂改写工作区**：拆分 / 逐个提交跑 `pnpm typecheck` 时需要 checkout 旧提交，`AGENTS.md` 会瞬间变回旧版；确认 `git status` 干净、HEAD 回到目标分支再动手。

## 5. 仓库外的产物（本次会话移出的，不在 git 里）

- `C:\path\to\workspace\public\gently-external\public-skills\`：243 文件 / 1.9 MB，两个第三方仓副本（各带 `.git`）。原本在 `public/skills/`，会被 vite 原样复制进 `dist/`（本轮还删了一次过期产物 `dist/skills`）。要还原就移回 `public/skills`；确认不需要可整目录删除。
- `C:\path\to\workspace\public\gently-external\media\`：26.3 MB 录屏 + 1 张调试图（原 `examples/` 下未跟踪文件）。

### 5.1 本机未提交改动（非仓库产物）

- `pets/gently-mascot/atlas.png` 与未跟踪的 `pets/gently-mascot/atlas_.png`：所有者确认为**开发预备测试状态**
  （换图集做试验），不是本会话产物，也**不要提交**；定稿后再一次性替换或回滚。

## 6. 下一步（按顺序）

1. **推送**：`local_vm` 落后本地若干提交（2026-12-08 20:30 起 `192.0.2.10:3000` 不可达，VM 应该是关的）；
   起来后 `git push local_vm master` 即可。`github` / `mini-server` 从未同步，按需决定。
2. **资产管线（独立任务，不混文档提交）**：logo canonical 落地——`src-tauri/icons/icon.png` 为源，
   加 `prebuild` 脚本生成 `public/logo.png` 并从 git 移除派生物，跑一次打包验证；`bgc.mp4` 保持现状，
   真要瘦身先把 `BackgroundVideo` 的静态 import 改成可缺失。
3. pre-commit 接 `node scripts/verify-docs.mjs --profile fast --mode pre-commit`（约 80 ms）。
4. cargo 测试夹具清理（`core/tests/common` 用 drop guard，别再把 `%TEMP%` 堆满）。

## 7. 回滚

```bash
git reset --hard 3ad53d3             # 回到合入前的 master（R143）
git reset --hard pre-split-436a047   # 回到拆分前（= 原 436a047）
git reset --hard b689dd4             # 丢掉全部整理（含拆分），回到原 Electron 宿主 HEAD
```

外置目录还原：`Move-Item ...\gently-external\public-skills .\public\skills`。

## 8. 本次整理的验证记录

- 拆分末端 `git diff f833088` 为空（逐字节一致）；整个分支与拆分前 `436a047` 的差异只有 `docs/HANDOFF.md`。
- 6 个拆分提交逐个 `pnpm typecheck` 通过（顺序按 §1 的依赖排列）。
- `node scripts/verify.mjs` **全绿**（11 步：docs:check / verify:docs / typecheck / typecheck:electron / smoke 643 / 契约 81 条 / 可达性 / 核心单测 / 宠物独立性 / 宠物单测 / 宿主单测 / sidecar 编译）。
- `pnpm verify:docs` → 新增 error 0（基线为空）；`pnpm docs:check` 通过。
- 合入 `master` 后重跑 `pnpm verify`：11 步全绿（工作区仅交接文档改动）。
- 契约拆分（2026-12-07）：`check-commands` 跨 8 册汇总后仍是 81 条命令 / 9 类事件 / 26 个错误码全一致；拆分后 `pnpm verify` 11 步全绿；`pnpm verify:docs` 新增 error 0（基线 101 → 99）。
- 架构拆分（2026-12-07）：总览 + 3 册，每册 ≤8.1k token；`ANDROID-INFRA-ASSESSMENT.md` 归档后基线再由 99 → 97。
- ADR 压缩（2026-12-07）：5 份超限 ADR 压到 ≤70 行 / ≤1.5k token，全文移入 `docs/archive/adr/`，基线 97 → 88。
- 文档超限债至此清完；`pnpm verify` 在压缩后重跑仍 11 步全绿。
- G81 合并（2026-12-08）：四条 WebView2 坑合成一条；`docs:index` 重新生成 AGENTS 高频段与分册目录；基线 88 → 85（三条 lessons 已解决）。
- gotchas `check:` 补齐（2026-12-08）：95 条全部带 `check:`（3 `test:` / 8 `script:` / 74 `none:` 带复核日期），lessons 错误 85 → 0，**基线随之清空**；`pnpm verify` 11 步全绿。
- 干净夹具 0 error、坏夹具 5 类各命中一次（检查器自身验收，记录在 skill 的 CHANGELOG）。

## 9. R150 / R151 已提交改动（本会话，owner: lead）

已提交：

- `de5a944`：控制面板窗口化 + debug 开发面板 + `pnpm pet:dev`；
- `0a96ff1`：pet-core 1.1 多素材（GIF/APNG/WebP）+ 当前包校验/导出 + 开发面板媒体草稿；
- `4fbaa0e`：多素材文档拆分；
- `48c00d5`：普通设置 `Page` 化并转入产品能力；Studio `Page` + Basic/Advanced；产品/开发 flag 拆分；
- `c1b78e3`：Electron 未使用导入修复；
- `e27ee05`：Studio 高级 JSON 编辑与基础草稿互通；
- `c5c4677`：Studio 草稿持久化到 IndexedDB；
- `79fd977`：Studio 基础模板选择（单/多动画）；
- `0ed8991`：Studio 改为通用可视化编辑器（素材 / 动画 / 条件-动作行为，不预设槽位）；
- `287dfe2`：Studio 2D 运行时视口（实时帧播放、网格、alpha 命中框、拖拽 fit、缩放/平移）；
- `cacdb4a`：Studio 拖入素材/文件、锚点/八边界柄、逐帧时长关键帧、文件夹导入；
- `29d00e8`：图集尺寸与 atlasLayout 不一致时按实际格子预览，并提供一键修正；
- `081483c`：atlasLayout offset/spacing + Studio 手动裁切模式（整图拖偏移/格宽/格高，可关自动适配）；
- `3d402e0`：Studio IDE 三栏布局（TMB/LMR）+ 动画过场 transitions；
- `b4c20dc`：Studio 动画时间轴与过场连线。

回滚：按提交 `git revert <hash>`；新文件随提交删除。下面列的是第一批改动范围。

- `src/widgets/pet-panel/index.tsx`、`src/widgets/pet-panel/pet-panel.module.css`：面板改成普通窗口
  （拖动/缩放/置顶/最小化/关闭、几何记忆、锁定入口、养成状态）。
- `src/services/window.service.ts`：`showPetPanel` / `hidePetPanel` 几何与置顶、`placePetPanel`、
  `showPetDevPanel`、`resetPetWindowPosition`、`gently:pet:reset`。
- `src/utils/petWindowPosition.ts`：新增 `placePetPanel` 纯函数（可见才沿用，越界居中）。
- `src/utils/petGrowth.ts`：解锁键 → i18n 映射（面板与开发面板共用）。
- `src/widgets/pet-dev-panel/index.tsx`、`src/widgets/pet-dev-panel/pet-dev-panel.module.css`：
  新开发面板（真实状态 / 养成 / 图集 / tick 条件探测 / 重置新生）。
- `src/widgets/pet-window/PetWindowApp.tsx`：standalone 自启用 + 自动拉起开发面板 + 监听 reset。
- `src/pet/builtin.ts`、`src/pet/core-pet.ts`：内置图集读取收敛到一处（开发面板重装复用）。
- `src/views/setting/components/pet-card.tsx`：设置页加开发面板入口（仅 Tauri dev）。
- `src/App.tsx`：移除「点主窗口即收起面板」。
- `src/main.tsx`：`pet-dev-panel` 窗口分支 / 懒加载。
- `src/i18n/locales/zh.json`、`src/i18n/locales/en.json`：面板/开发面板/锁定/解锁/经验文案。
- `src-tauri/src/lib.rs`：debug 构建 setup 创建隐藏 `pet-dev-panel`（显式同一份
  `additionalBrowserArgs`，见 gotchas G99）。
- `src-tauri/capabilities/default.json`：窗口 label 加 `pet-dev-panel`、`allow-unminimize`。
- `src-tauri/tauri.conf.json`：`pet-panel` 可缩放、最小尺寸、进任务栏。
- `src-tauri/tauri.pet.conf.json`：新单启配置（只有 `pet` + `pet-panel`）。
- `package.json`：新增 `pnpm pet:dev`。
- `src-electron/windows.ts`：Electron 的 `pet-panel` 同步可缩放/进任务栏（开发面板暂不支持 Electron）。
- `scripts/smoke.tsx`：`placePetPanel` 断言 + `gently:pet:reset` 事件名守卫。
- `docs/pet.md`、`docs/DEV-PLAN.md`、`docs/architecture-features.md`、
  `docs/contracts/commands-host-and-import.md`、`docs/gotchas/tauri.md`（新增 G99）、
  `docs/archive/rounds/R146-R157.md`、`docs/STATE.md`、`docs/README.md`：文档同步。
- 预存未提交项（非本会话）：`pets/gently-mascot/atlas.png`、`pets/gently-mascot/atlas_.png`、
  `examples/tmp.md`、`src/widgets/pet-dev-panel/index_.tsx`（Page 草稿）、
  `src/widgets/pet-dev-panel_/`（布局地基示例）仍按 §5.1 处理，不要提交。
  具体文件：`src/widgets/pet-dev-panel_/index.tsx`、`src/widgets/pet-dev-panel_/pet-dev-panel.module.css`。

验证：`pnpm typecheck`、`pnpm smoke`（644）、`pnpm check:pet`、`pnpm check:contract`、
`pnpm docs:check`、`pnpm verify:docs` 通过；`pnpm pet:dev` 实测只有宠物 + 面板 + 开发面板，
面板标题栏拖动 1:1、右下角缩放生效、关闭重开沿用 360×520→440×584 的几何。

后续 UI 槽位迁移：设置页 9 个内置分区已迁入 `settings.sections`；`DataDirCard` 已整理并迁入 `src/design/contributions/data-dir-card.tsx`，旧的 Field shim、未用 `pet-preview` 与设置页重复 CSS 已删除。

