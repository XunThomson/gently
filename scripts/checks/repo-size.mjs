import { join } from 'node:path';
import { readdirSync, statSync } from 'node:fs';
import { item } from './_lib.mjs';

export const id = 'repo-size';

const MAX_FILES = 300000;

function sizeOf(abs, budget) {
  let total = 0;
  let files = 0;
  const stack = [abs];
  while (stack.length && budget.left > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (budget.left <= 0) break;
      const p = join(cur, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) {
        try {
          total += statSync(p).size;
          files++;
          budget.left--;
        } catch {
          /* 忽略 */
        }
      }
    }
  }
  return { total, files };
}

/**
 * 体积只观测，不触发清理：缓存与派生产物归工具管（cargo clean / 构建脚本）。
 * 只有单文件过大与总量超阈值才告警。
 */
export default async function check({ root, cfg }) {
  const items = [];
  const budget = { left: MAX_FILES };
  let total = 0;
  const tops = [];

  for (const e of readdirSync(root, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const abs = join(root, e.name);
    if (e.isFile()) {
      try {
        const s = statSync(abs).size;
        total += s;
        if (s > cfg.fileSizeWarnBytes) {
          items.push(item('warn', `size|file:${e.name}`, `${e.name}: ${(s / 1048576).toFixed(1)} MB（单文件超过 ${(cfg.fileSizeWarnBytes / 1048576).toFixed(0)} MB）`));
        }
      } catch {
        /* 忽略 */
      }
      continue;
    }
    const r = sizeOf(abs, budget);
    total += r.total;
    tops.push({ name: e.name, total: r.total, files: r.files });
  }

  tops.sort((a, b) => b.total - a.total);
  for (const t of tops.slice(0, 6)) {
    items.push(item('info', `size|top:${t.name}`, `${t.name}: ${(t.total / 1048576).toFixed(1)} MB / ${t.files} 文件`));
  }
  if (budget.left <= 0) items.push(item('warn', 'size|cap', `目录扫描达 ${MAX_FILES} 文件上限，体积数字可能偏低`));
  if (total > cfg.repoSizeWarnBytes) {
    items.push(
      item('warn', 'size|repo', `工作区合计 ${(total / 1073741824).toFixed(2)} GB，超过 ${(cfg.repoSizeWarnBytes / 1073741824).toFixed(0)} GB：写进状态文件的体积观测，不自动清理`),
    );
  }
  return items;
}
