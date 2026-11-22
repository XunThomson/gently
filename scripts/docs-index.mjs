#!/usr/bin/env node
/**
 * docs/gotchas 三层索引生成器。
 *
 *   L0  AGENTS.md          —— 加载协议 + 高频 10 条（`<!-- docs:hot:start -->` 段）
 *   L1  docs/gotchas/README.md —— 领域路由表 + 全局高频 3 条
 *   L2  docs/gotchas/<area>.md —— 顶部 | ID | 结论 | 触发词 | 目录
 *
 * 索引只从条目元数据生成；不要手改 README、分册目录或 AGENTS 高频段。
 *
 *   node scripts/docs-index.mjs           # 生成/更新
 *   node scripts/docs-index.mjs --check   # 只检查是否漂移（CI 用）
 *
 * 条目格式与字段规则见 docs/gotchas/_schema.md。
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GOTCHAS_DIR = path.join(ROOT, 'docs', 'gotchas');
export const README_PATH = path.join(GOTCHAS_DIR, 'README.md');
export const AGENTS_PATH = path.join(ROOT, 'AGENTS.md');
export const CONFIG_PATH = path.join(GOTCHAS_DIR, '_config.json');

const ANCHOR_RE = /^<a id="(g\d{2})"><\/a>\s*$/;
const HEADING_RE = /^## (G\d{2})\s+(.+?)\s*$/;
const META_START_RE = /^<!--\s*gotcha\s*$/;
const META_END_RE = /^-->\s*$/;
const ENTRIES_END_RE = /^<!--\s*entries:end\s*-->\s*$/;

/** 保守估算：CJK 一字一 token，其余 4 字符一 token。 */
export function estimateTokens(text) {
    const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
    const rest = text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, '').length;
    return cjk + Math.ceil(rest / 4);
}

