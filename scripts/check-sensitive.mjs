#!/usr/bin/env node
/**
 * 提交前安全检查（pre-commit）。
 *
 * 只读检查暂存区：不修改仓库，不打印疑似密钥/环境变量的值。
 * 拦截：
 *  - 真实 .env、私钥 / 证书、keystore、本地编辑器配置等敏感文件；
 *  - 常见令牌/私钥模式、当前环境变量中敏感键的真实值；
 *  - 暂存文件里的本机工作区路径、用户目录、主机名、网络地址；
 *  - 新增行里的本机盘符路径、用户主目录路径和当前用户名路径。
 * 安全示例（C:\path\to\...、C:\Users\user、/home/example 等）明确放行。
 *
 * 用法：node scripts/check-sensitive.mjs [--staged]
 * 由 .githooks/pre-commit 在 git commit 前自动调用。
 */
import {spawnSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const args = new Set(process.argv.slice(2));
if (args.has('--help') || args.has('-h')) {
    console.log('用法：node scripts/check-sensitive.mjs [--staged]');
    process.exit(0);
}
for (const arg of args) {
    if (arg !== '--staged') {
        console.error(`未知参数：${arg}\n用法：node scripts/check-sensitive.mjs [--staged]`);
        process.exit(2);
    }
}

const scriptRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let root = scriptRoot;
for (const cwd of [process.cwd(), scriptRoot]) {
    const rev = spawnSync('git', ['rev-parse', '--show-toplevel'], {cwd, encoding: 'utf8'});
    if (rev.status === 0) {
        root = rev.stdout.trim();
        break;
    }
}
if (!root || root === scriptRoot) {
    const check = spawnSync('git', ['rev-parse', '--show-toplevel'], {cwd: scriptRoot, encoding: 'utf8'});
    if (check.status !== 0) {
        console.error('安全检查需要 Git 仓库');
        process.exit(2);
    }
    root = check.stdout.trim();
}

function git(argv, options = {}) {
    return spawnSync('git', argv, {
        cwd: root,
        encoding: options.encoding ?? 'utf8',
        maxBuffer: options.maxBuffer ?? 64 * 1024 * 1024,
    });
}

function isExampleFile(rel) {
    const base = path.posix.basename(rel);
    return /\.(example|sample|template)$/i.test(base);
}

function deniedFilePath(rel) {
    const base = path.posix.basename(rel);
    if (base === '.env' || /^\.env\./i.test(base)) {
        if (!isExampleFile(rel)) return '真实 .env 文件（模板请命名为 .env.example）';
    }
    if (/\.(pem|key|p12|pfx|jks|keystore|local|secret)$/i.test(base)) {
        return '敏感密钥 / 证书 / 本地配置文件';
    }
    if (/^id_(rsa|dsa|ecdsa|ed25519)(\.|$)/i.test(base) || /^(key|keystore)\.properties$/i.test(base)) {
        return '私钥 / 签名配置';
    }
    if (rel.startsWith('.vscode/') && rel !== '.vscode/extensions.json') {
        return '本地编辑器配置（.vscode 仅允许提交 extensions.json）';
    }
    if (rel.startsWith('.idea/')) return '本地 IDE 配置';
    return '';
}

function placeholderValue(value) {
    const v = value.trim().toLowerCase();
    return (
        v.length < 8 ||
        /^(?:true|false|null|undefined|0|\d+)$/i.test(v) ||
        /(?:example|placeholder|change[-_]?me|dummy|sample|your[-_]?|fake|test[-_]?|xxx|\*\*\*)/i.test(v) ||
        /^[$<{%.]/.test(v) ||
        /process\.env|import\.meta\.env/.test(v)
    );
}

function placeholderSecretLine(value) {
    const v = value.trim().toLowerCase();
    return (
        v.length < 8 ||
        /^(?:true|false|null|undefined|0|\d+)$/i.test(v) ||
        /(?:example|placeholder|change[-_]?me|dummy|sample|your[-_]?|fake|xxx|\*\*\*)/i.test(v)
    );
}

function normalizePathForScan(text) {
    return text
        .replace(/\\r\\n|\\n|\\r/g, ' ')
        .replace(/\\\\/g, '/')
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/');
}

const identityValues = [];
function addIdentity(raw, kind) {
    if (!raw) return;
    const value = normalizePathForScan(raw).toLowerCase().replace(/\/+$/, '');
    if (value.length < 6) return;
    if (!identityValues.some((item) => item.value === value)) {
        identityValues.push({value, kind});
    }
}
addIdentity(root, '本机工作区路径');
addIdentity(path.dirname(root), '本机工作区路径');
addIdentity(os.homedir(), '本机用户目录');
addIdentity(os.hostname(), '本机主机名');
for (const key of ['USERPROFILE', 'HOME', 'COMPUTERNAME', 'HOSTNAME']) {
    const value = process.env[key];
    if (value) {
        addIdentity(value, /HOSTNAME|COMPUTERNAME/i.test(key) ? '本机主机名' : '本机用户目录');
    }
}
for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
        if (!entry.internal && entry.address) addIdentity(entry.address, '本机网络地址');
    }
}

