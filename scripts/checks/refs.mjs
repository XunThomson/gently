import { join } from 'node:path';
import { docsFiles, read, item } from './_lib.mjs';

export const id = 'refs';

/** 交叉引用 `文件.md §N` / 本文件 `§N` 必须可解析。key 含目标文件名，避免基线互相覆盖。 */
export default async function check({ root, cfg }) {
  const items = [];
  const files = docsFiles(root, cfg);
  const byName = new Map();
  for (const f of files) {
    const base = f.split('/').pop();
    if (!byName.has(base)) byName.set(base, f);
  }
  const sections = new Map();

  for (const rel of files) {
    const nums = new Set();
    for (const line of read(join(root, rel)).split(/\r?\n/)) {
      const m = /^#{2,6}\s+(\d+(?:\.\d+)?)[\s.．]/.exec(line);
      if (m) nums.add(m[1]);
    }
    sections.set(rel, nums);
  }

  for (const rel of files) {
    const text = read(join(root, rel));
    for (const m of text.matchAll(/(([A-Za-z0-9._-]+\.md)\s*)?§(\d+(?:\.\d+)?)/g)) {
      const targetName = m[2] || rel.split('/').pop();
      const section = m[3];
      const target = targetName === rel.split('/').pop() ? rel : byName.get(targetName);
      const key = `${rel}|ref:${targetName}#${section}`;
      if (!target) {
        items.push(item('error', key, `${rel}: §${section} 指向不存在的文件 ${targetName}`));
        continue;
      }
      if (!sections.get(target).has(section)) {
        items.push(item('error', key, `${rel}: ${targetName} 无 §${section}`));
      }
    }
  }
  return items;
}
