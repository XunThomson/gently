/**
 * 检查器共用工具。零依赖，Node >= 18。
 * 只读：不写文件、不启服务、不联网。
 */
import { readFileSync, readdirSync, statSync, openSync, closeSync, rmSync, existsSync } from 'node:fs';
import { join, relative, sep, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)); // scripts/checks
const scriptsDir = resolve(join(here, '..')); // scripts
const skillRoot = resolve(join(scriptsDir, '..')); // skill 根

export const posix = (p) => p.split(sep).join('/');

/** 简易 glob：** 任意层，* 层内任意，? 单字符。匹配相对 posix 路径。 */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if ('\\^$.|+()[]{}'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp('^' + re + '$');
}

export const matches = (rel, globs = []) => globs.some((g) => globToRegExp(g).test(rel));

export function walk(root, { exclude = [], maxFiles = 200000 } = {}) {
  const out = [];
  const skipDir = (rel) => matches(rel, exclude) || matches(rel + '/', exclude);
  const visit = (dirAbs, dirRel) => {
    if (out.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const rel = dirRel ? `${dirRel}/${e.name}` : e.name;
      const abs = join(dirAbs, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (skipDir(rel)) continue;
        visit(abs, rel);
      } else if (e.isFile()) {
        if (matches(rel, exclude)) continue;
        out.push(rel);
      }
    }
  };
  visit(root, '');
  return out.sort();
}

export const read = (abs) => readFileSync(abs, 'utf8');
export const lines = (text) => text.replace(/\r?\n$/, '').split(/\r?\n/).length;
/** 预算唯一口径：token ≈ 字符数 ÷ 1.6（中文为主）。换行先归一化，CRLF/LF 结果必须一致。 */
export const tokens = (text) => Math.ceil(text.replace(/\r\n/g, '\n').length / 1.6);

/** 元信息头：YAML frontmatter 或 HTML 注释，都接受（旧文件用注释）。 */
export function parseMeta(text) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const cm = /<!--([\s\S]*?)-->/.exec(text);
  // 两者都接受并合并：frontmatter 承载 name/description，注释承载 status 等（历史格式）。
  const fields = {};
  for (const body of [fm ? fm[1] : null, cm ? cm[1] : null]) {
    if (!body) continue;
    for (const line of body.split(/\r?\n/)) {
      const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
      if (m && !(m[1] in fields)) fields[m[1]] = m[2].trim();
    }
  }
  return Object.keys(fields).length ? fields : null;
}

/**
 * git 只读调用。失败返回 null（不是 git 仓库 / 无 git）。
 * 用临时文件而非管道捕获输出：沙箱会话里管道可能被拒绝，文件描述符不会。
 */
export function git(root, args) {
  const tmp = join(tmpdir(), `dsh-verify-${process.pid}-${Math.random().toString(36).slice(2)}.out`);
  let fd;
  try {
    fd = openSync(tmp, 'w');
    execFileSync('git', ['-C', root, ...args], {
      stdio: ['ignore', fd, 'ignore'],
      timeout: 30000,
      windowsHide: true,
    });
    return readFileSync(tmp, 'utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* 清理失败不影响结果 */
    }
  }
}

export const item = (level, key, msg) => ({ level, key, msg });

/**
 * 配置基线：skill 自检用 verify.config.json；项目用 verify.project.config.json 做基座。
 * 判据是"root 里有没有 SKILL.md"，而不是路径比较——装进项目后脚本位置会变。
 */
export function loadConfig(root, explicitPath) {
  const isSkill = existsSync(join(root, 'SKILL.md'));
  const basePath = join(scriptsDir, isSkill ? 'verify.config.json' : 'verify.project.config.json');
  let cfg = existsSync(basePath) ? JSON.parse(read(basePath)) : {};
  if (explicitPath && resolve(explicitPath) !== resolve(basePath) && existsSync(explicitPath)) {
    const own = JSON.parse(read(explicitPath));
    cfg = { ...cfg, ...own, profiles: { ...cfg.profiles, ...(own.profiles || {}) } };
  }
  return cfg;
}

export const sortItems = (items) =>
  items.sort((a, b) => (a.level === b.level ? a.key.localeCompare(b.key) : a.level === 'error' ? -1 : 1));

export const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 仓库根与 root 的路径前缀（root 可能是仓库子目录）。git 的输出是仓库根相对的。 */
export function repoToplevel(root) {
  const out = git(root, ['rev-parse', '--show-toplevel']);
  return out ? out.trim() : null;
}

export function prefixOf(toplevel, root) {
  if (!toplevel) return '';
  const rel = posix(relative(toplevel, root));
  return rel && rel !== '.' ? rel.replace(/\/$/, '') + '/' : '';
}

/**
 * git status 条目。要点：
 * - core.quotepath=off：中文/空格路径不转八进制；
 * - -z：按 NUL 切分，避免名字里有空格；
 * - rename/copy 的新路径在前，旧路径是紧跟的下一段；
 * - root 是仓库子目录时剥掉前缀。
 */
export function statusEntries(root, scope = '.') {
  const toplevel = repoToplevel(root);
  if (toplevel === null) return null;
  const raw = git(root, ['-c', 'core.quotepath=off', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', scope]);
  if (raw === null) return null;
  const prefix = prefixOf(toplevel, root);
  const tokens = raw.split('\0').filter((t) => t.length > 2);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const x = t[0];
    const y = t[1];
    let path = posix(t.slice(3));
    if (x === 'R' || x === 'C') i++; // 下一段是旧路径
    if (prefix && path.startsWith(prefix)) path = path.slice(prefix.length);
    out.push({ x, y, path });
  }
  return out;
}

export const relOf = (root, abs) => posix(relative(root, abs));

/**
 * 文档治理范围：索引文件所在目录 + 仓库根级 md。
 * 第三方目录（vendor/、public/ 下的别家仓库）不参与文档预算与索引检查——
 * 它们不由本项目维护，纳入只会制造噪声。
 */
export function docRoots(cfg) {
  if (Array.isArray(cfg.docRoots) && cfg.docRoots.length) return cfg.docRoots;
  const index = cfg.indexFile || '';
  return [index.includes('/') ? index.slice(0, index.lastIndexOf('/')) : '.'];
}

export function docsFiles(root, cfg) {
  const roots = docRoots(cfg);
  return walk(root, { exclude: cfg.exclude }).filter((rel) => {
    if (!rel.endsWith('.md')) return false;
    if (!rel.includes('/')) return true; // 根级 md 始终纳入
    return roots.some((r) => r === '.' || rel.startsWith(r + '/'));
  });
}