const envSecretValues = [];
for (const [key, value] of Object.entries(process.env)) {
    if (!value || placeholderSecretLine(value)) continue;
    if (/(?:SECRET|TOKEN|PASSWORD|PASSWD|API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|CREDENTIAL|AUTH[_-]?KEY|SESSION[_-]?KEY)/i.test(key)) {
        envSecretValues.push({key, value});
    }
}

const secretPatterns = [
    ['私钥块', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/],
    ['AWS access key', /(?:AKIA|ASIA)[0-9A-Z]{16}/],
    ['GitHub token', /gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{20,}/],
    ['Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
    ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
    ['Stripe secret key', /sk_live_[0-9A-Za-z]{24,}/],
];

const envSecretAssignment = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*([^\s#;]+)/;

function isSecretKeyName(key) {
    return (
        /(?:^|_)(?:SECRET|TOKEN|PASSWORD|PASSWD|API[_-]?KEY|ACCESS[_-]?KEY|PRIVATE[_-]?KEY|CREDENTIAL|AUTH[_-]?KEY|SESSION[_-]?KEY)$/i.test(
            key,
        ) ||
        /^(?:secret|token|password|passwd|apiKey|accessKey|privateKey|accessToken|refreshToken|clientSecret|authToken|sessionKey)$/i.test(
            key,
        )
    );
}

const username = os.userInfo().username;
const genericUsernames = new Set(['user', 'admin', 'runner', 'root', 'dev', 'test', 'example', 'public', 'default']);
const usernamePath = username && !genericUsernames.has(username.toLowerCase())
    ? new RegExp(`[\\\\/]${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\\\/]`, 'i')
    : null;

const findings = [];
function report(rel, line, message) {
    findings.push({rel, line, message});
}

function safeDrivePath(pathPart) {
    return (
        /^path\/to(?![A-Za-z0-9_])/i.test(pathPart) ||
        /^Users\/(?:user|example|x)(?![A-Za-z0-9_])/i.test(pathPart) ||
        /^(?:Windows|Program Files(?: \(x86\))?|ProgramData|cygwin)(?:\/|$)/i.test(pathPart)
    );
}

function checkAddedLine(rel, line, text) {
    const normalized = normalizePathForScan(text);

    // Windows / drive absolute paths. JSON-escaped backslashes are normalized first,
    // so a path inside a string literal is still checked as a path.
    const drivePrefix = /([A-Za-z]):\//g;
    for (let match; (match = drivePrefix.exec(normalized)); ) {
        if (match.index > 0 && /[A-Za-z0-9_]/.test(normalized[match.index - 1])) continue;
        const after = normalized.slice(match.index + match[0].length);
        const pathPart = after.match(/^[^\s"'`<>|)\]]*/)?.[0] ?? '';
        if (!safeDrivePath(pathPart)) {
            report(rel, line, '新增内容包含本机绝对路径（数字盘符路径）');
            break;
        }
    }

    // POSIX user home directories. Windows drive forms are already covered by
    // the drive-path rule (and must not be double-reported here).
    const homePrefix = /\/(?:home|Users|root)\/([A-Za-z0-9._-]*)/gi;
    for (let m; (m = homePrefix.exec(normalized)); ) {
        if (m.index > 0 && /[A-Za-z0-9_.-]/.test(normalized[m.index - 1])) continue;
        if (
            m.index >= 2 &&
            normalized[m.index - 1] === ':' &&
            /[A-Za-z]/.test(normalized[m.index - 2])
        ) {
            continue;
        }
        const next = m[1];
        if (!['example', 'x', 'user'].includes(next.toLowerCase())) {
            report(rel, line, '新增内容包含本机用户目录路径');
            break;
        }
    }

    if (usernamePath && usernamePath.test(normalized)) {
        report(rel, line, '新增内容包含当前系统用户名的路径');
    }

    if (!isExampleFile(rel)) {
        const assignment = text.match(envSecretAssignment);
        if (
            assignment &&
            isSecretKeyName(assignment[1]) &&
            !placeholderValue(assignment[2])
        ) {
            report(rel, line, `新增内容疑似包含环境变量真值（${assignment[1]}）`);
        }

        const quoted = /\b([A-Za-z_][A-Za-z0-9_]*)\s*[:=]\s*(['"`])([^'"`\r\n]{12,})\2/g;
        for (const match of text.matchAll(quoted)) {
            if (!isSecretKeyName(match[1])) continue;
            if (placeholderValue(match[3])) continue;
            report(rel, line, `新增内容疑似包含硬编码凭据（${match[1]}）`);
            break;
        }
    }
}

function checkFullText(rel, text) {
    const lines = text.split(/\r?\n/);
    const normalizedText = normalizePathForScan(text).toLowerCase();

    for (const item of identityValues) {
        if (normalizedText.includes(item.value)) {
            report(rel, 0, `包含${item.kind}（值已隐藏；禁止提交本机信息）`);
            break;
        }
    }

    for (const item of envSecretValues) {
        if (text.includes(item.value)) {
            report(rel, 0, `包含环境变量 ${item.key} 的真值（值已隐藏）`);
        }
    }

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        for (const [label, pattern] of secretPatterns) {
            if (pattern.test(line)) {
                report(rel, i + 1, `疑似${label}`);
            }
        }
    }
}

function addedLines(rel) {
    const result = git(['diff', '--cached', '--no-color', '--unified=0', '--', rel]);
    if (result.status !== 0) return [];
    const lines = [];
    let nextLine = 0;
    for (const raw of result.stdout.split(/\r?\n/)) {
        if (raw.startsWith('@@')) {
            const plus = raw.match(/\+(\d+)(?:,\d+)?/);
            if (plus) nextLine = Number(plus[1]);
            continue;
        }
        if (raw.startsWith('+') && !raw.startsWith('+++')) {
            lines.push({line: nextLine, text: raw.slice(1)});
            nextLine += 1;
        } else if (raw.startsWith(' ')) {
            nextLine += 1;
        }
    }
    return lines;
}

const stagedFiles = git(['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'], {
    encoding: 'buffer',
});
if (stagedFiles.status !== 0) {
    console.error('安全检查失败：无法读取暂存区');
    process.exit(2);
}
const files = stagedFiles.stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean);

for (const rel of files) {
    const denied = deniedFilePath(rel);
    if (denied) report(rel, 0, `禁止提交：${denied}`);

    const shown = git(['show', `:${rel}`], {encoding: 'buffer'});
    if (shown.status !== 0 || !shown.stdout) continue;
    const buffer = shown.stdout;
    if (buffer.includes(0)) continue;
    const text = buffer.toString('utf8');

    // Current-machine paths / hostnames, environment values and token blocks
    // are checked across the full staged file; placeholder templates get the
    // same treatment (they must still not contain real tokens).
    checkFullText(rel, text);

    for (const {line, text: added} of addedLines(rel)) {
        checkAddedLine(rel, line, added);
    }
}

if (findings.length > 0) {
    process.stderr.write(`安全检查失败：发现 ${findings.length} 处敏感信息（staged）\n`);
    for (const item of findings.slice(0, 100)) {
        process.stderr.write(`  - ${item.rel}${item.line ? `:${item.line}` : ''}：${item.message}\n`);
    }
    if (findings.length > 100) {
        process.stderr.write(`  ... 还有 ${findings.length - 100} 处\n`);
    }
    process.stderr.write('请改成占位示例/占位凭据，或把本机配置移到仓库外；规则见 docs/CONVENTIONS.md §1 第 21 条。\n');
    process.exit(1);
}

process.stdout.write(`安全检查通过（staged，${files.length} 个文件）\n`);
