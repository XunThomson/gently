# 单外壳响应式 UI 架构（实验分支）

分支：`experiment/ui-architecture`

## 问题

旧桌面外壳按 `useShellMode()` 在 `regular` / `compact` / `mini` 之间切换组件树：

- `regular` / `compact` 用 `TMBLayout + LMRLayout`；
- `mini` 直接整壳替换成 `MiniPlayer`；
- 手机走另一套 `MobileShell`。

结果是窗口跨过 720px 时「同一个程序换了一套界面」：迷你播放器只有三行歌词、没有页面导航，
详情页又是完整歌词。用户实际体验是「换软件」。

## 这版实验

新增 `src/components/shell/unified/UnifiedShell.tsx`：

- 标题栏 / 侧栏 / 内容 / 播放条只渲染一次，放在一个 CSS Grid 里；
- `regular → compact` 只改侧栏宽度和 `compact` 标记，不换组件；
- 小于 640px 时侧栏收成标题栏左侧的抽屉按钮，内容区占满宽度；
- 播放条始终是同一个 `PlayerBar`，窄窗只收次要控件；
- 不再有 `MiniPlayer` 整壳分支；窄窗仍是同一套页面和详情页。

组件结构：

```
UnifiedShell
├─ TitleBar（窄窗时 leading = 抽屉按钮，隐藏 Logo）
├─ Sidebar（>640px；窄窗隐藏）
├─ RouteError + Outlet
├─ PlayerBar
└─ MobileNavDrawer（窄窗抽屉，复用 Sidebar）
```

样式入口：`UnifiedShell.module.css`。外层 `.unified` 是 `container-type: inline-size`，
`@container (max-width: 640px)` 只负责隐藏侧栏、让内容占满。

## 已验证

- `pnpm typecheck` / `pnpm smoke`（623）/ `pnpm verify` 通过；
- 1280×800：完整侧栏 + 标题栏 + 播放条；
- 560×480：同一外壳，侧栏变成左上抽屉按钮，页面标题不再被按钮压住；
- 560 抽屉可打开，导航入口可点。

实图：

- `release/screenshots/unified-1280.png`
- `release/screenshots/unified-560-final.png`
- `release/screenshots/unified-560-drawer.png`

## 已知边界

- 手机仍走 `MobileShell`：抽屉手势、底部播放条和安全区是另一套输入语义，本实验先收桌面端；
- 各页面内部仍有 desktop/mobile 分文件（`now-playing/desktop.tsx` 与 `mobile.tsx`），
  这次只统一外壳，没有重写页面；
- 主题 token / CSS Modules 保留，没有引入组件库或 CSS 框架；
- 分支未合并，主分支架构不变。
