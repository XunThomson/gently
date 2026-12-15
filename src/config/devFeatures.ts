/**
 * 开发内容生产隔离名单（R149）。
 *
 * 规则：**任何仍在开发/试用的功能必须先登记在这里**，生产构建默认全部关闭；
 * 只有显式打开（`pnpm dev` / `VITE_DEV_FEATURES=...`）才会进入产物。
 *
 * 为什么需要一份名单而不是散落的 `if`：
 * - 生产包曾经把「测试中的宠物」带了出去（用户实测），而发现时已经发版；
 * - 一个功能往往有路由、菜单、设置入口、窗口、chunk 五处开关，散着写必然漏；
 * - 登记后，`dev:check` / 冒烟测试可以机械检查「名单里的功能没有被默认打开」。
 *
 * 当前名单：
 * - `hot`       发现页（Three.js 黑胶舞台）
 * - `immersion` 沉浸页（整页 3D 唱机）
 * - `pet`       宠物 2.0（运行时 / 普通设置 / Pet Studio / 开发窗口）
 *
 * 打开方式：
 * - 开发服务器（`pnpm dev` / `tauri dev` / `electron:dev`）默认全开；
 * - 给评审打预览包：`VITE_DEV_FEATURES=hot,immersion,pet pnpm build`；
 * - 兼容旧开关：`VITE_DEV_PAGES=1` 等价于 hot+immersion；
 *   `VITE_DEV_PET=1` 或旧的 `VITE_DEV_FEATURES=petDev` 仍等价于 `pet`。
 */
export type DevFeatureId = 'hot' | 'immersion' | 'pet';

/** 全部登记项（生产环境**一个都不启用**）。 */
export const DEV_FEATURES: readonly DevFeatureId[] = ['hot', 'immersion', 'pet'];

/**
 * 发现页 / 沉浸页（旧名字保留，调用方不需要改）。
 *
 * `__GENTLY_DEV_PAGES__` 是构建期常量（`vite.config.ts` 注入）；生产构建为
 * 字面量 `false`，Rollup 因此把路由表里的条件分支与对应页面 chunk 一起摇掉。
 */
const devPagesBuild =
    typeof __GENTLY_DEV_PAGES__ !== 'undefined' ? __GENTLY_DEV_PAGES__ : false;

export const devPagesEnabled = import.meta.env.DEV || devPagesBuild;

/**
 * 宠物 2.0 是**开发态**功能：运行时、设置、Pet Studio、开发窗口共用同一道构建门。
 *
 * 旧代码用 `petProductEnabled` 表示产品能力；现在它与 `petDevToolsEnabled` 相同，
 * 生产构建为 `false`（`__GENTLY_DEV_PET__` 由 `vite.config.ts` 注入字面量），
 * 因此所有宠物动态导入 / 窗口入口 / chunk 都可以被 Rollup 摇掉。
 * 用户级 `ui.petEnabled` 仍只是开发态裡的开关，默认关闭。
 */
const devPetBuild = typeof __GENTLY_DEV_PET__ !== 'undefined' ? __GENTLY_DEV_PET__ : false;

export const petProductEnabled = import.meta.env.DEV || devPetBuild;

/** 宠物开发工具（Studio / 开发面板）与宠物运行时同属 `pet` 开发阶段。 */
export const petDevToolsEnabled = petProductEnabled;

/** 兼容旧调用。 */
export const petFeatureEnabled = petProductEnabled;

/** 这个开发内容是否允许出现在当前构建里（新条目在这里登记并接入构建常量）。 */
export function devFeatureEnabled(id: DevFeatureId): boolean {
    if (!DEV_FEATURES.includes(id)) return false;
    if (id === 'pet') return petProductEnabled;
    return devPagesEnabled;
}