function readText(file) {
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function splitList(value) {
    return (value || '')
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function parseFrontmatter(raw) {
    if (!raw.startsWith('---\n')) return {data: {}, body: raw};
    const end = raw.indexOf('\n---\n', 4);
    if (end === -1) return {data: {}, body: raw};
    const data = {};
    for (const line of raw.slice(4, end).split('\n')) {
        const match = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
        if (match) data[match[1]] = match[2].trim();
    }
    return {data, body: raw.slice(end + 5)};
}

function parseEntryMeta(lines, file, startLine) {
    const meta = {};
    for (const line of lines) {
        const match = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
        if (!match) continue;
        meta[match[1]] = match[2].trim();
    }
    return {
        area: meta.area || '',
        triggers: splitList(meta.triggers),
        platform: meta.platform || '',
        source: meta.source || '',
        lastVerified: meta.last_verified || '',
        startLine,
    };
}

function parseEntries(raw, file) {
    const lines = raw.split('\n');
    const entries = [];
    for (let i = 0; i < lines.length; i += 1) {
        const anchor = ANCHOR_RE.exec(lines[i]);
        if (!anchor) continue;
        const id = anchor[1].toUpperCase();

        let headingIndex = i + 1;
        while (headingIndex < lines.length && !lines[headingIndex].trim()) headingIndex += 1;
        const heading = HEADING_RE.exec(lines[headingIndex] || '');
        if (!heading || heading[1] !== id) {
            entries.push({
                id,
                file,
                line: i + 1,
                parseError: `锚点 ${lines[i].trim()} 后应紧跟 "## ${id} 标题"，实际是 ${JSON.stringify(lines[headingIndex] || '')}`,
            });
            continue;
        }

        let metaIndex = headingIndex + 1;
        while (metaIndex < lines.length && !lines[metaIndex].trim()) metaIndex += 1;
        if (!META_START_RE.test(lines[metaIndex] || '')) {
            entries.push({
                id,
                title: heading[2].trim(),
                file,
                line: i + 1,
                parseError: `G${id.slice(1)} 标题后缺少 <!-- gotcha 元数据块`,
            });
            continue;
        }

        const metaLines = [];
        metaIndex += 1;
        while (metaIndex < lines.length && !META_END_RE.test(lines[metaIndex])) {
            metaLines.push(lines[metaIndex]);
            metaIndex += 1;
        }
        if (metaIndex >= lines.length) {
            entries.push({
                id,
                title: heading[2].trim(),
                file,
                line: i + 1,
                parseError: `G${id.slice(1)} 的 <!-- gotcha 元数据块没有闭合 -->`,
            });
            continue;
        }

        let bodyEnd = lines.length;
        for (let k = metaIndex + 1; k < lines.length; k += 1) {
            if (ANCHOR_RE.test(lines[k]) || ENTRIES_END_RE.test(lines[k])) {
                bodyEnd = k;
                break;
            }
        }

        entries.push({
            id,
            number: Number(id.slice(1)),
            title: heading[2].trim(),
            file,
            line: i + 1,
            body: lines.slice(metaIndex + 1, bodyEnd).join('\n').trim(),
            ...parseEntryMeta(metaLines, file, i + 1),
        });
        i = bodyEnd - 1;
    }
    return entries;
}

export function loadModel() {
    const config = JSON.parse(readText(CONFIG_PATH));
    const areaOrder = config.areas;
    const volumeFiles = fs
        .readdirSync(GOTCHAS_DIR)
        .filter((name) => /^[a-z]+\.md$/.test(name))
        .filter((name) => !['README.md'].includes(name))
        .sort((a, b) => {
            const ai = areaOrder.indexOf(path.basename(a, '.md'));
            const bi = areaOrder.indexOf(path.basename(b, '.md'));
            return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
        });

    const volumes = volumeFiles.map((name) => {
        const file = path.join(GOTCHAS_DIR, name);
        const raw = readText(file);
        const {data, body} = parseFrontmatter(raw);
        const area = data.area || path.basename(name, '.md');
        return {
            file: name,
            path: file,
            area,
            title: data.title || area,
            when: data.when || '',
            keywords: splitList(data.keywords),
            lastVerified: data.last_verified || '',
            raw,
            body,
            entries: parseEntries(body, name),
        };
    });

    const [agentsRaw, readmeRaw] = [readText(AGENTS_PATH), readText(README_PATH)];
    const entries = volumes.flatMap((volume) =>
        volume.entries.map((entry) => ({...entry, volume: volume.area})),
    );

    return {config, areaOrder, volumes, entries, agentsRaw, readmeRaw};
}

export function replaceBlock(text, name, content) {
    const start = `<!-- ${name}:start -->`;
    const end = `<!-- ${name}:end -->`;
    const startAt = text.indexOf(start);
    const endAt = text.indexOf(end);
    if (startAt === -1 || endAt === -1 || endAt < startAt) {
        throw new Error(`缺少生成标记：${start} … ${end}`);
    }
    return `${text.slice(0, startAt + start.length)}\n${content.trim()}\n${text.slice(endAt)}`;
}

export function readBlock(text, name) {
    const start = `<!-- ${name}:start -->`;
    const end = `<!-- ${name}:end -->`;
    const startAt = text.indexOf(start);
    const endAt = text.indexOf(end);
    if (startAt === -1 || endAt === -1 || endAt < startAt) return '';
    return text.slice(startAt + start.length, endAt).trim();
}

function cell(value) {
    return String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function byNumber(a, b) {
    return (a.number ?? 0) - (b.number ?? 0);
}

export function renderToc(volume) {
    const rows = volume.entries
        .filter((entry) => !entry.parseError)
        .slice()
        .sort(byNumber)
        .map(
            (entry) =>
                `| [${entry.id}](#${entry.id.toLowerCase()}) | ${cell(entry.title)} | ${cell(
                    entry.triggers.slice(0, 4).join(', '),
                )} |`,
        );
    return [
        '> 本目录由 `node scripts/docs-index.mjs` 生成，勿手改。',
        '',
        '| ID | 结论 | 触发词 |',
        '|---|---|---|',
        ...rows,
    ].join('\n');
}

export function renderRoutes(model) {
    const rows = model.volumes.map(
        (volume) =>
            `| [${cell(volume.title)}](${volume.file}) | ${cell(volume.when)} | ${cell(
                volume.keywords.join(', '),
            )} |`,
    );
    return ['| 领域 | 什么时候读 | 关键词 |', '|---|---|---|', ...rows].join('\n');
}

function entryById(model, id) {
    return model.entries.find((entry) => entry.id === id);
}

export function renderReadmeHot(model) {
    return model.config.hotReadme
        .map((id) => {
            const entry = entryById(model, id);
            if (!entry) throw new Error(`_config.json 的 hotReadme 指向不存在的条目 ${id}`);
            return `- [${entry.id}](${entry.volume}.md#${entry.id.toLowerCase()}) ${entry.title}`;
        })
        .join('\n');
}

export function renderAgentsHot(model) {
    return model.config.hotAgents
        .map((id) => {
            const entry = entryById(model, id);
            if (!entry) throw new Error(`_config.json 的 hotAgents 指向不存在的条目 ${id}`);
            return `- [${entry.id}](docs/gotchas/${entry.volume}.md#${entry.id.toLowerCase()}) ${entry.title}`;
        })
        .join('\n');
}

export function renderExpected(model) {
    const files = new Map();
    for (const volume of model.volumes) {
        files.set(volume.path, replaceBlock(volume.raw, 'toc', renderToc(volume)));
    }
    files.set(
        README_PATH,
        replaceBlock(
            replaceBlock(model.readmeRaw, 'routes', renderRoutes(model)),
            'hot',
            renderReadmeHot(model),
        ),
    );
    files.set(AGENTS_PATH, replaceBlock(model.agentsRaw, 'docs:hot', renderAgentsHot(model)));
    return files;
}

export function validateModel(model, {budgets = true} = {}) {
    const errors = [];
    const warnings = [];
    const config = model.config;
    const allowedAreas = new Set(config.areas);
    const ids = new Map();

    for (const volume of model.volumes) {
        if (!allowedAreas.has(volume.area)) {
            errors.push(`${volume.file}: area=${volume.area} 不在 ${[...allowedAreas].join('/')} 中`);
        }
        if (volume.file !== `${volume.area}.md`) {
            errors.push(`${volume.file}: 文件名必须与 frontmatter area 一致（${volume.area}.md）`);
        }
        for (const field of ['title', 'when', 'last_verified']) {
            const value = field === 'last_verified' ? volume.lastVerified : volume[field === 'title' ? 'title' : 'when'];
            if (!value) errors.push(`${volume.file}: frontmatter 缺少 ${field}`);
        }
        if (volume.keywords.length < 3) errors.push(`${volume.file}: frontmatter keywords 至少 3 个`);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(volume.lastVerified)) {
            errors.push(`${volume.file}: last_verified 必须是 YYYY-MM-DD`);
        } else {
            const date = new Date(`${volume.lastVerified}T00:00:00Z`);
            if (Number.isNaN(date.valueOf()) || date.valueOf() > Date.now()) {
                errors.push(`${volume.file}: last_verified ${volume.lastVerified} 不是合法日期或晚于今天`);
            }
        }
        for (const entry of volume.entries) {
            if (entry.parseError) {
                errors.push(`${volume.file}:${entry.line} ${entry.parseError}`);
                continue;
            }
            if (ids.has(entry.id)) {
                errors.push(`${entry.id} 重复：${ids.get(entry.id).file} 与 ${entry.file}`);
            } else {
                ids.set(entry.id, entry);
            }
            if (entry.area !== volume.area) {
                errors.push(`${entry.id}: area=${entry.area} 与分册 ${volume.area} 不一致`);
            }
            if (!allowedAreas.has(entry.area)) {
                errors.push(`${entry.id}: area=${entry.area} 不合法`);
            }
            if (entry.triggers.length < 3) {
                errors.push(`${entry.id}: triggers 至少 3 个（当前 ${entry.triggers.length}）`);
            }
            if (entry.triggers.length > 8) {
                warnings.push(`${entry.id}: triggers 超过 8 个，分册目录会变长`);
            }
            if (new Set(entry.triggers).size !== entry.triggers.length) {
                errors.push(`${entry.id}: triggers 有重复项`);
            }
            const allowedPlatforms = ['all', 'desktop', 'windows', 'android', 'tauri', 'mobile'];
            if (!allowedPlatforms.includes(entry.platform)) {
                errors.push(`${entry.id}: platform=${entry.platform} 不合法`);
            }
            if (!/^R\d{2,3}(\/R\d{2,3})*$/.test(entry.source)) {
                errors.push(`${entry.id}: source=${entry.source} 必须形如 R70 或 R81/R82`);
            }
            if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.lastVerified)) {
                errors.push(`${entry.id}: last_verified 必须是 YYYY-MM-DD`);
            } else {
                const date = new Date(`${entry.lastVerified}T00:00:00Z`);
                if (Number.isNaN(date.valueOf())) {
                    errors.push(`${entry.id}: last_verified 不是合法日期`);
                } else if (date.valueOf() > Date.now()) {
                    errors.push(`${entry.id}: last_verified ${entry.lastVerified} 晚于今天`);
                } else if (Date.now() - date.valueOf() > 180 * 24 * 60 * 60 * 1000) {
                    warnings.push(`${entry.id}: last_verified 已超过 180 天未确认（${entry.lastVerified}）`);
                }
            }
            for (const [label, pattern] of [
                ['现象', /^-\s*现象[：:]/m],
                ['根因', /^-\s*根因[：:]/m],
                ['规避', /^-\s*规避[：:]/m],
                ['验证', /^-\s*验证[：:]/m],
            ]) {
                if (!pattern.test(entry.body)) {
                    errors.push(`${entry.id}: 正文缺少「${label}」段`);
                }
            }
            if (/^##\s+/m.test(entry.body)) {
                errors.push(`${entry.id}: 正文不应再有二级标题（长过程请放 archive）`);
            }
        }
    }

    const numbers = [...ids.values()].map((entry) => entry.number).sort((a, b) => a - b);
    for (let i = 1; i < numbers.length; i += 1) {
        if (numbers[i] === numbers[i - 1]) {
            errors.push(`ID 编号重复：G${String(numbers[i]).padStart(2, '0')}`);
        }
    }
    if (numbers.length > 0) {
        const missing = [];
        for (let n = 1; n <= numbers[numbers.length - 1]; n += 1) {
            if (!numbers.includes(n)) missing.push(`G${String(n).padStart(2, '0')}`);
        }
        if (missing.length > 0) warnings.push(`ID 编号不连续（允许，但确认是有意退役）：${missing.join(', ')}`);
    }

    for (const key of ['hotAgents', 'hotReadme']) {
        const list = config[key] || [];
        if (!Array.isArray(list) || list.length === 0) {
            errors.push(`_config.json: ${key} 必须是非空数组`);
            continue;
        }
        for (const id of list) {
            if (!ids.has(id)) errors.push(`_config.json: ${key} 指向不存在的条目 ${id}`);
        }
    }

    if (budgets) {
        let expected;
        try {
            expected = renderExpected(model);
        } catch (error) {
            errors.push(error.message);
            return {errors, warnings};
        }
        const readme = expected.get(README_PATH) || '';
        const readmeTokens = estimateTokens(readme);
        if (readmeTokens >= model.config.budgets.readme) {
            errors.push(
                `README 预算超限：${readmeTokens} tokens ≥ ${model.config.budgets.readme}（只做路由，不列全文）`,
            );
        }
        const agentsHot = readBlock(expected.get(AGENTS_PATH) || '', 'docs:hot');
        const agentsTokens = estimateTokens(agentsHot);
        if (agentsTokens >= model.config.budgets.agentsHot) {
            errors.push(
                `AGENTS 高频段预算超限：${agentsTokens} tokens ≥ ${model.config.budgets.agentsHot}`,
            );
        }
        for (const volume of model.volumes) {
            const toc = readBlock(expected.get(volume.path) || '', 'toc');
            const tokens = estimateTokens(toc);
            if (tokens >= model.config.budgets.volumeToc) {
                errors.push(
                    `${volume.file} 目录预算超限：${tokens} tokens ≥ ${model.config.budgets.volumeToc}`,
                );
            }
        }
    }

    return {errors, warnings};
}

