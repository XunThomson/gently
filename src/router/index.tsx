import {createBrowserRouter, Navigate, type RouteObject} from 'react-router'
import {SlotRoot} from '../design'
import {normalizeMobileHomePath} from '../config/mobileNav'
import {RouterErrorPage} from '../components/ui/route-error'
import {readPersistedUi} from '../store/persist'
import {isSessionResume, readLastRoute, readRecentRoute} from '../utils/lastRoute'
import {isMobilePlatform} from '../utils/platform'
import {appRoutes} from './meta'
import {restorePathOrFallback} from './knownPath'
import type {AppRoute} from './routes.types'

/**
 * 手机端「主页」：用户可以在设置页改（`ui.homePath`），默认搜索页。
 *
 * 根路由在**模块加载时**就要决定重定向目标（此时还没有 React 上下文，拿不到 store hook），
 * 所以直接读一次持久化偏好；非法路径统一归一化回默认值。
 */
function mobileHomePath(): string {
    return normalizeMobileHomePath(readPersistedUi().homePath)
}

/**
 * 首屏落在哪一页。
 *
 * - 正常冷启动 → 默认首页（手机可配置，桌面排行榜）；
 * - **WebView 重载 / 前进后退恢复** → 回到上一次所在的页面（R144）；
 * - **进程被杀后重新启动**（R145）→ 30 分钟内的最近页面也恢复，避免「后台回来
 *   从头加载」；超过时限才真正回首页。
 */
function defaultHomePath(): string {
    return isMobilePlatform() ? mobileHomePath() : '/ranking'
}

function bootPath(): string {
    const fallback = defaultHomePath()
    const restored = isSessionResume() ? readLastRoute() : readRecentRoute()
    return restorePathOrFallback(restored, fallback, appRoutes)
}

export const router = createBrowserRouter([
    {
        path: '/',
        /* 宿主只渲染 root 槽位；App 作为 root occupant 由 installBuiltinSlots() 注册。 */
        element: <SlotRoot/>,
        /* lazy 分包加载失败会落到 Router 默认错误页（无主题，看起来像白屏）；
           这里换成应用自己的错误页（R139）。 */
        errorElement: <RouterErrorPage/>,
        children: [
            // 根路径重定向到默认页面，避免首屏空白。
            // 手机端 home 默认是搜索页（可在设置里改），桌面端仍是排行榜。
            {index: true, element: <Navigate to={bootPath()} replace/>},
            ...toRouteObjects(appRoutes),
            /* 未知/已移除的页面（例如生产构建里不再存在的开发页）不能留成空页面：
               重定向回当前平台的默认首页。 */
            {path: '*', element: <Navigate to={defaultHomePath()} replace/>},
        ],
    },
])

function toRouteObjects(routes: AppRoute[]): RouteObject[] {
    return routes.map((r) => {
        const common = {
            element: r.element,
            lazy: r.lazy
                ? async () => ({Component: (await r.lazy!()).default})
                : undefined,
            /* 嵌套父路由也兜一层：直接打开 /download/unknown 时不能只渲染父级空 Outlet */
            children: r.children
                ? [
                      ...toRouteObjects(r.children),
                      {path: '*', element: <Navigate to={defaultHomePath()} replace/>},
                  ]
                : undefined,
        }

        if (r.index) {
            return {index: true, ...common} as RouteObject
        }
        return {path: r.path, ...common} as RouteObject
    })
}
