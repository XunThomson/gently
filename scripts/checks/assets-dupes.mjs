import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { walk, matches, item, git, posix, repoToplevel, prefixOf } from './_lib.mjs';

export const id = 'assets-dupes';

const MAX_HASH_FILES = 5000;

function findNestedRepos(root, roots, exclude) {
  const hits = [];
  const visit = (abs, rel) => {
    if (matches(rel + '/', exclude)) return;
    let entries;
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === 'node_modules') continue;
      const childAbs = join(abs, e.name);
      const childRel = `${rel}/${e.name}`;
      if (e.name === '.git') hits.push(childRel);
      else if (e.isDirectory()) visit(childAbs, childRel);
    }
  };
  for (const r of roots) {
    if (matches(r + '/', exclude)) continue;
    visit(join(root, r), r);
  }
  return hits;
}

/** 资产：内容哈希重复只告警；第三方仓库与 .git 不得出现在静态目录（会进产物）。 */
export default async function check({ root, cfg }) {
  const items = [];
  const dupIgnore = cfg.assetDupIgnore || [];
  const files = walk(root, { exclude: cfg.exclude }).filter((f) => matches(f, cfg.assetGlobs || []));

  const hashable = files.filter((f) => !matches(f, dupIgnore));
  if (hashable.length > MAX_HASH_FILES) {
    items.push(item('warn', 'assets|skip', `资产文件 ${hashable.length} 个，超过 ${MAX_HASH_FILES} 上限，跳过哈希比对`));
  } else {
    const groups = new Map();
    for (const rel of hashable) {
      try {
        const h = createHash('sha256').update(readFileSync(join(root, rel))).digest('hex');
        if (!groups.has(h)) groups.set(h, []);
        groups.get(h).push(rel);
      } catch {
        /* 读不了就跳过 */
      }
    }
    for (const [h, group] of groups) {
      if (group.length < 2) continue;
      const shown = group.slice(0, 4).join('、');
      items.push(
        item(
          'warn',
          `assets|dup:${h.slice(0, 12)}`,
          `内容重复 ${group.length} 份：${shown}${group.length > 4 ? ' …' : ''}（决定 canonical 源，其余改为派生/删除）`,
        ),
      );
    }
  }

  for (const rel of findNestedRepos(root, cfg.publicRoots || [], cfg.exclude || [])) {
    items.push(
      item('error', `assets|nested-git:${rel}`, `${rel}: 静态目录里有嵌套仓库（含 .git），会被原样复制进产物（第三方内容隔离到 vendor/）`),
    );
  }

  // 静态目录里大量 markdown，通常是整仓拷贝
  const mdInPublic = walk(root, { exclude: cfg.exclude }).filter(
    (f) => (cfg.publicRoots || []).some((r) => f.startsWith(r + '/')) && f.endsWith('.md'),
  );
  if (mdInPublic.length > 20) {
    items.push(item('warn', 'assets|public-md', `静态目录下有 ${mdInPublic.length} 个 markdown：疑似整仓拷贝，确认是否属于产物`));
  }

  // 已入 git 的大文件只提示。git 输出是仓库根相对，root 可能是子目录。
  const toplevel = repoToplevel(root);
  if (toplevel) {
    const prefix = prefixOf(toplevel, root);
    const raw = git(root, ['-c', 'core.quotepath=off', 'ls-files', '-z', '--', '.']);
    if (raw) {
      for (let rel of raw.split('\0').filter(Boolean)) {
        rel = posix(rel);
        if (prefix && rel.startsWith(prefix)) rel = rel.slice(prefix.length);
        if (!matches(rel, cfg.assetGlobs || [])) continue;
        try {
          const size = statSync(join(root, rel)).size;
          if (size > cfg.fileSizeWarnBytes) {
            items.push(item('warn', `assets|big:${rel}`, `${rel}: ${(size / 1048576).toFixed(1)} MB 已入 git（评估 LFS 或移出）`));
          }
        } catch {
          /* 忽略 */
        }
      }
    }
  }
  return items;
}