function applyWrites(expected) {
    let changed = 0;
    for (const [file, content] of expected) {
        const current = fs.existsSync(file) ? readText(file) : '';
        if (current !== content) {
            try {
                fs.writeFileSync(file, content, 'utf8');
            } catch (error) {
                if (error.code === 'EPERM' || error.code === 'EACCES') {
                    throw new Error(
                        `无法写入 ${path.relative(ROOT, file)}（${error.code}）：当前会话禁止子进程写工作区；请在普通终端运行 pnpm docs:index。`,
                    );
                }
                throw error;
            }
            changed += 1;
            process.stdout.write(`更新 ${path.relative(ROOT, file)}\n`);
        }
    }
    return changed;
}

function main() {
    const checkOnly = process.argv.includes('--check');
    const model = loadModel();
    const {errors, warnings} = validateModel(model);
    for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`);
    if (errors.length > 0) {
        for (const error of errors) process.stderr.write(`error: ${error}\n`);
        process.stderr.write(`\n索引未生成：先修 ${errors.length} 个错误（格式见 docs/gotchas/_schema.md）。\n`);
        process.exit(1);
    }

    const expected = renderExpected(model);
    let drift = 0;
    for (const [file, content] of expected) {
        const current = fs.existsSync(file) ? readText(file) : '';
        if (current !== content) drift += 1;
    }

    if (checkOnly) {
        if (drift > 0) {
            for (const [file, content] of expected) {
                const current = fs.existsSync(file) ? readText(file) : '';
                if (current !== content) process.stderr.write(`漂移：${path.relative(ROOT, file)}\n`);
            }
            process.stderr.write(`\n有 ${drift} 个生成文件不是最新；跑 \`pnpm docs:index\`。\n`);
            process.exit(1);
        }
        process.stdout.write('索引已是最新 ✓\n');
        return;
    }

    const changed = applyWrites(expected);
    const counts = model.volumes.map((volume) => `${volume.area}=${volume.entries.length}`).join(' / ');
    process.stdout.write(`\n条目 ${model.entries.length} 条（${counts}）；${changed} 个文件更新。\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
    try {
        main();
    } catch (error) {
        process.stderr.write(`docs:index 失败：${error.message}\n`);
        process.exit(1);
    }
}
