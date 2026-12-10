---
status: active
kind: plan
last_verified: 2026-12-08
owner: gently
scope: 开发内容（发现页 / 沉浸页 / 宠物）的生产隔离名单、开关、开发面板、独立启动、验收与转正清单
tldr: 所有开发内容登记在 `src/config/devFeatures.ts`：`hot`（发现页）、`immersion`（沉浸页）、`pet`（宠物系统）。生产构建默认全部关闭——路由、菜单、设置分组、窗口与 chunk 都不出现；R150 的宠物开发面板只在 debug 构建由宿主建窗，`pnpm pet:dev` 可只启动宠物。
---

# 开发内容生产隔离计划（不进生产）

> 一句话：名单里的功能都是**开发样机**，不是交付功能。生产构建里它们不存在；不要为了截图方便把开关默认打开。

## 0. 名单（唯一事实）

| id | 内容 | 生产隔离点 |
|---|---|---|
| `hot` | 发现页（Three.js 黑胶舞台） | 路由 / 侧栏 / chunk |
| `immersion` | 沉浸页（整页 3D 唱机） | 路由 / 歌词页入口 / chunk |
| `pet` | 宠物系统（pet-core / 独立窗口 / 控制面板） | 路由外的主窗口宿主、设置分组、Tauri/Electron 窗口、chunk |

- 新开发内容**必须先登记**到 `DEV_FEATURES`，再接入对应的构建常量（`__GENTLY_DEV_PAGES__` / `__GENTLY_DEV_PET__`）；
- 打开方式：`pnpm dev` 全开；预览包 `VITE_DEV_PAGES=1`（页面）或 `VITE_DEV_PET=1` / `VITE_DEV_FEATURES=pet`（宠物）；
- 只开发宠物时：`pnpm pet:dev`（Tauri，覆盖窗口表为 `pet` + `pet-panel`，无主窗口，见 [`pet.md`](pet.md) §7）；
- 生产构建（`pnpm build` / `pnpm tauri build`）不设置这些变量，名单内功能一律不进产物。
- **开发面板**（`pet-dev-panel`）只在 Tauri 的 debug 构建由宿主在 setup 阶段创建隐藏窗口
  （原生标题栏；显式带与 `tauri.conf.json` 各窗口相同的 `additionalBrowserArgs`，
  否则 WebView2 报 0x8007139F，见 G99）；前端只负责显示/聚焦。生产构建里建窗代码
  被 `cfg(debug_assertions)` 排除，前端入口被 `petFeatureEnabled` 摇掉。Electron 宿主暂不创建。

## 1. 范围与现状

| 页面 | 路由 | 现状 | 主要缺口 |
|---|---|---|---|
| 发现页 | `/hot` | Three.js 黑胶舞台（`components/vinyl`），只服务桌面 | 与沉浸页共用舞台，定位/信息密度仍在试；是否保留为独立页未定 |
| 沉浸页 | `/immersion` | 整页 3D 唱机 + 歌词 Billboard + 左下角 SAO 系统窗口（树形列表 / 传输四键 / 条件 Bloom） | 穿模（相册盒/唱臂/底座待逐件核）、写实度（材质贴图级）、功能项位置与命中区、打包版 Bloom 性能、窄屏与无障碍 |

两页的共享底座：`src/components/vinyl/VinylStage.tsx`、`overlay.ts`、`systemMenu.ts`。
**不要**把这两页的样式 / 3D 组件当成通用 UI 复用；除外的是 `components/vinyl` 内部的纯渲染能力。

## 2. 开关（唯一事实）

- 代码：`src/config/devFeatures.ts`；构建期常量为 `__GENTLY_DEV_PAGES__` / `__GENTLY_DEV_PET__`（由 `vite.config.ts` 注入）。
- 默认：`pnpm dev` / `pnpm tauri dev` / `pnpm electron:dev` 开启；**`pnpm build` / 打包默认关闭**。
- 预览包：`VITE_DEV_PAGES=1 pnpm build`（页面）或 `VITE_DEV_PET=1 pnpm build`（宠物），产物里才会有对应路由/窗口。
- 关闭时：路由表不注册（`src/router/meta.tsx`）、侧边栏无「发现」、歌词页无沉浸入口、设置页无宠物分组、宠物宿主/窗口懒加载被 Rollup 摇掉。
- 冒烟守卫：`nav: 主菜单项数随开发期页面开关变化` 与 `开发期页面：只有 devPagesEnabled 才注册 /hot 与 /immersion`；宠物额外由 `__GENTLY_DEV_PET__` 常量控制。

## 3. 转正验收清单（全部满足才可去掉开关）

1. **视觉**：逐件核穿模（相册盒 / 唱臂 / 底座 / 唱片 / 标签），写实度达到「材质有划痕/灰尘/各向异性高光」而非纯参数调整；浅色主题与自定义背景都可读。
2. **交互**：所有功能项有唯一、可发现、可命中的入口（含触屏 44px 命中区）；拖动不误触；键盘可完成开合/选择/返回；Esc 与系统返回一致。
3. **性能**：打包版（WebView2 / Electron / WebKit）实机 60fps 附近；无 WebGL 时自动降级且不黑屏；`prefers-reduced-motion` 下不晃。
4. **数据**：切歌、无封面、长歌词、空列表、搜索无结果、权限失败都有明确状态；不静默。
5. **文档**：ARCHITECTURE 的沉浸页章节、gotchas（3D/CORS/性能）、STATE 同步；截图证据进 `release/screenshots/`。
6. **依赖**：Three.js 只被这两页引用；转正前确认产物体积与启动开销可接受（当前生产构建不含该 chunk）。

## 4. 本轮边界（R150）

- 宠物系统**整体留在开发名单**：设置页保留启用开关、「打开控制面板」与「开发面板」。
- 控制面板按**普通窗口**工作：拖动标题栏、边框缩放、置顶/最小化/关闭、记忆位置尺寸；失焦不再自动收起。
- 开发面板只在 debug 构建可用：真实状态 / 养成数值 / 行为条件探测 / 重置新生宠物；
  生产包不创建该窗口，也不产出 `pet-dev-panel` chunk。
- `pnpm pet:dev` 只启动宠物与面板（Tauri，`src-tauri/tauri.pet.conf.json`），用于快速迭代。
- 页面（发现 / 沉浸）不改视觉与交互；只维持开关与最小可运行。
- 如果为了排查问题必须打开，用 dev server 或 `VITE_DEV_PAGES=1` / `VITE_DEV_PET=1 pnpm build`，**不要**修改默认值。
