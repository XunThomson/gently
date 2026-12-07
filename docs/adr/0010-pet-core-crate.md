---
status: accepted
kind: decision
last_verified: 2026-12-07
owner: gently
scope: pet-core：宠物独立核心引擎（边界、数据归属、接口形态）
tldr: 宠物抽成**独立 crate `pet-core`**：自带 SQLite、不依赖 `gently-core` 与 tauri，两个引擎各自被宿主消费、UI 可替换。当前只展示一只，存储与 API 按多只预留。跨会话状态只建地基，玩法与 UI 留后续。
---

# ADR 0010：pet-core —— 宠物独立成 crate

> 里程碑（M0–M7）、各阶段实现取舍与独立化评估见
> [archive/adr/0010-pet-core-crate-full.md](../archive/adr/0010-pet-core-crate-full.md)。
> 接口与打包规范见 [docs/contracts/pet-core-api.md](../contracts/pet-core-api.md) 与
> [docs/pet-package.md](../pet-package.md)。

## 背景

宠物此前只是前端扩展点（`src/pet/`，`PetDefinition.mount` + 只读播放快照），边界由
[ADR 0007](0007-versioning-and-pet-extension.md) 定下：纯本地、只读、不联网、不上报。

早期草案有一处方向性错误，已被否决：把宠物养成塞进音乐核心（「存储归 music core」）。
正确边界是**两个引擎并列**：`gently-core` 是音乐数据引擎，`pet-core` 是宠物核心引擎，
两者都只被宿主消费、互不依赖。宿主可替换：换 UI 框架甚至把宠物做成独立应用，两个 core 都不用改。
参考 VPet 的「core 库 + 宿主渲染」，不借其 WPF 渲染与 .NET MOD（等价于任意代码，与 ADR-0005/0006 冲突）。

## 决策

1. **三个硬边界**（`pnpm check:pet` 每次验证机器检查）：
   - 不依赖音乐核心：不出现 `gently_core`、不依赖 `../core`（反向也不许）；
   - 不依赖 UI：不依赖 `tauri`，只产出纯数据；
   - 数据独立：自己的 `pet.db`、自己的 schema 与迁移，目录由宿主传入。
2. **单宠物展示、多宠物存储**：`Engine::active_pet()` 只有一只，但表与 API 都带 id
   （`install/list/remove/set_active`），为将来「多只并存」预留，避免拆分时才改数据模型。
3. **跨会话状态只建地基**：`PetProfile{affection,hunger,时间戳,state_json}`、随时间衰减、
   喂食冷却（摸一下在冷却内静默忽略）、写后置持久化（`tick` 每 200 帧 + 交互立即写 + `flush()`）、
   进入 `runtime_mut` 时结算一次时间流逝；数值集中在 `PetProfileLimits`。
   喂食 UI/动画、好感分档、饥饿对行为的影响留后续。
4. **接口是纯数据、确定性、零分配**：`Engine::{open,install,list,active_pet,set_active,tick,feed,touch,remove,flush}`；
   输入 `Input{dt_ms, playback, pointer, clicked}`，输出 `Frame`（定长、`Copy`、无分配）。
   不读时钟、不写播放器、不碰网络——时间与播放快照由宿主喂进来；同输入序列逐帧相同。
5. **宠物包是数据，不是代码**：`pet.json` + `atlas.png/webp` + 可选 `atlas.json`；
   行为是 `Condition → Action` 的有限枚举，没有表达式求值、没有 JS；素材不进 JSON、`atlas` 只能是纯文件名，
   体积/帧数/动画数有上限；导入仍是「预览 → 用户显式同意 → 安装」，校验失败给可读原因。
6. **1.x 不上界面**：`PetHost` 没有注册就渲染 `null`，不加侧栏入口与设置项；渲染与命令桥属后续里程碑。

## 理由

- 行为可确定性单测；两个引擎可各自演进/发布；数据可独立备份迁移；为「宠物独立成仓库」留零成本切口。

## 被否决的方案

- **全部写在前端扩展点**：行为无法确定性测试，其它宿主端要重写，社区无法贡献宠物包。
- **存储放 music core（旧草案）**：用户已否决——两个领域强耦合，迁移版本互相牵制，且拆不出去。
- **宠物做成 QuickJS 插件**：20 Hz 跨语言调用 + 渲染描述成本高；插件权限（网络/凭据）与画画不是一回事。
- **宠物单独一个 Tauri 窗口**：桌面上可行，但 Android 没有第二窗口；「盖在别的应用上」应走系统悬浮窗。

## 后果

- 代价：多一个 crate + 一个 SQLite 文件 + 迁移序列；宿主多一层 `Track → PlaybackHint` 转换；`pnpm verify` 多两道关卡。
- 风险：宠物包是**用户提供的外部数据**（大图/异常帧数/超长文案键）→ 已按上限校验；
  一旦允许脚本，安全模型整体改变，必须另开 ADR。
