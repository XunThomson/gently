/**
 * 路径输入的纯函数（R146）：粘贴清理、多路径解析、面包屑切段。
 *
 * 抽成纯函数是为了让冒烟直接钉住这些边界（粘贴来的东西最脏）：
 * - 资源管理器「复制路径」带引号：`"C:\path\to\music"`；
 * - 「复制为路径」多选：`"C:\A" "C:\B"` 挤在一行；
 * - 从聊天/文档里粘进来时常带前后空白、换行、甚至 `file://` 前缀；
 * - 用户可能把整个路径列表粘进「单个目录」的输入框。
 */

/** 去掉一个路径两端的引号与空白。 */
export function sanitizePath(raw: string): string {
    let value = raw.trim();
    if (
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
        value = value.slice(1, -1);
    }
    /* `file:///C:/path/to/music` 这种从浏览器地址栏粘来的形式：还原成本机路径 */
    if (/^file:\/\//i.test(value)) {
        value = value.replace(/^file:\/\//i, '');
        if (/^\/[A-Za-z]:/.test(value)) value = value.slice(1);
        try {
            value = decodeURIComponent(value);
        } catch {
            /* 非法百分号编码：保留原文 */
        }
    }
    return value.trim();
}

/**
 * 把一段「可能是多个路径」的文本拆成路径数组。
 *
 * 支持的形态：一行一个；同一行里被引号包起来的多个路径；用换行/制表符分隔。
 * **不按空格拆**——路径里合法地可以含空格（`C:\My Music`）。
 */
export function parsePathList(raw: string): string[] {
    const text = raw.replace(/\r\n?/g, '\n').trim();
    if (!text) return [];

    const out: string[] = [];
    const quoted = /"([^"]+)"|'([^']+)'/g;
    let match: RegExpExecArray | null;
    let hasQuoted = false;
    while ((match = quoted.exec(text)) !== null) {
        hasQuoted = true;
        const value = sanitizePath(match[1] ?? match[2] ?? '');
        if (value) out.push(value);
    }
    if (hasQuoted) return dedupe(out);

    for (const line of text.split('\n')) {
        for (const part of line.split('\t')) {
            const value = sanitizePath(part);
            if (value) out.push(value);
        }
    }
    return dedupe(out);
}

function dedupe(values: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const value of values) {
        const key = value.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(value);
    }
    return out;
}

/** 数组 → 输入框 / 存储用的多行文本。 */
export function joinPathList(paths: string[]): string {
    return paths.join('\n');
}

/** 多行文本 → 数组（去空行、去重）。 */
export function splitPathList(value: string): string[] {
    return dedupe(
        value
            .split(/\r?\n/)
            .map((line) => sanitizePath(line))
            .filter(Boolean),
    );
}

export interface BreadcrumbSegment {
    /** 展示名（盘符 / 目录名 / 根） */
    name: string;
    /** 点击后跳转的完整路径 */
    path: string;
}

/**
 * 把绝对路径拆成面包屑。
 *
 * - Windows：`C:\Users\x` → `C:\` / `Users` / `x`；UNC 的第一段是 `\\server\share`；
 * - Unix：`/home/x` → `/` / `home` / `x`。
 *
 * 只做字符串处理（不访问磁盘）：选择器拿到的 `current` 已经是核心规范化过的绝对路径。
 */
export function breadcrumbSegments(current: string): BreadcrumbSegment[] {
    const path = current.trim();
    if (!path) return [];

    const windows = /^[A-Za-z]:/.test(path);
    const unc = /^[\\/]{2}[^\\/]/.test(path);
    /* UNC 也走反斜杠：`\\server\share\dir` 不能拼成 `\\server\share/dir` */
    const separator = windows || unc ? '\\' : '/';

    let rest = path;
    const out: BreadcrumbSegment[] = [];

    if (windows) {
        const root = `${path.slice(0, 2)}${separator}`;
        out.push({name: root, path: root});
        rest = path.slice(2).replace(/^[\\/]+/, '');
    } else if (unc) {
        /* `\\server\share\dir`：前两段合成一个根，避免把服务器当成可跳转目录 */
        const parts = path.replace(/^[\\/]+/, '').split(/[\\/]+/);
        const rootParts = parts.slice(0, 2);
        const root = `\\\\${rootParts.join('\\')}`;
        out.push({name: root, path: root});
        rest = parts.slice(2).join(separator);
    } else {
        out.push({name: separator, path: separator});
        rest = path.replace(/^[\\/]+/, '');
    }

    let built = out[0].path;
    for (const part of rest.split(/[\\/]+/)) {
        if (!part) continue;
        built = built.endsWith(separator) ? `${built}${part}` : `${built}${separator}${part}`;
        out.push({name: part, path: built});
    }
    return out;
}

export interface CollapsedBreadcrumb {
    /** 最前面的若干段（通常是根） */
    head: BreadcrumbSegment[];
    /** 被折叠的中间段（进 ⋯ 菜单） */
    hidden: BreadcrumbSegment[];
    /** 末尾若干段（当前目录一定在最后） */
    tail: BreadcrumbSegment[];
}

/**
 * 面包屑过长时折叠中间段：保留「根」与「最后 maxTail 段」。
 * 这样窄窗口下不会横向溢出，同时当前层级始终可见（R146 空间不足兜底）。
 */
export function collapseBreadcrumb(
    segments: BreadcrumbSegment[],
    maxTail = 3,
): CollapsedBreadcrumb {
    if (segments.length <= maxTail + 1) {
        return {head: segments, hidden: [], tail: []};
    }
    return {
        head: segments.slice(0, 1),
        hidden: segments.slice(1, segments.length - maxTail),
        tail: segments.slice(segments.length - maxTail),
    };
}

/** 上级目录（纯字符串；根上返回 null）。 */
export function parentPath(current: string): string | null {
    const segments = breadcrumbSegments(current);
    if (segments.length <= 1) return null;
    return segments[segments.length - 2].path;
}

/** 在目录后拼一个子项（保留分隔符风格）。 */
export function childPath(directory: string, name: string): string {
    if (!directory) return name;
    const separator = /^[A-Za-z]:/.test(directory) || directory.includes('\\') ? '\\' : '/';
    return directory.endsWith(separator) ? `${directory}${name}` : `${directory}${separator}${name}`;
}
