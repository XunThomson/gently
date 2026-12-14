#!/usr/bin/env node
/**
 * 启用仓库内的 .githooks（提交前安全检查）。
 * 由 `pnpm install` 的 prepare 生命周期与 `pnpm hooks:install` 调用。
 */
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inside = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], {
    cwd: root,
    encoding: 'utf8',
});
if (inside.status !== 0 || inside.stdout.trim() !== 'true') {
    console.log('非 Git 工作区，跳过 Git hooks 安装');
    process.exit(0);
}
if (!existsSync(path.join(root, '.githooks', 'pre-commit'))) {
    console.error('缺少 .githooks/pre-commit，无法启用提交前安全检查');
    process.exit(1);
}
const result = spawnSync('git', ['config', '--local', 'core.hooksPath', '.githooks'], {
    cwd: root,
    encoding: 'utf8',
});
if (result.status !== 0) {
    console.error(result.stderr.trim() || '设置 core.hooksPath 失败');
    process.exit(1);
}
console.log('已启用 .githooks/pre-commit（提交前会运行安全检查）');
