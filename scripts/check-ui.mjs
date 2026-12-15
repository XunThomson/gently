#!/usr/bin/env node
/**
 * 界面组合守卫（`pnpm check:ui`）。
 *
 * 解决的不是“代码风格”，而是 UI 扩展的**可执行约束**：
 *  1. Slot 契约（src/design/slots/contract.ts）与 `register()` 调用点静态对账：
 *     名称/kind/id 合法、list id 不重复、children 声明不冲突、root 唯一；
 *  2. 所有契约槽位都必须在父级 children 中声明，并且真的在 `<Slot>` 中渲染；
 *  3. 所有 `<Slot>` 引用的名字都来自已声明槽位；未声明即报错，不靠运行时才炸；
 *  4. 槽位贡献（src/design/contributions/**）只能从公共入口 `src/design/index.ts`
 *     取基础控件，不许直连 `components/ui/**` / `views/**` / `widgets/**`；
 *  5. 贡献文件里禁止写裸交互元素（button/input/select/textarea/a/form/label/dialog/dangerouslySetInnerHTML），
 *     必须用设计系统控件 + ToolbarAction 等；
 *  6. 每个包含 register() 的贡献文件都必须在 `src/design/install.ts` 中被 import（否则永远装不上）；
 *  7. 旧视图 / 外壳已有的裸交互 HTML 记在 `scripts/ui-raw-html-baseline.json`，只减不增：
 *     新增（或计数上涨）直接失败，迁移后手动下调计数，不能顺手把新违规写进基线。
 *
 * 用法：`node scripts/check-ui.mjs`（`pnpm check:ui`）。
 * 只读、不联网、不启动浏览器。
 */
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(root, 'src');
const designDir = path.join(srcRoot, 'design');
const designEntry = path.join(designDir, 'index.ts');
const contributionsDir = path.join(designDir, 'contributions');
const installFile = path.join(designDir, 'install.ts');
const contractFile = path.join(designDir, 'slots', 'contract.ts');
const rawBaselineFile = path.join(root, 'scripts', 'ui-raw-html-baseline.json');
/** 旧视图/外壳的裸交互 HTML 基线范围；设计系统自身（components/ui）与槽位贡献不在此列。 */
const RAW_SCOPE_DIRS = [path.join(srcRoot, 'views'), path.join(srcRoot, 'components', 'shell')];

const failures = [];
const rel = (file) => path.relative(root, file).split(path.sep).join('/');

function fail(file, node, message, sourceFile) {
    let line = '';
    if (node && sourceFile) {
        const {line: zero} = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        line = `:${zero + 1}`;
    }
    failures.push(`${rel(file)}${line}: ${message}`);
}

function collectSourceFiles(dir) {
    const out = [];
    if (!existsSync(dir)) return out;
    for (const name of readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, name.name);
        if (name.isDirectory()) out.push(...collectSourceFiles(full));
        else if (name.isFile() && /\.(ts|tsx)$/.test(name.name)) out.push(full);
    }
    return out.sort();
}

function isUnder(file, dir) {
    if (!file) return false;
    const r = path.relative(dir, file);
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r));
}

