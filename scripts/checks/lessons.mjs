import { join } from 'node:path';
import { walk, read, matches, item } from './_lib.mjs';

export const id = 'lessons';

const ALLOWED = ['test:', 'script:', 'hook:', 'none:'];
const NONE_MAX_DAYS = 180;
const MAX_ENTRIES = 200;

function splitEntries(text) {
  const marks = [];
  const re = /^#{2,4}\s+(.+)$/gm;
  let m;
  while ((m = re.exec(text))) marks.push({ title: m[1].trim(), start: m.index });
  return marks.map((mark, i) => ({
    title: mark.title,
    body: text.slice(mark.start, i + 1 < marks.length ? marks[i + 1].start : text.length),
  }));
}

const bigrams = (s) => {
  const clean = s.replace(/[\s\p{P}\p{S}]/gu, '');
  const set = new Set();
  for (let i = 0; i < clean.length - 1; i++) set.add(clean.slice(i, i + 2));
  return set;
};
const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
};

/** 每条教训必须带 check: 字段（禁 manual），并可检测同类重复。 */
export default async function check({ root, cfg }) {
  const items = [];
  const files = walk(root, { exclude: cfg.exclude }).filter((f) => {
    if (!matches(f, cfg.lessonsGlobs || [])) return false;
    const base = f.split('/').pop();
    // 结构说明文件不是教训条目：_schema.md / README.md
    return !base.startsWith('_') && base !== 'README.md';
  });
  if (files.length === 0) return [];

  const all = [];
  for (const rel of files) {
    for (const e of splitEntries(read(join(root, rel)))) all.push({ rel, ...e });
  }
  if (all.length > MAX_ENTRIES) {
    items.push(item('warn', 'lessons|cap', `教训条目 ${all.length} 条，超过 ${MAX_ENTRIES}：先合并重复并升级为规则`));
  }

  for (const e of all) {
    const key = `${e.rel}|${e.title.slice(0, 30)}`;
    const m = /^- check:\s*(\S+)/m.exec(e.body);
    if (!m) {
      items.push(item('error', `lessons|no-check:${key}`, `${e.rel}「${e.title.slice(0, 40)}」缺 check: 字段（见 assets/lesson-card.md）`));
      continue;
    }
    const value = m[1];
    if (value.startsWith('manual:')) {
      items.push(item('error', `lessons|manual:${key}`, `${e.rel}「${e.title.slice(0, 40)}」用了 manual:，请改为评审清单条目或可执行检查`));
      continue;
    }
    if (!ALLOWED.some((p) => value.startsWith(p))) {
      items.push(item('error', `lessons|bad:${key}`, `${e.rel}「${e.title.slice(0, 40)}」check 取值 "${value}" 非法（只允许 test/script/hook/none）`));
      continue;
    }
    if (value.startsWith('none:')) {
      const d = /(\d{4}-\d{2}-\d{2})/.exec(e.body);
      if (!d) items.push(item('error', `lessons|none-date:${key}`, `${e.rel}「${e.title.slice(0, 40)}」none: 缺复核日期`));
      else {
        const age = Math.floor((Date.now() - Date.parse(d[1])) / 86400000);
        if (age > NONE_MAX_DAYS) {
          items.push(item('warn', `lessons|none-stale:${key}`, `${e.rel}「${e.title.slice(0, 40)}」none: 复核日期已过 ${age} 天`));
        }
      }
    }
  }

  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const s = jaccard(bigrams(all[i].title), bigrams(all[j].title));
      if (s >= 0.6) {
        items.push(
          item('warn', `lessons|dup:${all[i].title.slice(0, 20)}|${all[j].title.slice(0, 20)}`, `同类教训疑似重复（相似度 ${s.toFixed(2)}）：${all[i].title.slice(0, 40)} / ${all[j].title.slice(0, 40)}`),
        );
      }
    }
  }
  return items;
}
