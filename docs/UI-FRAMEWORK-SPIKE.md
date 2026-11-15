# UI 框架迁移：Radix 原语 + 现有视觉系统（实验分支）

分支：`experiment/ui-framework`

## 目标

不重做视觉，不把项目变成某个组件库的默认皮肤；只把「焦点管理 / 遮罩 / Escape /
aria / 键盘导航」这些交互底座换成 Radix，保留：

- 现有 `theme.config.json` token；
- CSS Modules；
- 现有服务层、store、Tauri 命令边界；
- 页面结构不变。

## 这版做了什么

1. 依赖：`@radix-ui/react-alert-dialog`、`dialog`、`tabs`、`slider`、`switch`、
   `dropdown-menu`、`tooltip`。
2. `ConfirmDialog` 迁移到 `AlertDialog`：
   - Radix 负责焦点陷阱、Escape、焦点归还、aria；
   - 保留原来的 DOM 类名、危险色、按钮顺序和文案 API；
   - 仍然打开即聚焦「取消」，Enter 仍然确认，点遮罩仍然取消。
3. 新增 `/ui-kit` 隐藏路由：
   - Radix Tabs / Switch / Slider / DropdownMenu / Dialog；
   - 全部用现有 token 和 CSS Module 绘制；
   - 用来比较「换交互框架但不换视觉」的效果。

## 实图

- `release/screenshots/radix-ui-kit.png`
- `release/screenshots/radix-dialog.png`

## 验证

- `pnpm typecheck` 通过
- `pnpm smoke` 623 项通过
- `pnpm verify` 通过
- 实机确认 `/ui-kit` 的 Tabs / Switch / Slider / Dialog 可用

## 边界

- 这是**迁移样板**，不是全量替换：目前只迁移了确认弹窗和新增样板页；
- 现有 `MobileNavDrawer` / `ChoiceField` / `SleepTimerSheet` 等仍是手写浮层，
  后续可以逐项替换成 Radix Dialog/Popover；
- 不改变 `master`，分支实验。
