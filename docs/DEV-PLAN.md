---
status: active
kind: plan
last_verified: 2026-12-04
owner: gently
scope: 开发期页面（发现页 / 沉浸页）的范围、开关、验收与转正清单
tldr: `/hot`（发现，Three.js 黑胶舞台）与 `/immersion`（沉浸页，3D 系统窗口）仍在视觉/交互迭代，**不进生产版本**：由 `src/config/devPages.ts` 在构建期裁掉路由、菜单入口、歌词页入口与页面 chunk；本轮（R148）起把精力转到生态适配。转正前必须过本页的验收清单。
---

# 开发期页面计划（不进生产）

> 一句话：这两页现在是**开发样机**，不是交付功能。生产构建里它们不存在；不要为了截图方便把开关默认打开。

## 1. 范围与现状

| 页面 | 路由 | 现状 | 主要缺口 |
|---|---|---|---|
| 发现页 | `/hot` | Three.js 黑胶舞台（`components/vinyl`），只服务桌面 | 与沉浸页共用舞台，定位/信息密度仍在试；是否保留为独立页未定 |
| 沉浸页 | `/immersion` | 整页 3D 唱机 + 歌词 Billboard + 左下角 SAO 系统窗口（树形列表 / 传输四键 / 条件 Bloom） | 穿模（相册盒/唱臂/底座待逐件核）、写实度（材质贴图级）、功能项位置与命中区、打包版 Bloom 性能、窄屏与无障碍 |

两页的共享底座：`src/components/vinyl/VinylStage.tsx`、`overlay.ts`、`systemMenu.ts`。
**不要**把这两页的样式 / 3D 组件当成通用 UI 复用；除外的是 `components/vinyl` 内部的纯渲染能力。

## 2. 开关（唯一事实）

- 代码：`src/config/devPages.ts` 的 `devPagesEnabled`（`import.meta.env.DEV || VITE_DEV_PAGES === '1'`）。
- 默认：`pnpm dev` / `pnpm tauri dev` / `pnpm electron:dev` 开启；**`pnpm build` / 打包默认关闭**。
- 需要给评审打「带开发页的预览包」：`VITE_DEV_PAGES=1 pnpm build`，产物里才会有这两条路由。
- 关闭时：路由表不注册（`src/router/meta.tsx`）、侧边栏无「发现」、歌词页右上角无沉浸入口、页面 chunk 不产出（Rollup 常量折叠）。
- 冒烟守卫：`nav: 主菜单项数随开发期页面开关变化` 与 `开发期页面：只有 devPagesEnabled 才注册 /hot 与 /immersion`。

## 3. 转正验收清单（全部满足才可去掉开关）

1. **视觉**：逐件核穿模（相册盒 / 唱臂 / 底座 / 唱片 / 标签），写实度达到「材质有划痕/灰尘/各向异性高光」而非纯参数调整；浅色主题与自定义背景都可读。
2. **交互**：所有功能项有唯一、可发现、可命中的入口（含触屏 44px 命中区）；拖动不误触；键盘可完成开合/选择/返回；Esc 与系统返回一致。
3. **性能**：打包版（WebView2 / Electron / WebKit）实机 60fps 附近；无 WebGL 时自动降级且不黑屏；`prefers-reduced-motion` 下不晃。
4. **数据**：切歌、无封面、长歌词、空列表、搜索无结果、权限失败都有明确状态；不静默。
5. **文档**：ARCHITECTURE 的沉浸页章节、gotchas（3D/CORS/性能）、STATE 同步；截图证据进 `release/screenshots/`。
6. **依赖**：Three.js 只被这两页引用；转正前确认产物体积与启动开销可接受（当前生产构建不含该 chunk）。

## 4. 本轮边界（R148）

- **不开发**这两页（不改视觉、不改交互）；只维持开关与最小可运行。
- 精力放在生态适配：MusicFree / LX 源兼容、插件导入与运行链路。
- 如果为了排查生态问题必须打开页面，用 dev server 或 `VITE_DEV_PAGES=1 pnpm build`，**不要**修改 `devPagesEnabled` 默认值。
