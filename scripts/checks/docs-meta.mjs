import { join } from 'node:path';
import { docsFiles, read, parseMeta, tokens, lines, item } from './_lib.mjs';

export const id = 'docs-meta';

const REQUIRED = ['status', 'last_verified', 'owner', 'scope', 'tldr'];
const STALE_DAYS = 90;

export default async function check({ root, cfg }) {
  const items = [];
  const files = docsFiles(root, cfg);
  const exempt = cfg.metaExempt || [];
  const enforceLevels = Boolean(cfg.enforceHeadingLevels);

  for (const rel of files) {
    const text = read(join(root, rel));
    const base = rel.split('/').pop();
    if (exempt.includes(base)) continue;
    const meta = parseMeta(text);
    if (!meta) {
      items.push(item('error', `${rel}|meta`, `${rel}: 缺元信息头（frontmatter 或 <!-- -->）`));
      continue;
    }
    for (const key of REQUIRED) {
      if (!meta[key]) items.push(item('error', `${rel}|meta:${key}`, `${rel}: 元信息缺 ${key}`));
    }
    if (meta.status && !cfg.statusVocabulary.includes(meta.status)) {
      items.push(item('warn', `${rel}|status`, `${rel}: status "${meta.status}" 不在词表 ${cfg.statusVocabulary.join('/')}`));
    }
    const v = /^(\d{4})-(\d{2})-(\d{2})$/.exec(meta.last_verified || '');
    if (v) {
      const [, y, mo, d] = v.map(Number);
      const parsed = Date.parse(meta.last_verified);
      if (mo < 1 || mo > 12 || d < 1 || d > 31 || !Number.isFinite(parsed)) {
        items.push(item('error', `${rel}|date`, `${rel}: last_verified 不是合法日期（${meta.last_verified}）`));
      } else {
        const age = Math.floor((Date.now() - parsed) / 86400000);
        if (age > STALE_DAYS) items.push(item('warn', `${rel}|stale`, `${rel}: last_verified 已 ${age} 天未校验`));
      }
    } else if (meta.last_verified) {
      items.push(item('error', `${rel}|date`, `${rel}: last_verified 不是 YYYY-MM-DD`));
    }
    if (meta.token_budget) {
      const est = tokens(text);
      if (Number(meta.token_budget) < est) {
        items.push(item('error', `${rel}|budget`, `${rel}: token_budget ${meta.token_budget} < 实测≈${est}（低报）`));
      }
    }
    // 标题层级与编号一致是可选的强约定（本 skill 用它保证 § 引用可解析）；项目默认不启用
    if (enforceLevels) {
      for (const line of text.split(/\r?\n/)) {
        const m = /^(#{2,6})\s+(\d+(?:\.\d+)?)[\s.．]/.exec(line);
        if (!m) continue;
        const expected = 2 + (m[2].split('.').length - 1);
        if (m[1].length !== expected) {
          items.push(item('error', `${rel}|heading:${m[2]}`, `${rel}: "§${m[2]}" 用了 ${m[1].length} 级标题，应为 ${expected} 级`));
        }
      }
    }
    if (lines(text) === 0) items.push(item('error', `${rel}|empty`, `${rel}: 空文件`));
  }
  return items;
}
