import {matchPath} from 'react-router';
import type {AppRoute} from './routes.types';

/**
 * 路由恢复的守卫。
 *
 * 上次所在页面保存在 sessionStorage / localStorage，可能来自旧版本、开发构建或手改：
 * 直接拿它做首屏重定向会进入 React Router 的「没有匹配路由」分支，主内容区就是一张白页。
 * 这里把它变成可单测的纯函数，真正的路由表仍由 `appRoutes` 决定。
 */

function joinPath(parent: string, child: string): string {
    const joined = `/${[parent, child].filter(Boolean).join('/')}`.replace(/\/+/g, '/');
    return joined.length > 1 ? joined.replace(/\/+$/, '') : joined;
}

function collectPatterns(routes: AppRoute[], parent = ''): string[] {
    const patterns: string[] = [];
    for (const route of routes) {
        const path = route.path ? joinPath(parent, route.path) : parent;
        if (route.path && path) patterns.push(path);
        if (route.children) patterns.push(...collectPatterns(route.children, path));
    }
    return patterns;
}

function normalizePathname(pathname: string): string {
    const withoutTrailing = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    return withoutTrailing || '/';
}

/** `pathname` 是否命中当前构建注册的路由（含参数路由、嵌套子路由）；不处理查询串。 */
export function isKnownAppPath(routes: AppRoute[], pathname: string): boolean {
    if (!pathname.startsWith('/')) return false;
    const normalized = normalizePathname(pathname);
    return collectPatterns(routes).some(
        (pattern) => matchPath({path: pattern, end: true}, normalized) !== null,
    );
}

/**
 * 恢复首屏路径：只接受当前路由表里真实存在的页面，保留原查询串。
 * 根路径 `/` 不拿来恢复（否则会再次回到根重定向），未知/过期路由一律回退。
 */
export function restorePathOrFallback(
    candidate: string | null,
    fallback: string,
    routes: AppRoute[],
): string {
    if (!candidate) return fallback;
    const pathname = candidate.split(/[?#]/, 1)[0];
    if (!pathname || pathname === '/' || !isKnownAppPath(routes, pathname)) return fallback;
    return candidate;
}