function resolveModule(fromFile, spec) {
    if (!spec.startsWith('.')) return null;
    const base = path.resolve(path.dirname(fromFile), spec);
    const candidates = [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.d.ts`,
        path.join(base, 'index.ts'),
        path.join(base, 'index.tsx'),
    ];
    for (const candidate of candidates) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    return null;
}

function parseFile(file) {
    const text = readFileSync(file, 'utf8');
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

function propName(node) {
    if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return node.text;
    return null;
}

function unwrap(expr) {
    let current = expr;
    while (
        current &&
        (ts.isAsExpression(current) ||
            ts.isSatisfiesExpression(current) ||
            ts.isParenthesizedExpression(current))
    ) {
        current = current.expression;
    }
    return current;
}

function objectProp(object, name) {
    if (!object || !ts.isObjectLiteralExpression(object)) return null;
    for (const prop of object.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        if (propName(prop.name) === name) return unwrap(prop.initializer);
    }
    return null;
}

/* ---------------- 1. 读契约 ---------------- */
const contract = parseFile(contractFile);
let slotKinds = null;
let ownerProps = null;
for (const stmt of contract.statements) {
    if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name) || decl.name.text !== 'SLOT_KINDS') continue;
            const object = unwrap(decl.initializer);
            if (!object || !ts.isObjectLiteralExpression(object)) continue;
            slotKinds = {};
            for (const prop of object.properties) {
                if (!ts.isPropertyAssignment(prop)) continue;
                const key = propName(prop.name);
                const value = unwrap(prop.initializer);
                if (key && value && ts.isStringLiteralLike(value)) slotKinds[key] = value.text;
            }
        }
    }
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === 'SlotOwnerProps') {
        ownerProps = new Set();
        for (const member of stmt.members) {
            if (!ts.isPropertySignature(member)) continue;
            const key = propName(member.name);
            if (key) ownerProps.add(key);
        }
    }
}

if (!slotKinds || Object.keys(slotKinds).length === 0) {
    fail(contractFile, null, '找不到 `SLOT_KINDS` 对象（守护脚本需要静态读取槽位契约）');
}
if (!ownerProps) {
    fail(contractFile, null, '找不到 `SlotOwnerProps` 接口');
}
if (slotKinds && ownerProps) {
    for (const key of Object.keys(slotKinds)) {
        if (!ownerProps.has(key)) fail(contractFile, null, `SLOT_KINDS 有 "${key}"，但 SlotOwnerProps 缺少同名 props 声明`);
    }
    for (const key of ownerProps) {
        if (!(key in slotKinds)) fail(contractFile, null, `SlotOwnerProps 有 "${key}"，但 SLOT_KINDS 缺少同名 kind 声明`);
    }
}
if (slotKinds && slotKinds.root !== 'single') {
    fail(contractFile, null, 'root 槽位必须是 single');
}

/* ---------------- 2. 扫描源码 ---------------- */
const files = collectSourceFiles(srcRoot);
const registrations = [];
const slotUsages = [];
const registrationFiles = new Set();
/** 基线范围内每个文件当前有多少处裸交互 HTML（只减不增）。 */
const rawCounts = new Map();
const designImportTargets = new Map(); // file -> [{spec, resolved}]
const installImports = new Set();

const BANNED_TAGS = new Set([
    'button',
    'input',
    'select',
    'textarea',
    'option',
    'a',
    'form',
    'label',
    'dialog',
]);
const FORBIDDEN_CONTRIBUTION_DIRS = [
    path.join(srcRoot, 'components'),
    path.join(srcRoot, 'views'),
    path.join(srcRoot, 'widgets'),
    path.join(designDir, 'slots'),
];

function importBindings(sourceFile, file) {
    const bindings = new Map();
    const targets = [];
    for (const stmt of sourceFile.statements) {
        if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
        const spec = stmt.moduleSpecifier.text;
        const resolved = resolveModule(file, spec);
        targets.push({spec, resolved, node: stmt});
        const clause = stmt.importClause;
        if (!clause) continue;
        if (clause.name) bindings.set(clause.name.text, {resolved, imported: 'default'});
        const named = clause.namedBindings;
        if (named && ts.isNamedImports(named)) {
            for (const el of named.elements) {
                bindings.set(el.name.text, {resolved, imported: (el.propertyName ?? el.name).text});
            }
        } else if (named && ts.isNamespaceImport(named)) {
            bindings.set(named.name.text, {resolved, imported: '*'});
        }
    }
    return {bindings, targets};
}

for (const file of files) {
    const sourceFile = parseFile(file);
    const {bindings, targets} = importBindings(sourceFile, file);
    designImportTargets.set(file, targets);
    const inDesign = isUnder(file, designDir);
    const inContributions = isUnder(file, contributionsDir);
    const inRawScope = RAW_SCOPE_DIRS.some((dir) => isUnder(file, dir));

    if (file === installFile) {
        for (const target of targets) {
            if (target.resolved) installImports.add(target.resolved);
        }
    }

    if (inContributions) {
        const importFromDesignEntry = targets.some((target) => target.resolved === designEntry);
        if (!importFromDesignEntry) {
            fail(file, null, '槽位贡献必须从公共入口 src/design/index.ts 导入基础控件 / Slot API');
        }
        for (const target of targets) {
            if (!target.resolved) continue;
            if (FORBIDDEN_CONTRIBUTION_DIRS.some((dir) => isUnder(target.resolved, dir))) {
                fail(
                    file,
                    target.node,
                    `槽位贡献不许直接导入 ${rel(target.resolved)}；基础控件请从 src/design 公共入口取`,
                );
            }
            if (target.resolved === installFile) {
                fail(file, target.node, '槽位贡献不许导入 install 模块（避免环形依赖）');
            }
        }
    }

    function visit(node) {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
            const binding = bindings.get(node.expression.text);
            if (
                binding &&
                binding.resolved &&
                isUnder(binding.resolved, designDir) &&
                binding.imported === 'register'
            ) {
                registrationFiles.add(file);
                if (!inDesign) {
                    fail(file, node, 'register() 只能出现在 src/design/**（install 或 contributions）');
                }
                const options = unwrap(node.arguments[0]);
                if (!options || !ts.isObjectLiteralExpression(options)) {
                    fail(file, node, 'register() 的第一个参数必须是对象字面量（守护脚本要静态读取 name/children）');
                } else {
                    const nameNode = objectProp(options, 'name');
                    const childrenNode = objectProp(options, 'children');
                    const idNode = objectProp(options, 'id');
                    const orderNode = objectProp(options, 'order');
                    const metaNode = objectProp(options, 'meta');
                    if (!nameNode || !ts.isStringLiteralLike(nameNode)) {
                        fail(file, node, 'register() 的 name 必须是字符串字面量');
                    } else {
                        const name = nameNode.text;
                        const kind = slotKinds?.[name];
                        if (!kind) {
                            fail(file, node, `register() 使用了契约中不存在的槽位 "${name}"`);
                        }
                        const children = [];
                        if (childrenNode) {
                            if (!ts.isArrayLiteralExpression(childrenNode)) {
                                fail(file, node, `槽位 "${name}" 的 children 必须是字符串字面量数组`);
                            } else {
                                for (const element of childrenNode.elements) {
                                    if (!ts.isStringLiteralLike(element)) {
                                        fail(file, node, `槽位 "${name}" 的 children 必须是字符串字面量`);
                                    } else {
                                        children.push(element.text);
                                    }
                                }
                            }
                        }
                        if (kind === 'list') {
                            if (!idNode || !ts.isStringLiteralLike(idNode) || idNode.text.trim() === '') {
                                fail(file, node, `list 槽位 "${name}" 的 register() 必须带字符串字面量 id`);
                            }
                            if (orderNode && !ts.isNumericLiteral(orderNode)) {
                                fail(file, node, `槽位 "${name}" 的 order 必须是数字字面量`);
                            }
                        } else if (kind === 'single') {
                            if (idNode || orderNode) {
                                fail(file, node, `single 槽位 "${name}" 不接受 id / order`);
                            }
                        }
                        let meta;
                        if (metaNode) {
                            if (!ts.isObjectLiteralExpression(metaNode)) {
                                fail(file, node, 'register() 的 meta 必须是对象字面量');
                            } else {
                                const titleKeyNode = objectProp(metaNode, 'titleKey');
                                const desktopOnlyNode = objectProp(metaNode, 'desktopOnly');
                                if (titleKeyNode && !ts.isStringLiteralLike(titleKeyNode)) {
                                    fail(file, node, 'register() 的 meta.titleKey 必须是字符串字面量');
                                }
                                if (desktopOnlyNode) {
                                    const isBoolean =
                                        desktopOnlyNode.kind === ts.SyntaxKind.TrueKeyword ||
                                        desktopOnlyNode.kind === ts.SyntaxKind.FalseKeyword;
                                    if (!isBoolean) {
                                        fail(file, node, 'register() 的 meta.desktopOnly 必须是布尔字面量');
                                    }
                                }
                                meta = {
                                    titleKey:
                                        titleKeyNode && ts.isStringLiteralLike(titleKeyNode)
                                            ? titleKeyNode.text
                                            : undefined,
                                    desktopOnly:
                                        desktopOnlyNode?.kind === ts.SyntaxKind.TrueKeyword
                                            ? true
                                            : desktopOnlyNode?.kind === ts.SyntaxKind.FalseKeyword
                                              ? false
                                              : undefined,
                                };
                            }
                        }
                        if (name === 'settings.sections' && (!meta || !meta.titleKey)) {
                            fail(
                                file,
                                node,
                                'settings.sections 的 register() 必须提供 meta.titleKey（设置页导航由注册表生成）',
                            );
                        }
                        registrations.push({
                            file,
                            node,
                            name,
                            id: idNode && ts.isStringLiteralLike(idNode) ? idNode.text : undefined,
                            order: orderNode && ts.isNumericLiteral(orderNode) ? Number(orderNode.text) : undefined,
                            children,
                            meta,
                        });
                    }
                }
            }
        }

        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
            const tag = node.tagName;
            if (ts.isIdentifier(tag)) {
                const binding = bindings.get(tag.text);
                if (
                    binding &&
                    binding.resolved &&
                    isUnder(binding.resolved, designDir) &&
                    binding.imported === 'Slot'
                ) {
                    const nameAttr = node.attributes.properties.find(
                        (attr) => ts.isJsxAttribute(attr) && propName(attr.name) === 'name',
                    );
                    if (!nameAttr || !nameAttr.initializer || !ts.isStringLiteral(nameAttr.initializer)) {
                        fail(file, node, '<Slot> 的 name 必须是字符串字面量（守护脚本要静态校验声明关系）');
                    } else {
                        slotUsages.push({file, node, name: nameAttr.initializer.text});
                    }
                }
            }

            if (ts.isIdentifier(tag) && BANNED_TAGS.has(tag.text)) {
                if (inContributions) {
                    fail(
                        file,
                        node,
                        `槽位贡献不许写裸 <${tag.text}>；请使用设计系统控件（Button / ToolbarAction 等）`,
                    );
                } else if (inRawScope) {
                    rawCounts.set(file, (rawCounts.get(file) ?? 0) + 1);
                }
            }
            if (inContributions) {
                for (const attr of node.attributes.properties) {
                    if (ts.isJsxAttribute(attr) && propName(attr.name) === 'dangerouslySetInnerHTML') {
                        fail(file, node, '槽位贡献不许使用 dangerouslySetInnerHTML');
                    }
                }
            }
        }

        if (ts.isCallExpression(node) && node.arguments.length > 0) {
            const expr = node.expression;
            const isCreateElement =
                (ts.isPropertyAccessExpression(expr) && expr.name.text === 'createElement') ||
                (ts.isIdentifier(expr) && expr.text === 'createElement');
            const first = node.arguments[0];
            if (isCreateElement && ts.isStringLiteralLike(first) && BANNED_TAGS.has(first.text)) {
                if (inContributions) {
                    fail(
                        file,
                        node,
                        `槽位贡献不许用 createElement('${first.text}') 写裸交互元素；请使用设计系统控件`,
                    );
                } else if (inRawScope) {
                    rawCounts.set(file, (rawCounts.get(file) ?? 0) + 1);
                }
            }
        }

        ts.forEachChild(node, visit);
    }
    visit(sourceFile);
}

/* ---------------- 3. 对账 ---------------- */
const declaredBy = new Map(); // slot -> registration
const declaredSlots = new Set();
const listIds = new Map(); // slot -> Set(id)
const rootRegistrations = registrations.filter((item) => item.name === 'root');

if (rootRegistrations.length !== 1) {
    failures.push(`src/design: root 槽位必须恰好注册一次（当前 ${rootRegistrations.length} 次）`);
}

for (const registration of registrations) {
    const {file, node, name, id, children} = registration;
    if (slotKinds && !(name in slotKinds)) continue;
    const kind = slotKinds?.[name];
    if (kind === 'list' && id) {
        let ids = listIds.get(name);
        if (!ids) {
            ids = new Set();
            listIds.set(name, ids);
        }
        if (ids.has(id)) fail(file, node, `list 槽位 "${name}" 重复注册 id="${id}"`);
        ids.add(id);
    }
    const seenLocal = new Set();
    for (const child of children) {
        if (slotKinds && !(child in slotKinds)) {
            fail(file, node, `槽位 "${name}" 声明了契约外子槽位 "${child}"`);
            continue;
        }
        if (child === 'root') {
            fail(file, node, 'root 不能被 children 再声明');
            continue;
        }
        if (seenLocal.has(child)) {
            fail(file, node, `槽位 "${name}" 在同一次声明里重复写了 "${child}"`);
            continue;
        }
        seenLocal.add(child);
        if (declaredBy.has(child)) {
            fail(file, node, `子槽位 "${child}" 已被 ${rel(declaredBy.get(child).file)} 声明`);
            continue;
        }
        declaredBy.set(child, registration);
        declaredSlots.add(child);
    }
}

for (const registration of registrations) {
    if (registration.name === 'root') continue;
    if (!declaredSlots.has(registration.name)) {
        fail(
            registration.file,
            registration.node,
            `向槽位 "${registration.name}" 注册，但没有任何父级 children 声明它`,
        );
    }
}

if (slotKinds) {
    for (const slot of Object.keys(slotKinds)) {
        if (slot === 'root') continue;
        if (!declaredSlots.has(slot)) {
            fail(contractFile, null, `契约槽位 "${slot}" 没有在父级 children 中声明`);
        }
        if (!slotUsages.some((usage) => usage.name === slot)) {
            fail(contractFile, null, `契约槽位 "${slot}" 没有任何 <Slot> 渲染它`);
        }
    }
}

for (const usage of slotUsages) {
    if (usage.name === 'root') {
        fail(usage.file, usage.node, '<Slot name="root"> 不允许；root 只能由宿主 <SlotRoot> 渲染');
        continue;
    }
    if (slotKinds && !(usage.name in slotKinds)) {
        fail(usage.file, usage.node, `<Slot name="${usage.name}"> 使用了契约中不存在的槽位`);
        continue;
    }
    if (!declaredSlots.has(usage.name)) {
        fail(usage.file, usage.node, `<Slot name="${usage.name}"> 渲染了没有任何父级声明的槽位`);
    }
}

for (const file of registrationFiles) {
    if (!isUnder(file, contributionsDir)) continue;
    if (!installImports.has(file)) {
        fail(file, null, '注册模块没有被 src/design/install.ts import；贡献永远不会被安装');
    }
}

/* ---------------- 4. 旧视图 / 外壳原语基线 ---------------- */
let rawBaseline = {};
if (!existsSync(rawBaselineFile)) {
    failures.push('scripts/ui-raw-html-baseline.json 缺失：请保留基线文件（只允许下调计数）');
} else {
    try {
        const parsed = JSON.parse(readFileSync(rawBaselineFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.files && typeof parsed.files === 'object') {
            rawBaseline = parsed.files;
        } else {
            failures.push('scripts/ui-raw-html-baseline.json 缺少 files 对象');
        }
    } catch (error) {
        failures.push(`scripts/ui-raw-html-baseline.json 解析失败：${error.message}`);
    }
}
for (const [file, count] of rawCounts) {
    const allowed = Number(rawBaseline[rel(file)] ?? 0);
    if (!Number.isFinite(allowed)) {
        failures.push(`${rel(file)}: 基线计数不是数字`);
        continue;
    }
    if (count > allowed) {
        failures.push(
            `${rel(file)}: 发现新增裸交互 HTML（当前 ${count} 处，基线 ${allowed} 处）；` +
                '请改用 src/design 控件或槽位贡献，迁移后只下调 scripts/ui-raw-html-baseline.json',
        );
    }
}
const rawBaselineTotal = Object.values(rawBaseline).reduce(
    (sum, value) => sum + (typeof value === 'number' ? value : 0),
    0,
);

/* ---------------- 5. 输出 ---------------- */
if (failures.length > 0) {
    process.stderr.write(`check:ui 失败（${failures.length} 项）\n`);
    for (const failure of failures) process.stderr.write(`  - ${failure}\n`);
    process.exit(1);
}

const contributionFiles = files.filter((file) => isUnder(file, contributionsDir));
const listIdsText = [...listIds.entries()]
    .map(([slot, ids]) => `${slot}=${ids.size}`)
    .join(' / ');
process.stdout.write(
    `check:ui 通过 ✓ 槽位 ${slotKinds ? Object.keys(slotKinds).length : 0}（root + ${declaredSlots.size}）` +
        `，注册 ${registrations.length} 项，贡献文件 ${contributionFiles.length} 个` +
        `${listIdsText ? `（list: ${listIdsText}）` : ''}` +
        `，旧 UI 原语基线 ${rawBaselineTotal} 处（只减不增）\n`,
);
