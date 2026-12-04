/**
 * 开发期页面开关（发现页 `/hot` 与沉浸页 `/immersion`）。
 *
 * 为什么需要：这两页目前在反复迭代 3D 视觉（写实度、穿模、交互位置），
 * 还没到能交付的质量线。它们**不进生产版本**——不发布路由、不出菜单入口、
 * 不在歌词页放入口，Rollup 也会因为条件分支被常量折叠而不产出对应 chunk。
 *
 * 打开方式：
 * - `pnpm dev` / `pnpm tauri dev` / `pnpm electron:dev`（Vite dev 自动开启）；
 * - 需要打一个「带开发页的预览包」时：`VITE_DEV_PAGES=1 pnpm build`。
 *
 * 结论：**生产构建默认 false**，不要为了截图方便把它改成 true。
 */
export const devPagesEnabled =
    import.meta.env.DEV || import.meta.env.VITE_DEV_PAGES === '1';

export default devPagesEnabled;
