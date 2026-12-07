/**
 * 兼容入口：开发期页面的开关现在统一登记在 `config/devFeatures.ts`。
 *
 * 保留这个文件是因为路由 / 文档 / 冒烟测试都按 `devPagesEnabled` 引用；
 * 真正的名单与构建期判定只有一份（`devFeatures.ts`）。
 */
export {devPagesEnabled} from './devFeatures';
export {devPagesEnabled as default} from './devFeatures';
