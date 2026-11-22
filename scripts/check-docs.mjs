#!/usr/bin/env node
/**
 * 文档索引/链接/预算守卫。
 *
 *   node scripts/check-docs.mjs
 *
 * 检查项：
 *   - 条目元数据：ID 唯一、area 合法且与分册一致、triggers/source/last_verified 合规则、四段齐全；
 *   - 生成物：README / 分册目录 / AGENTS 高频段必须与 docs-index 的输出逐字节一致（防漂移）；
 *   - 链接：相对 Markdown 链接可达，`#gNN` 锚点能在目标分册找到；
 *   - 旧编号：`GOTCHAS §NN` 必须能映射到存在的 `GNN`，且 docs/GOTCHAS.md 只做跳转、不再堆正文；
 *   - 预算：README < 300、AGENTS 高频段 < 800、分册目录 < 1500 tokens。
 */
import fs from 'node:fs';
import path from 'node:path';
import {
    ROOT,
    README_PATH,
    AGENTS_PATH,
    loadModel,
    validateModel,
    renderExpected,
    estimateTokens,
    readBlock,
} from './docs-index.mjs';

const LEGACY_PATH = path.join(ROOT, 'docs', 'GOTCHAS.md');
const ROOT_README = path.join(ROOT, 'README.md');
const DOCS_DIR = path.join(ROOT, 'docs');
const DOCS_MAP = path.join(DOCS_DIR, 'README.md');

const DOC_STATUSES = new Set([
    'active',
    'reference',
    'historical',
    'draft',
    'accepted',
    'proposed',
    'superseded',
    'redirect',
]);
const DOC_KINDS = new Set([
    'index',
    'contract',
    'architecture',
    'state',
    'plan',
    'manual',
    'reference',
    'decision',
    'redirect',
]);

function read(file) {
    return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function stripCodeFences(text) {
    return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
}

function collectDocs(dir) {
    const files = [];
    for (const name of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, name.name);
        if (name.isDirectory()) files.push(...collectDocs(full));
        else if (name.isFile() && name.name.endsWith('.md')) files.push(full);
    }
    return files;
}

function checkLinks(model) {
    const errors = [];
    const volumeAnchors = new Map(
        model.volumes.map((volume) => [
            path.resolve(volume.path),
            new Set(volume.entries.filter((entry) => !entry.parseError).map((entry) => entry.id.toLowerCase())),
        ]),
    );

    const files = [
        AGENTS_PATH,
        ROOT_README,
        LEGACY_PATH,
        README_PATH,
        DOCS_MAP,
        path.join(DOCS_DIR, '_schema.md'),
        path.join(DOCS_DIR, 'STATE.md'),
        path.join(DOCS_DIR, 'archive', 'rounds', 'README.md'),
        path.join(DOCS_DIR, 'archive', 'rounds', 'R134-R145.md'),
        path.join(ROOT, 'docs', 'gotchas', '_schema.md'),
        ...model.volumes.map((volume) => volume.path),
    ].filter((file) => fs.existsSync(file));

    for (const file of files) {
        const text = stripCodeFences(read(file));
        const linkRe = /\[[^\]]*\]\(([^)\s]+)\)/g;
        for (const match of text.matchAll(linkRe)) {
            const rawTarget = match[1].replace(/^<|>$/g, '');
            if (/^(?:https?:|mailto:|tel:|data:)/i.test(rawTarget)) continue;
            const [filePart, fragment = ''] = rawTarget.split('#');
            const target = filePart ? path.resolve(path.dirname(file), decodeURIComponent(filePart)) : file;
            if (filePart && !fs.existsSync(target)) {
                errors.push(`${path.relative(ROOT, file)}: 链接目标不存在 ${rawTarget}`);
                continue;
            }
            if (fragment && /^g\d{2}$/i.test(fragment)) {
                const anchors = volumeAnchors.get(target);
                if (!anchors) {
                    errors.push(`${path.relative(ROOT, file)}: #${fragment} 指向的不是 gotcha 分册（${rawTarget}）`);
                } else if (!anchors.has(fragment.toLowerCase())) {
                    errors.push(`${path.relative(ROOT, file)}: 锚点不存在 ${rawTarget}`);
                }
            } else if (fragment && /^r\d{2,3}$/i.test(fragment)) {
                const targetText = read(target).toLowerCase();
                if (!targetText.includes(`id="${fragment.toLowerCase()}"`)) {
                    errors.push(`${path.relative(ROOT, file)}: 轮次锚点不存在 ${rawTarget}`);
                }
            }
        }
    }
    return errors;
}

