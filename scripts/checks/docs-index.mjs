import { join, dirname, relative } from 'node:path';
import { existsSync } from 'node:fs';
import { docsFiles, read, walk, matches, posix, escapeRegExp, item } from './_lib.mjs';

export const id = 'docs-index';

/** 索引链：注册检查认多份索引（AGENTS.md、docs/README.md、分册 README）。 */
function indexFiles(root, cfg) {
  const explicit = cfg.indexFiles && cfg.indexFiles.length ? cfg.indexFiles : [cfg.indexFile];
  const out = new Set(explicit.filter((f) => f && existsSync(join(root, f))));
  for (const g of cfg.indexGlobs || []) {
    for (const rel of walk(root, { exclude: cfg.exclude })) if (matches(rel, [g])) out.add(rel);
  }
  return [...out];
}

export default async function check({ root, cfg }) {
  const items = [];
  const docs = docsFiles(root, cfg);
  const indexes = indexFiles(root, cfg);
  if (indexes.length === 0) return [item('error', 'index|missing', `找不到索引文件（indexFile=${cfg.indexFile}）`)];

  const pathSet = new Set();
  const baseCount = new Map();
  for (const d of docs) {
    const b = d.split('/').pop();
    baseCount.set(b, (baseCount.get(b) || 0) + 1);
  }
  const baseSet = new Set();
  let handCount = false;

  for (const idx of indexes) {
    const text = read(join(root, idx));
    for (const m of text.matchAll(/\[[^\]]*\]\(([^)\s]+\.md)\)|`([^`\s]+\.md)`/g)) {
      const target = m[1] || m[2];
      if (target.startsWith('http')) continue;
      const clean = target.replace(/^\.\//, '');
      if (clean.includes('/')) {
        const rel = posix(relative(root, join(root, dirname(idx), clean)));
        if (existsSync(join(root, rel))) pathSet.add(rel);
        else items.push(item('error', `${idx}|dead:${clean}`, `${idx}: 索引指向不存在的 ${clean}`));
      } else {
        baseSet.add(clean);
      }
    }
    if (/(共|截至)\s*\d+\s*(条|项|个)/.test(text) && !/生成|generated|由脚本/.test(text)) handCount = true;
  }

  const ambiguous = new Set();
  for (const rel of docs) {
    if (indexes.includes(rel)) continue;
    const base = rel.split('/').pop();
    if (pathSet.has(rel)) continue;
    if (baseSet.has(base)) {
      if ((baseCount.get(base) || 0) > 1) ambiguous.add(base);
      else continue;
    }
    if (ambiguous.has(base)) {
      items.push(item('warn', `${rel}|ambiguous`, `${rel}: 同名文件在多处存在，只在索引里写了文件名，无法判定指向哪个`));
      continue;
    }
    if (cfg.ignoreUnregistered.includes(rel) || cfg.ignoreUnregistered.includes(base)) continue;
    items.push(item('error', `${rel}|unregistered`, `${rel}: 未在任何索引中注册（未注册视为不存在）`));
  }

  // 聚合数字必须由生成脚本产出并标注；手写即漂移
  if (handCount) items.push(item('warn', 'index|hand-count', '索引里出现手写的聚合数字，应由生成脚本产出或删除'));
  return items;
}
