import App from '../App';
import {register} from './slots';
import {registerShellContributions} from './contributions/shell';
import {registerTitlebarContributions} from './contributions/titlebar';
import {registerSettingsContributions} from './contributions/settings';
import {registerLegacyStorageDataDir} from './bridges/storage-data-dir';

let cleanup: (() => void) | null = null;

/**
 * 安装内置槽位树。
 *
 * 顺序是契约的一部分：root 先注册并声明子槽位，之后贡献才能注册到这些槽位。
 * 模块级只调用一次（`main.tsx`），重复调用幂等；HMR 时由 Vite dispose 清理旧注册。
 */
export function installBuiltinSlots(): void {
    if (cleanup) return;
    const disposers = [
        register(
            {
                name: 'root',
                children: ['shell.overlays', 'shell.titlebar.actions', 'settings.sections'],
            },
            App,
        ),
        registerShellContributions(),
        registerTitlebarContributions(),
        registerSettingsContributions(),
        registerLegacyStorageDataDir(),
    ];
    cleanup = () => {
        for (const dispose of disposers.reverse()) dispose();
        cleanup = null;
    };
}

export function uninstallBuiltinSlots(): void {
    cleanup?.();
}

if (import.meta.hot) {
    import.meta.hot.dispose(() => {
        uninstallBuiltinSlots();
    });
}
