#!/usr/bin/env node
/**
 * 唯一的检查入口（workflow）：选 check → 顺序执行 → 汇总 → 退出码。
 * 不实现任何检查逻辑；每个 check 在 scripts/checks/ 下，一个文件判一件事。
 *
 * 用法：
 *   node scripts/verify.mjs                        # 校验 skill 自身（default profile）
 *   node scripts/verify.mjs --root <dir>           # 校验别的项目
 *   node scripts/verify.mjs --only docs-budget,docs-index
 *   node scripts/verify.mjs --profile fast --mode pre-commit
 *   node scripts/verify.mjs --config <file>
 *   node scripts/verify.mjs --baseline <file> [--update-baseline]
 *   node scripts/verify.mjs --json | --json-out <file> | --verbose
 *
 * 退出码：0 通过（可有 warn）｜1 有 error 或相对基线有新增 error｜2 用法错误。
 * 只读：不写仓库、不启服务、不联网（--update-baseline / --json-out 除外）。
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { loadConfig } from './checks/_lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const USAGE =
  '用法：node scripts/verify.mjs [--root DIR] [--only a,b] [--profile default|fast|project] [--mode handoff|pre-commit] [--config FILE] [--baseline FILE] [--update-baseline] [--json] [--json-out FILE] [--verbose]';

function die(msg) {
  console.error(`${msg}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const out = { root: null, only: null, profile: 'default', mode: 'handoff', json: false, jsonOut: null, verbose: false, baseline: null, update: false, config: null };
  const need = (i, flag) => {
    if (i >= argv.length || argv[i].startsWith('--')) die(`${flag} 缺少取值`);
    return argv[i];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') out.root = need(++i, a);
    else if (a === '--only') out.only = need(++i, a).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--profile') out.profile = need(++i, a);
    else if (a === '--mode') out.mode = need(++i, a);
    else if (a === '--config') out.config = need(++i, a);
    else if (a === '--baseline') out.baseline = need(++i, a);
    else if (a === '--json-out') out.jsonOut = need(++i, a);
    else if (a === '--update-baseline') out.update = true;
    else if (a === '--json') out.json = true;
    else if (a === '--verbose') out.verbose = true;
    else if (a === '--help' || a === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else die(`未知参数：${a}`);
  }
  if (!['handoff', 'pre-commit'].includes(out.mode)) die(`--mode 只能是 handoff 或 pre-commit`);
  if (out.update && !out.baseline) die('--update-baseline 需要同时给 --baseline');
  return out;
}

const args = parseArgs(process.argv.slice(2));
const root = resolve(args.root || join(here, '..'));
if (!existsSync(root) || !statSync(root).isDirectory()) die(`--root 不存在或不是目录：${root}`);

// 配置发现：--config > root/verify.config.json > 装进项目后的 scripts/verify-docs.config.json > scripts/verify.config.json
const configPath =
  (args.config && resolve(args.config)) ||
  [join(root, 'verify.config.json'), join(here, 'verify-docs.config.json'), join(here, 'verify.config.json')].find((p) => existsSync(p)) ||
  null;
const cfg = loadConfig(root, configPath);

const ids = args.only || cfg.profiles[args.profile];
if (!ids) die(`未知 profile：${args.profile}（可用：${Object.keys(cfg.profiles).join(', ')}）`);

const results = [];
const items = [];

for (const id of ids) {
  const file = join(here, 'checks', `${id}.mjs`);
  const started = Date.now();
  if (!existsSync(file)) {
    items.push({ level: 'error', check: id, key: `${id}|missing`, msg: `找不到检查脚本 checks/${id}.mjs` });
    results.push({ id, error: 1, warn: 0, info: 0, ms: 0 });
    continue;
  }
  let produced = [];
  let crashed = false;
  try {
    const mod = await import(`file://${file.replace(/\\/g, '/')}`);
    produced = (await mod.default({ root, cfg, mode: args.mode })) || [];
  } catch (error) {
    crashed = true;
    items.push({ level: 'error', check: id, key: `${id}|crash`, msg: `${id} 崩溃：${error && error.message ? error.message : error}` });
  }
  const tagged = produced.map((it) => ({ ...it, check: id }));
  items.push(...tagged);
  results.push({
    id,
    error: tagged.filter((i) => i.level === 'error').length + (crashed ? 1 : 0),
    warn: tagged.filter((i) => i.level === 'warn').length,
    info: tagged.filter((i) => i.level === 'info').length,
    ms: Date.now() - started,
  });
}

const errors = items.filter((i) => i.level === 'error');
const warns = items.filter((i) => i.level === 'warn');
const infos = items.filter((i) => i.level === 'info');

let fresh = errors;
let resolved = [];
let updated = false;
if (args.baseline) {
  const basePath = resolve(args.baseline);
  let baseKeys = new Set();
  if (existsSync(basePath)) {
    try {
      baseKeys = new Set(JSON.parse(readFileSync(basePath, 'utf8')).keys || []);
    } catch {
      console.warn(`WARN 基线文件无法解析，按空基线处理：${basePath}`);
    }
  } else {
    console.warn(`WARN 基线不存在，按空基线处理：${basePath}`);
  }
  if (args.update) {
    mkdirSync(dirname(basePath), { recursive: true });
    writeFileSync(basePath, JSON.stringify({ generatedAt: new Date().toISOString(), keys: errors.map((e) => e.key).sort() }, null, 2) + '\n');
    updated = true;
    baseKeys = new Set(errors.map((e) => e.key));
  }
  fresh = errors.filter((e) => !baseKeys.has(e.key));
  resolved = [...baseKeys].filter((k) => !errors.some((e) => e.key === k));
  for (const r of results) r.newError = fresh.filter((e) => e.check === r.id).length;
}

if (args.json || args.jsonOut) {
  const payload = JSON.stringify({ root, profile: args.profile, mode: args.mode, results, items }, null, 2);
  if (args.jsonOut) {
    const p = resolve(args.jsonOut);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, payload + '\n');
  }
  if (args.json) console.log(payload);
}

if (!args.json) {
  console.log(`verify：${root}`);
  console.log(`profile=${args.profile} mode=${args.mode} checks=${ids.length}\n`);
  for (const r of results) {
    const fail = (r.newError ?? r.error) > 0;
    const flag = fail ? 'FAIL' : r.warn ? 'WARN' : ' OK ';
    const detail = args.baseline ? `error=${r.error}(新增 ${r.newError ?? 0})` : `error=${r.error}`;
    console.log(`[${flag}] ${r.id.padEnd(20)} ${detail} warn=${r.warn} ${r.ms}ms`);
  }
  if (errors.length) {
    if (args.baseline && fresh.length === 0) {
      console.log(`\n基线内 error ${errors.length} 条（已登记，未展开）：本次无新增`);
    } else {
      console.log('\nERROR');
      for (const e of args.baseline ? fresh : errors) console.log(`  - ${e.msg}`);
      if (args.baseline && errors.length > fresh.length) {
        console.log(`  …另有 ${errors.length - fresh.length} 条基线内 error 未展开`);
      }
    }
  }
  if (warns.length) {
    console.log('\nWARN');
    for (const w of warns) console.log(`  - ${w.msg}`);
  }
  if (args.verbose && infos.length) {
    console.log('\nINFO');
    for (const i of infos) console.log(`  - ${i.msg}`);
  }
  if (args.baseline) {
    if (updated) console.log(`\n基线已更新：${resolve(args.baseline)}（${errors.length} 条 error 已记录；基线变更应与代码分开提交并说明理由）`);
    if (resolved.length) console.log(`已解决（基线内、本次未命中）：${resolved.length} 条`);
  }
  const verdict = fresh.length ? 'FAIL' : warns.length ? 'PASS(有告警)' : 'PASS';
  const scope = args.baseline ? `新增 error ${fresh.length} / 当前 error ${errors.length}` : `error ${errors.length}`;
  console.log(`\n${verdict}：${scope}，warn ${warns.length}（${ids.length} 个 check）`);
}

process.exit(fresh.length ? 1 : 0);
