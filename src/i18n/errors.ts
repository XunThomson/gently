import type {TFunction} from 'i18next';


/**
 * 错误码 → 面向用户的文案。
 *
 * 契约把 `message` 定义为**面向开发者**的说明（可以带字段名、上游原文），
 * 因此界面不能直接把它当文案展示——否则英文界面里会冒出中文、
 * 用户也会看到「details」「sha256」这类内部词。
 *
 * 映射规则：错误码里的点号换成下划线（`common.not_found` → `errors.common_not_found`），
 * 这样 i18next 的 `keySeparator` 不会把它当成嵌套路径。
 * 26 个错误码在 `src/i18n/locales/{zh,en}.json` 里**全覆盖**，由冒烟测试守卫。
 */
export function errorKey(code: string): string {
    return `errors.${code.replace(/\./g, '_')}`;
}

/**
 * 这些码的 `message` 其实是**插件作者写给用户的**（抛错原文 / 拒绝原因），
 * 界面必须带上它，否则用户只能看到「插件执行出错」而无从下手。
 *
 * 典型例子（R68）：B 站插件的收藏夹需要登录，没有 Cookie 时它抛
 * 「需要登录：在插件设置里填写 B 站 Cookie（SESSDATA）后重试」——
 * 这条信息被吞掉之后，用户看到「插件执行出错」，完全不知道下一步做什么。
 */
const MESSAGE_IS_FOR_USER: ReadonlySet<string> = new Set([
    'plugin.runtime_error',
    'plugin.permission_denied',
    'plugin.invalid_source',
    'plugin.invalid_manifest',
    'plugin.import_failed',
    'plugin.credential_missing',
    'plugin.duplicate_id',
    'subscription.invalid_index',
    'subscription.fetch_failed',
    'library.io_error',
    'media.blocked_address',
]);

/**
 * 把核心附带的结构化细节压成一句**用户能据此行动**的补充说明。
 *
 * 背景（R149）：插件/订阅导入失败时，真正的原因几乎都在 `details` 里
 * （第几条非法、哪个字段、期望什么；或体积上限、HTTP 状态码），而界面以前只展示
 * 一句「插件清单不合法」。这里只挑已知形状，未知字段不展开，避免把整段 JSON 糊到界面上。
 */
function detailsText(details: Record<string, unknown> | undefined): string {
    if (!details) return '';
    const problems = details.problems;
    if (Array.isArray(problems) && problems.length > 0) {
        const parts = problems.slice(0, 4).map((item) => {
            if (!item || typeof item !== 'object') return String(item);
            const record = item as Record<string, unknown>;
            const where = [
                typeof record.index === 'number' ? `#${record.index + 1}` : '',
                typeof record.field === 'string' ? record.field : '',
            ]
                .filter(Boolean)
                .join(' ');
            const expect = typeof record.expect === 'string' ? `（${record.expect}）` : '';
            const value = typeof record.value === 'string' ? `=${record.value}` : '';
            return `${where}${value}${expect}`.trim();
        });
        const more = problems.length > 4 ? ` …+${problems.length - 4}` : '';
        return `${parts.join('；')}${more}`;
    }
    if (typeof details.status === 'number') return `HTTP ${details.status}`;
    if (typeof details.limit === 'number') {
        const limitMb = (details.limit / 1024 / 1024).toFixed(0);
        return `上限 ${limitMb} MB`;
    }
    if (typeof details.reason === 'string') return details.reason;
    if (typeof details.path === 'string') return details.path;
    return '';
}

/** 取本地化文案；万一某个码漏了翻译，退回核心的开发者说明而不是显示键名。 */
export function errorText(
    t: TFunction,
    error: {code: string; message?: string; details?: Record<string, unknown>},
): string {
    const key = errorKey(error.code);
    const text = t(key);
    const base = text === key ? (error.message ?? '') : text;
    const message = error.message?.trim() ?? '';
    const detail = detailsText(error.details);
    if (!MESSAGE_IS_FOR_USER.has(error.code)) return base;
    const extra = detail || message;
    if (!extra) return base;
    if (base.includes(extra)) return base;
    return `${base}：${extra}`;
}


