---
status: active
kind: plan
last_verified: 2026-12-15
owner: gently
scope: 开发内容（发现页 / 沉浸页 / Pet 2.0）的生产隔离名单、开关、宿主窗口、开发者模式、验收与转正清单
tldr: 开发内容登记在 `src/config/devFeatures.ts`：`hot`（发现页）、`immersion`（沉浸页）、`pet`（Pet 2.0 运行时 / 设置 / Studio）。生产前端不注册入口/路由/设置、不产出 chunk；Tauri/Electron 宿主只在 debug/dev 创建宠物窗口。`developerMode` 是运行时设置开关，只控制诊断/日志展示，不是构建开关；生产默认关闭。`pnpm pet:dev` 可只启动宠物开发环境。
---

# 开发内容生产隔离计划（不进生产）

> 一句话：名单里的功能都是**开发样机**，不是交付功能；Pet 2.0 与其普通设置同属 `pet` 开发阶段，不再作为生产产品能力发布。

## 0. 名单（唯一事实）

| id | 内容 | 生产隔离点 |
|---|---|---|
| `hot` | 发现页（Three.js 黑胶舞台） | 路由 / 侧栏 / chunk |
| `immersion` | 沉浸页（整页 3D 唱机） | 路由 / 歌词页入口 / chunk |
| `pet` | Pet 2.0：宠物运行时 / 设置面板 / Studio / 开发入口 | 前端路由、设置、入口、chunk；Tauri/Electron 宠物窗口仅 debug/dev |

- Pet 开关：`petProductEnabled` / `petFeatureEnabled` 只在开发构建或显式 `VITE_DEV_PET` / `VITE_DEV_FEATURES=pet` 时打开；生产为 false。`ui.petEnabled` 是开发态内的用户开关，默认关闭。
- `developerMode`（运行时设置开关）：默认关闭，只控制设置页「开发者」分区与诊断日志展示；不恢复 `/hot`、`/immersion`、Pet 或开发窗口。
- 新开发内容**必须先登记**到 `DEV_FEATURES`，再接入构建常量（`__GENTLY_DEV_PAGES__` / `__GENTLY_DEV_PET__`）；
- 打开方式：`pnpm dev` 全开；预览包 `VITE_DEV_PAGES=1` 或 `VITE_DEV_PET=1` / `VITE_DEV_FEATURES=pet`（开发态前端）；
- 只开发宠物时：`pnpm pet:dev`（Tauri debug，覆盖窗口表为 `pet` + `pet-panel`，无主窗口，见 [`pet.md`](pet.md) §7）；
- 生产构建（`pnpm build` / `pnpm tauri build` / Electron 打包）不设置这些变量：宠物前端入口、设置与 chunk 不注册/不产出；Tauri 生产窗口表不含宠物窗口，Electron 生产也不创建宠物窗口。
- **开发面板**（`pet-dev-panel`）只在 Tauri 的 debug 构建由宿主在 setup 阶段创建隐藏窗口
  （原生标题栏；显式带与 `tauri.conf.json` 各窗口相同的 `additionalBrowserArgs`，
  否则 WebView2 报 0x8007139F，见 G99）；前端只负责显示/聚焦。生产构建里建窗代码
  被 `cfg(debug_assertions)` 排除，前端入口被 `pet` 摇掉。Electron 宿主仍暂不创建 Studio。

## 1. 范围与现状

| 页面 | 路由 | 现状 | 主要缺口 |
|---|---|---|---|
| 发现页 | `/hot` | Three.js 黑胶舞台（`components/vinyl`），只服务桌面 | 与沉浸页共用舞台，定位/信息密度仍在试；是否保留为独立页未定 |
| 沉浸页 | `/immersion` | 整页 3D 唱机 + 歌词 Billboard + 左下角 SAO 系统窗口（树形列表 / 传输四键 / 条件 Bloom） | 穿模（相册盒/唱臂/底座待逐件核）、写实度（材质贴图级）、功能项位置与命中区、打包版 Bloom 性能、窄屏与无障碍 |

