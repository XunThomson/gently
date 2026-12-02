/**
 * 用 esbuild 打包 Electron 主进程与预加载脚本（都是 CJS）。
 *
 * 为什么不走 Vite：主进程是 Node 侧代码（`electron` 外部化、`node:*` 内置），
 * 与渲染层的浏览器构建是两套目标；esbuild 一条命令就够，也不需要额外插件。
 */

import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const electronBuildOptions = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: true,
    logLevel: 'info',
};

export async function buildElectron({watch = false} = {}) {
    const entries = [
        {entryPoints: [path.join(root, 'src-electron', 'main.ts')], outfile: path.join(root, 'dist-electron', 'main.cjs')},
        {
            entryPoints: [path.join(root, 'src-electron', 'preload.ts')],
            outfile: path.join(root, 'dist-electron', 'preload.cjs'),
        },
    ];
    if (!watch) {
        await Promise.all(entries.map((entry) => build({...electronBuildOptions, ...entry})));
        return null;
    }
    const {context} = await import('esbuild');
    const contexts = await Promise.all(entries.map((entry) => context({...electronBuildOptions, ...entry})));
    await Promise.all(contexts.map((ctx) => ctx.watch()));
    return contexts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await buildElectron();
}
