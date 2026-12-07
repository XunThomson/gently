/**
 * 文件/目录选择器分支（R149）。
 *
 * 主分支默认走**系统目录对话框**（Windows Shell / Electron dialog）。
 * 自制的应用内选择器保留为 `VITE_CUSTOM_PICKER=1` 的代码分支：
 * - 无系统对话框的平台（Android / 浏览器降级）自动回退到它；
 * - 需要对照交互、或后续给系统对话框补「最近目录/新建文件夹」时启用。
 *
 * 不把自制选择器直接删掉：它是离线/跨平台兜底，也是本轮的对照实现。
 */
export const customPickerEnabled = import.meta.env.VITE_CUSTOM_PICKER === '1';
