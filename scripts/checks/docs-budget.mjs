import { join } from 'node:path';
import { docsFiles, read, tokens, lines, matches, item } from './_lib.mjs';

export const id = 'docs-budget';

/** 类别上限来自配置，不来自文档自报；实测只用于判定超限。 */
export default async function check({ root, cfg }) {
  const items = [];
  const files = docsFiles(root, cfg);
  let total = 0;

  for (const rel of files) {
    const text = read(join(root, rel));
    const tk = tokens(text);
    const ln = lines(text);
    total += tk;
    const klass = (cfg.classes || []).find((c) => matches(rel, [c.glob]));
    if (!klass) {
      items.push(item('warn', `${rel}|unclassified`, `${rel}: 未归入任何文档类别（请补进 verify.config.json）`));
      continue;
    }
    if (klass.maxLines && ln > klass.maxLines) {
      items.push(item('error', `${rel}|lines|${ln}`, `${rel}: ${ln} 行 > ${klass.id} 上限 ${klass.maxLines} 行`));
    }
    if (klass.maxTokens && tk > klass.maxTokens) {
      items.push(item('error', `${rel}|tokens|${tk}`, `${rel}: ≈${tk} token > ${klass.id} 上限 ${klass.maxTokens}`));
    } else if (klass.maxTokens && tk > klass.maxTokens * 0.95) {
      items.push(item('warn', `${rel}|soft|${tk}`, `${rel}: ≈${tk} token 已达 ${klass.id} 上限的 95%（${klass.maxTokens}）`));
    }
  }

  if (cfg.totalMaxTokens && total > cfg.totalMaxTokens) {
    items.push(item('error', `total|tokens|${total}`, `全库 ≈${total} token > 总量上限 ${cfg.totalMaxTokens}（先压缩再写新文档）`));
  }
  return items;
}
