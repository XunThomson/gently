import {ConfirmHost, register} from '..';

/**
 * 外壳内置贡献。
 *
 * 全局二次确认宿主以前直接写在 App 里；现在它是一个槽位 occupant：
 * App 只负责在根作用域里渲染 `shell.overlays`，具体挂什么由这里注册。
 */
export function registerShellContributions(): () => void {
    return register({name: 'shell.overlays', id: 'confirm-host'}, ConfirmHost);
}