两页的共享底座：`src/components/vinyl/VinylStage.tsx`、`overlay.ts`、`systemMenu.ts`。
**不要**把这两页的样式 / 3D 组件当成通用 UI 复用；除外的是 `components/vinyl` 内部的纯渲染能力。

## 2. 开关（唯一事实）

- 代码：`src/config/devFeatures.ts`；构建期常量为 `__GENTLY_DEV_PAGES__` / `__GENTLY_DEV_PET__`（由 `vite.config.ts` 注入）。
- 名单：`DEV_FEATURES = ['hot', 'immersion', 'pet']`；宠物 2.0 的运行时、设置与 Studio 共用 `pet` 门禁。
- 开关：`petProductEnabled` = `petFeatureEnabled` = `import.meta.env.DEV || __GENTLY_DEV_PET__`；`petDevToolsEnabled` 作为旧名别名保留。生产默认 false。
- 开发者模式：`ui.developerMode` 持久化在 store，默认 false；只影响开发者分区/诊断展示，不影响构建期名单。
- 默认：`pnpm dev` / `pnpm tauri dev` / `pnpm electron:dev` 开开发内容；**`pnpm build` / 打包关闭 pet 前端与 Studio**。
- 预览包：`VITE_DEV_PAGES=1 pnpm build`（页面）或 `VITE_DEV_PET=1 pnpm build`（宠物前端）；宠物窗口本身仍只在 debug/dev 宿主创建。
- 关闭开发功能时：对应路由/入口/懒加载 chunk 被 Rollup 摇掉；Tauri/Electron 生产不创建宠物窗口。
- 冒烟守卫：`nav: 主菜单项数随开发期页面开关变化`、`开发期页面：只有 devPagesEnabled 才注册 /hot 与 /immersion`、宠物开发名单/生产隔离、开发者模式默认关闭等用例。

## 3. 转正验收清单（全部满足才可去掉开关）

1. **视觉**：逐件核穿模（相册盒 / 唱臂 / 底座 / 唱片 / 标签），写实度达到「材质有划痕/灰尘/各向异性高光」而非纯参数调整；浅色主题与自定义背景都可读。
2. **交互**：所有功能项有唯一、可发现、可命中的入口（含触屏 44px 命中区）；拖动不误触；键盘可完成开合/选择/返回；Esc 与系统返回一致。
3. **性能**：打包版（WebView2 / Electron / WebKit）实机 60fps 附近；无 WebGL 时自动降级且不黑屏；`prefers-reduced-motion` 下不晃。
4. **数据**：切歌、无封面、长歌词、空列表、搜索无结果、权限失败都有明确状态；不静默。
5. **文档**：ARCHITECTURE 的沉浸页章节、gotchas（3D/CORS/性能）、STATE 同步；截图证据进 `release/screenshots/`。
6. **依赖**：Three.js 只被这两页引用；转正前确认产物体积与启动开销可接受（当前生产构建不含该 chunk）。

## 4. 本轮边界（2026-12-15）

- **Pet 2.0 收拢为开发态**：宠物运行时、`pet-panel` 普通设置、Studio 与开发入口统一走 `pet`；用户设置里的 `ui.petEnabled` 是开发态内部开关，默认关闭。`pet-panel` 只做配置，不读 growth、不调 interact/tick。
- **宿主窗口**：Tauri 生产 `tauri.conf.json` 不再包含 `pet` / `pet-panel`；debug 构建在 setup 阶段运行时创建（`pet:dev` 配置若已带窗口则跳过）。Electron 只在一个真正提供 dev server 的开发会话里创建宠物窗口。Tauri 的宠物鼠标轮询也只在 debug 构建安装。
- **残留**：`pet-core` 的 Cargo 依赖与宿主命令仍在二进制中；前端入口、设置、路由与窗口已隔离，二进制级代码剔除需要单独的 Cargo feature（后续）。
- **开发者模式**：`developerMode` 默认关闭；诊断/日志卡迁入「开发者」分区，关于卡不再承载调试内容。
- **页面（发现 / 沉浸）**：不改视觉与交互；只维持开关与最小可运行。
- 预览包若需要真实宠物窗口，用 `pnpm pet:dev` / dev 宿主，而不是 release 预览；不要修改默认值。
