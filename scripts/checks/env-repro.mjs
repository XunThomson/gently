import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { read, item } from './_lib.mjs';

export const id = 'env-repro';

const CONFIG_CANDIDATES = [
  '.cargo/config.toml',
  'Cargo.toml',
  'package.json',
  'pnpm-workspace.yaml',
  'vite.config.ts',
  'tsconfig.json',
  'electron-builder.yml',
];

/** 环境可复现：版本锁定、缺 .env.example、本机绝对路径入库。 */
export default async function check({ root, cfg }) {
  const items = [];
  // 没有运行时清单的项目（纯文档 / 规范仓库）不适用版本锁定
  const manifests = ['package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'pubspec.yaml'].filter((f) => existsSync(join(root, f)));
  if (manifests.length === 0) return [];

  const locks = (cfg.versionLockFiles || []).filter((f) => existsSync(join(root, f)));
  let hasPkgLock = false;
  const pkgPath = join(root, 'package.json');
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(read(pkgPath));
      hasPkgLock = Boolean(pkg.packageManager || (pkg.engines && Object.keys(pkg.engines).length));
    } catch {
      items.push(item('warn', 'env|pkg', 'package.json 无法解析'));
    }
  }
  if (locks.length === 0 && !hasPkgLock) {
    items.push(
      item('warn', 'env|lock', `缺版本锁定（其一）：${(cfg.versionLockFiles || []).join(' / ')}，或 package.json 的 engines/packageManager`),
    );
  }

  if (existsSync(join(root, '.env')) && !existsSync(join(root, '.env.example'))) {
    items.push(item('warn', 'env|example', '有 .env 但没有 .env.example（键名应入库，值不入库）'));
  }

  for (const rel of CONFIG_CANDIDATES) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    let text;
    try {
      text = read(abs);
    } catch {
      continue;
    }
    for (const m of text.matchAll(/[A-Za-z]:\\\\?[^\s"',;)]+/g)) {
      items.push(
        item('warn', `env|machine:${rel}`, `${rel}: 出现本机绝对路径 "${m[0].slice(0, 60)}"（本机配置不入库）`),
      );
      break;
    }
  }
  return items;
}
