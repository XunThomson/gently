/**
 * 主题 CSS 运行时。
 *
 * 组件不改；主题包里的 `theme.css` 通过稳定的 `data-theme-*` 钩子覆盖生产 UI。
 * 这里负责两件事：
 * - 过滤：只接受 CSS，不允许 @import / 外部网络 URL / 脚本类构造；
 * - 应用：使用 constructable stylesheet + `document.adoptedStyleSheets`，
 *   让主题样式天然排在文档自身样式表之后，避免懒加载路由 CSS 后到而覆盖主题。
 *
 * 主题 CSS 是高级能力，不是普通用户的编辑器；安全边界必须硬（外部资源只允许
 * 留在主题包内，落地到 CSS 时先以 data: 图像或后续资产 URL 的形式注入）。
 */

const MAX_THEME_CSS_BYTES = 512 * 1024;

type UrlValidator = (url: string) => boolean;

/** 允许内联的图片（仅栅格图；SVG 先不允许，等主题包资产解析时统一处理）。 */
const INLINE_IMAGE_URL = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i;
/** 允许内联的字体。 */
const INLINE_FONT_URL = /^data:font\/(?:woff2?|ttf|otf);base64,/i;

const URL_IN_CSS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
const DANGEROUS_CSS = [/expression\s*\(/i, /javascript\s*:/i, /-moz-binding/i, /behavior\s*:/i];

export interface ThemeCssCheck {
    ok: boolean;
    css?: string;
    reason?: 'too-large' | 'unsupported' | 'invalid' | 'import' | 'external-url' | 'dangerous';
}

export interface ThemeCssSanitizeOptions {
    /** 资产解析：把主题包内相对路径换成受控 URL；默认只接受 data: 图片/字体。 */
    resolveUrl?: UrlValidator;
}

function validateCssValue(text: string, options?: ThemeCssSanitizeOptions): ThemeCssCheck['reason'] | null {
    if (DANGEROUS_CSS.some((pattern) => pattern.test(text))) return 'dangerous';
    if (/@import\b/i.test(text)) return 'import';
    /* image-set 的字符串 URL 不走 url()，先整体拒绝，避免绕过外部资源检查。 */
    if (/image-set\s*\(/i.test(text)) return 'external-url';

    const matches = [...text.matchAll(URL_IN_CSS)];
    for (const match of matches) {
        const raw = (match[1] ?? match[2] ?? match[3] ?? '').trim();
        if (!raw) return 'invalid';
        if (raw.startsWith('#')) continue;
        if (INLINE_IMAGE_URL.test(raw) || INLINE_FONT_URL.test(raw)) continue;
        if (options?.resolveUrl?.(raw)) continue;
        return 'external-url';
    }

    /* data: 图像本身会包含 `/`，所以先替换掉已允许的 url()，再检查裸 URL。 */
    const stripped = text.replace(URL_IN_CSS, 'url(__theme_asset__)');
    if (/https?:\/\//i.test(stripped)) return 'external-url';
    return null;
}

function walkRules(rules: CSSRuleList, options?: ThemeCssSanitizeOptions): ThemeCssCheck['reason'] | null {
    for (const rule of Array.from(rules)) {
        if (typeof CSSImportRule !== 'undefined' && rule instanceof CSSImportRule) return 'import';
        const reason = validateCssValue(rule.cssText, options);
        if (reason) return reason;
        const grouping = rule as CSSRule & {cssRules?: CSSRuleList};
        if (grouping.cssRules) {
            const nested = walkRules(grouping.cssRules, options);
            if (nested) return nested;
        }
    }
    return null;
}

/**
 * 解析并用 CSSOM 过滤主题 CSS。
 *
 * 为什么用 CSSOM 而不是正则扫描原文：转义、注释、嵌套规则、at-rule 都可能绕过
 * 简单字符串匹配；这里先让浏览器按规范解析，再检查 CSSOM 规范化后的 cssText。
 */
export function sanitizeThemeCss(
    raw: string,
    options?: ThemeCssSanitizeOptions,
): ThemeCssCheck {
    if (raw.length > MAX_THEME_CSS_BYTES) return {ok: false, reason: 'too-large'};
    if (typeof document === 'undefined' || typeof CSSStyleSheet === 'undefined') {
        return {ok: false, reason: 'unsupported'};
    }
    if (typeof CSSImportRule !== 'undefined' && /@import\b/i.test(raw)) {
        return {ok: false, reason: 'import'};
    }

    let sheet: CSSStyleSheet;
    try {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(raw);
    } catch {
        return {ok: false, reason: 'invalid'};
    }

    const reason = walkRules(sheet.cssRules, options);
    if (reason) return {ok: false, reason};

    const sanitized = Array.from(sheet.cssRules)
        .map((rule) => rule.cssText)
        .join('\n');
    return {ok: true, css: sanitized};
}

const STYLE_ID = 'gently-theme-css';
let adoptedSheet: CSSStyleSheet | null = null;
let appliedRaw = '';
let appliedSanitized = '';
let lastWarned = '';

/**
 * 把主题 CSS 应用到文档。空字符串 / 无 CSS 时移除主题样式。
 *
 * `adoptedStyleSheets` 在支持的 WebView 中排在文档 CSS 之后；不支持时退回
 * 一个受控的 `<style>` 节点。无论哪条路径，样式都已经过 CSSOM 过滤。
 */
export function applyThemeCss(css: string | undefined, options?: ThemeCssSanitizeOptions): void {
    if (typeof document === 'undefined') return;
    const raw = css ?? '';
    if (!raw.trim()) {
        appliedRaw = '';
        appliedSanitized = '';
        removeThemeCss();
        return;
    }
    if (raw === appliedRaw) return;

    const checked = sanitizeThemeCss(raw, options);
    if (!checked.ok || !checked.css) {
        appliedRaw = '';
        appliedSanitized = '';
        removeThemeCss();
        if (checked.reason && checked.reason !== lastWarned) {
            lastWarned = checked.reason;
            console.warn(`[theme] 主题 CSS 已拒绝（${checked.reason}）`);
        }
        return;
    }
    appliedRaw = raw;
    appliedSanitized = checked.css;
    lastWarned = '';

    if (typeof CSSStyleSheet !== 'undefined' && 'adoptedStyleSheets' in document) {
        if (adoptedSheet) {
            try {
                adoptedSheet.replaceSync(appliedSanitized);
                return;
            } catch {
                /* 某些 WebView 对已 adopt 的 sheet 替换失败：重建并替换 */
            }
        }
        adoptedSheet = new CSSStyleSheet();
        adoptedSheet.replaceSync(appliedSanitized);
        document.adoptedStyleSheets = [
            ...document.adoptedStyleSheets.filter((sheet) => sheet !== adoptedSheet),
            adoptedSheet,
        ];
        return;
    }

    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        style.dataset.theme = 'on';
        document.head.appendChild(style);
    }
    style.textContent = appliedSanitized;
}

function removeThemeCss(): void {
    if (typeof document === 'undefined') return;
    if (adoptedSheet) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
            (sheet) => sheet !== adoptedSheet,
        );
        adoptedSheet = null;
    }
    document.getElementById(STYLE_ID)?.remove();
}

/** 供测试 / 主题错误面板读取当前是否应用了 CSS（不含内容，避免把主题 CSS 再传播出去）。 */
export function hasThemeCss(): boolean {
    return appliedRaw.length > 0;
}
