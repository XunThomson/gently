import { join } from 'node:path';
import { read, matches, statusEntries, item } from './_lib.mjs';

export const id = 'handoff-ownership';

/**
 * 交接时每个未提交改动必须有归属与原因；不要求"工作区干净"。
 * mode=pre-commit 时只看不会被提交的部分（未暂存 + 未跟踪），不阻塞正常提交。
 */
export default async function check({ root, cfg, mode }) {
  const entries = statusEntries(root, cfg.gitScope && cfg.gitScope !== '.' ? cfg.gitScope : '.');
  if (entries === null) {
    return [item('warn', 'git|skip', 'git 不可用或不在仓库内，跳过归属检查（有 git 的环境才会生效）')];
  }

  const dirty = entries
    .filter((e) => !matches(e.path, cfg.exclude || []))
    .filter((e) => e.path !== cfg.indexFile && e.path !== cfg.handoffFile)
    .filter((e) => (mode === 'pre-commit' ? e.y !== ' ' : true));

  if (dirty.length === 0) return [];

  const handoffPath = join(root, cfg.handoffFile);
  let handoff = null;
  try {
    handoff = read(handoffPath);
  } catch {
    /* 没有 handoff */
  }

  if (handoff === null) {
    return [
      item(
        'error',
        'handoff|missing',
        `${dirty.length} 个未提交改动没有归属：缺 ${cfg.handoffFile}（逐条写路径 + 原因 + 期限，或提交/删除）`,
      ),
    ];
  }

  const items = [];
  for (const e of dirty) {
    if (!handoff.includes(e.path)) {
      items.push(
        item('error', `handoff|${e.path}`, `${e.path}: 未提交且未在 ${cfg.handoffFile} 登记归属（提交 / 登记 / 删除，三选一）`),
      );
    }
  }
  return items;
}