function checkLegacyRefs(model) {
    const errors = [];
    const ids = new Set(model.entries.map((entry) => entry.id));
    const docs = collectDocs(path.join(ROOT, 'docs')).filter((file) => !file.includes(`${path.sep}gotchas${path.sep}`));
    const refRe = /GOTCHAS\s*§(\d{1,3})/g;
    for (const file of docs) {
        const rel = path.relative(ROOT, file);
        if (rel === path.join('docs', 'GOTCHAS.md')) continue;
        const text = stripCodeFences(read(file));
        for (const match of text.matchAll(refRe)) {
            const id = `G${String(Number(match[1])).padStart(2, '0')}`;
            if (!ids.has(id)) {
                errors.push(`${rel}: GOTCHAS §${match[1]} 对应的 ${id} 不存在（编号必须 1:1）`);
            }
        }
    }
    if (fs.existsSync(LEGACY_PATH)) {
        const lines = read(LEGACY_PATH).split('\n').length;
        if (lines > 30) {
            errors.push(`docs/GOTCHAS.md 有 ${lines} 行：旧文件只做跳转，不要再把正文写回来（应 < 30 行）`);
        }
    }
    return errors;
}

function parseDocFrontmatter(text) {
    if (!text.startsWith('---\n')) return {data: {}, body: text};
    const end = text.indexOf('\n---\n', 4);
    if (end === -1) return {data: {}, body: text};
    const data = {};
    for (const line of text.slice(4, end).split('\n')) {
        const match = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
        if (match) data[match[1]] = match[2].trim();
    }
    return {data, body: text.slice(end + 5)};
}

function listProjectDocs() {
    return collectDocs(DOCS_DIR).filter((file) => {
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        if (rel.startsWith('docs/archive/')) return false;
        if (rel.startsWith('docs/gotchas/')) return false;
        if (rel === 'docs/tmp.md') return false;
        return true;
    });
}

/**
 * 非归档文档的通用元数据 + 文档地图完整性。
 * gotchas 有自己更严格的 schema，不在这里重复检查。
 */
function checkProjectDocs() {
    const errors = [];
    const warnings = [];
    const docs = listProjectDocs();
    const sizes = [];
    const linked = new Set();

    if (fs.existsSync(DOCS_MAP)) {
        const mapText = stripCodeFences(read(DOCS_MAP));
        for (const match of mapText.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
            const raw = match[1].replace(/^<|>$/g, '');
            if (/^(?:https?:|mailto:|tel:|data:)/i.test(raw)) continue;
            const [filePart] = raw.split('#');
            if (filePart) linked.add(path.resolve(DOCS_DIR, decodeURIComponent(filePart)));
        }
    } else {
        errors.push('缺少 docs/README.md 文档地图');
    }

    for (const file of docs) {
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        const text = read(file);
        const {data} = parseDocFrontmatter(text);
        if (!text.startsWith('---\n')) {
            errors.push(`${rel}: 缺少 frontmatter（status/kind/last_verified/owner/scope/tldr）`);
            continue;
        }
        for (const field of ['status', 'kind', 'last_verified', 'owner', 'scope', 'tldr']) {
            if (!data[field]) errors.push(`${rel}: frontmatter 缺少 ${field}`);
        }
        if (data.status && !DOC_STATUSES.has(data.status)) {
            errors.push(`${rel}: status=${data.status} 不合法`);
        }
        if (data.kind && !DOC_KINDS.has(data.kind)) {
            errors.push(`${rel}: kind=${data.kind} 不合法`);
        }
        if (data.token_budget) {
            errors.push(`${rel}: 不要写 token_budget（旧值多为假预算；实际规模由 docs:check 打印）`);
        }
        if (data.last_verified) {
            const date = new Date(`${data.last_verified}T00:00:00Z`);
            if (!/^\d{4}-\d{2}-\d{2}$/.test(data.last_verified) || Number.isNaN(date.valueOf())) {
                errors.push(`${rel}: last_verified 不是合法日期`);
            } else if (date.valueOf() > Date.now()) {
                errors.push(`${rel}: last_verified 晚于今天`);
            } else if (Date.now() - date.valueOf() > 180 * 24 * 60 * 60 * 1000) {
                warnings.push(`${rel}: last_verified 已超过 180 天未确认（${data.last_verified}）`);
            }
        }
        if (file !== DOCS_MAP && !linked.has(path.resolve(file))) {
            errors.push(`${rel}: 没有出现在 docs/README.md 文档地图中`);
        }
        sizes.push({rel, tokens: estimateTokens(text)});
    }

    sizes.sort((a, b) => b.tokens - a.tokens);
    return {errors, warnings, docs, sizes};
}

/**
 * 真实错误日志 → 期望命中的条目。新 agent 只拿日志关键词检索时，期望 ID 必须在前 3。
 * 这些是验收样本，不是穷举；改 triggers 时不要把它们改坏。
 */
const RETRIEVAL_CASES = [
    ['Failed to setup app: 拒绝访问 (os error 5)', 'G77'],
    ['DEMUXER_ERROR_COULD_NOT_OPEN: FFmpegDemuxer: open context failed / MEDIA_ELEMENT_ERROR: Network error', 'G56'],
    ['Failed to fetch dynamically imported module: http://tauri.localhost/src/views/local/index.tsx', 'G74'],
    ['missing field text_key', 'G25'],
    ['Failed to write to output file: Access is denied', 'G76'],
    ['HwMedia::Play hbs_autoplay_ = 0 UpdatePlayState should_be_playing = 0', 'G70'],
];

function checkRetrieval(model) {
    const errors = [];
    for (const [query, expected] of RETRIEVAL_CASES) {
        const q = query.toLowerCase();
        const tokens = q.split(/[^a-z0-9_.:\-]+/).filter((token) => token.length >= 4);
        const ranked = model.entries
            .map((entry) => {
                const haystack = `${entry.title} ${entry.triggers.join(' ')}`.toLowerCase();
                let score = 0;
                for (const trigger of entry.triggers) {
                    if (trigger.length >= 2 && q.includes(trigger.toLowerCase())) score += 6;
                }
                for (const token of tokens) {
                    if (haystack.includes(token)) score += 2;
                }
                return {id: entry.id, score};
            })
            .filter((item) => item.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 3);
        if (!ranked.some((item) => item.id === expected)) {
            errors.push(
                `检索验收失败：${query.slice(0, 60)}… 期望 ${expected} 进前 3，实际 ${ranked.map((item) => item.id).join('/') || '无命中'}`,
            );
        }
    }
    return errors;
}

function main() {
    const model = loadModel();
    const {errors: modelErrors, warnings} = validateModel(model);
    const docsAudit = checkProjectDocs();
    for (const warning of [...warnings, ...docsAudit.warnings]) process.stderr.write(`warning: ${warning}\n`);

    const retrievalErrors = checkRetrieval(model);
    const errors = [
        ...modelErrors,
        ...checkLinks(model),
        ...checkLegacyRefs(model),
        ...retrievalErrors,
        ...docsAudit.errors,
    ];

    let expected = null;
    try {
        expected = renderExpected(model);
    } catch (error) {
        errors.push(`索引生成失败：${error.message}`);
    }

    if (expected) {
        let drift = 0;
        for (const [file, content] of expected) {
            const current = fs.existsSync(file) ? read(file) : '';
            if (current !== content) {
                drift += 1;
                errors.push(`${path.relative(ROOT, file)} 不是最新（跑 pnpm docs:index）`);
            }
        }
        if (drift === 0) {
            const readmeTokens = estimateTokens(expected.get(README_PATH) || '');
            const hotTokens = estimateTokens(readBlock(expected.get(AGENTS_PATH) || '', 'docs:hot'));
            process.stdout.write(
                `预算：README ${readmeTokens}/${model.config.budgets.readme} · ` +
                    `AGENTS 高频 ${hotTokens}/${model.config.budgets.agentsHot} · `,
            );
            const toc = model.volumes.map((volume) => {
                const tokens = estimateTokens(readBlock(expected.get(volume.path) || '', 'toc'));
                return `${volume.area} ${tokens}/${model.config.budgets.volumeToc}`;
            });
            process.stdout.write(`分册目录 ${toc.join(' / ')}\n`);
        }
    }

    const counts = new Map();
    for (const entry of model.entries) counts.set(entry.area, (counts.get(entry.area) || 0) + 1);
    process.stdout.write(
        `条目：${model.entries.length}（${[...counts.entries()].map(([area, n]) => `${area}=${n}`).join(' / ')}）\n`,
    );
    process.stdout.write(
        `检索验收：${RETRIEVAL_CASES.length - retrievalErrors.length}/${RETRIEVAL_CASES.length} 条真实日志命中前 3\n`,
    );
    process.stdout.write(
        `文档：${docsAudit.docs.length} 份；规模 Top5：${docsAudit.sizes
            .slice(0, 5)
            .map((item) => `${item.rel.replace('docs/', '')} ${item.tokens}`)
            .join(' / ')}\n`,
    );

    if (errors.length > 0) {
        for (const error of errors) process.stderr.write(`error: ${error}\n`);
        process.stderr.write(`\n文档检查失败：${errors.length} 个错误。\n`);
        process.exit(1);
    }
    process.stdout.write('文档检查通过 ✓\n');
}

main();
