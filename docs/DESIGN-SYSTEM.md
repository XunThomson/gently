---
status: active
kind: reference
last_verified: 2026-12-14
owner: gently
scope: 设计系统组件层：Slot 注册表契约、注册/渲染校验、槽位贡献工作流与 check:ui 守卫
tldr: UI 扩展只能从 src/design 公共入口注册到已声明槽位；children 声明即授权；pnpm check:ui 把规则变成可执行门禁。
---

# 设计系统与 Slot 注册表（组件层）

> 目的：让“用设计系统组件、别重造轮子、别写裸 HTML”从提示词要求变成**类型 + 运行时 + 守卫**三层强制。
> 适用：仓库内 UI 组合（AI/人改页面与功能）。第三方运行期插件 UI 不在本次范围（插件 ABI 仍是 QuickJS 沙箱数据源，没有 UI 贡献能力）。

## 1. 唯一合法组合路径

```tsx
import {Button, Page, Slot, ToolbarAction, register} from '../../design';

register(
    {name: 'shell.titlebar.actions', id: 'my-action', order: 100},
    function MyAction() {
        return <ToolbarAction label={t('...')} icon={<IconSparkles/>} onClick={...}/>;
    },
);
```

- **注册表只有一个入口**：`src/design` 导出的 `register(options, Component)`。没有单独的“定义槽位”调用。
- **空壳只渲染 `root`**：`src/router/index.tsx` 的根元素是 `<SlotRoot/>`，`root` 的组件（当前是 `App`）由 `src/design/install.ts` 注册。
- **基础控件只有一个公开入口**：`src/design/index.ts`。槽位贡献不许直接 import `components/ui/**`、`views/**`、`widgets/**`。
- **声明即授权**：一个注册项的 `children` 同时声明它要渲染的子槽位并占用它；渲染、注册未声明槽位，或重复声明，都会失败。
- **状态与数据没有第二条通道**：gently 的状态在 `src/store`，数据在 `src/services`；槽位组件照常使用现有 hooks。这里刻意不引入 DSH 的 `store` / `inject`。

## 2. 当前槽位

| 槽位 | kind | 拥有者（声明处） | 渲染位置 | 状态 |
|---|---|---|---|---|
| `root` | single | 宿主 `<SlotRoot/>` 渲染；`root` 由 install 注册 | 路由根元素 | 已接入（`App`） |
| `shell.overlays` | list | root 的 `children` 声明 | `App` 各外壳分支（二次确认等全局浮层） | 已接入，内置贡献 `confirm-host` |
| `shell.titlebar.actions` | list | root 的 `children` 声明 | `TitleBar` 的 `extraActions`，追加在显式起始项之后 | 已接入；内置 5 个动作（scheme/theme/settings/pip/lyrics）已迁入 |
| `settings.sections` | list | root 的 `children` 声明 | 设置页主槽位（全部内置分区） | 已接入；内置 `general` / `lyrics` / `playback` / `source` / `download` / `pet`（仅开发态）/ `background` / `storage` / `about` / `developer` 已迁入 |

补充约定：

- `shell.titlebar.actions` 是**追加**语义：不改变 `TitleBar` 的 `items` / `startSlot` 接管规则；主窗口默认动作已由 `src/design/contributions/titlebar.tsx` 注册，不再写在 `TitleBar` 内。
- `settings.sections` 的 owner props 是 `{mobile: boolean}`。全部内置分区都已迁入；每个注册项必须带 `meta.titleKey`，设置页左侧锚点直接由注册表生成（`meta.desktopOnly` 可在窄屏隐藏入口）；新注册的外部设置按 order 排到页尾并自动进入导航。
- 设置类公共控件已提升到 `src/design`：`Section` / `Field` / `Hint` / `ActionRow` / `RangeField` / `CheckboxField` / `TextInput` / `TextArea` / `Select` / `FileInput` / `ToggleField` / `ChoiceField`。旧 Section / Field / ChoiceField / ToggleField shim 已全部删除。
- 其他公共基础：`IconButton`（图标按钮，`aria-label` 必填）；`LyricsWindowAppearanceFields`（歌词窗口背景/逐字设置，自定义主题项页与未来 pet 面板复用）。`check:ui` 同时校验 `settings.sections` 的 `meta.titleKey` 与声明关系。
- `Pressable` / `Input` / `Form` / `Label` 是无默认视觉的原生基座（保留调用方 CSS，补 ref 转发），`TextArea` 支持 `variant="unstyled"`；只用于旧视图里已有专用视觉的控件（列表行、搜索框、内联复选框、滑杆等）。标准控件仍用 `Button` / `ToolbarAction` / `TextInput` / `TextArea` / `Select` / `RangeField` / `CheckboxField`。
- 契约文件是 `src/design/slots/contract.ts`：`SLOT_KINDS` 与 `SlotOwnerProps` 必须同名同步（`check:ui` 会对比）。

## 3. API 与失败规则

```ts
// list 槽位：id 必填且同槽唯一；order 升序，缺省 100，同 order 按注册顺序
register({name: 'settings.sections', id: 'x', order: 500, meta: {titleKey: 'page.setting.x'}}, Component);

// single 槽位（root）：不接受 id/order
register({name: 'root', children: ['shell.overlays', 'shell.titlebar.actions', 'settings.sections']}, App);

// 任何 entry 都可以声明它要渲染的子槽位
register({name: 'some.list.slot', id: 'owner', children: ['some.child.slot']}, OwnerComponent);
```

| 行为 | 结果 |
|---|---|
| 向未声明槽位注册 | 注册时抛 `SlotRegistryError` |
| 同一子槽位被两个 entry 声明 | 注册时抛错（冲突是设计在说话） |
| single 槽位重复注册 | 注册时抛错 |
| list 槽位重复 id / 空 id | 注册时抛错 |
| 在 owner 子树外渲染 `<Slot>` | 渲染时抛错 |
| 在 `<SlotScope>` / `<SlotRoot>` 之外渲染 `<Slot>` | 渲染时抛错 |
| 未注册 root 就渲染 `<SlotRoot>` | 渲染时抛错 |

组件通过 `<Slot name="..." props={...}/>` 渲染；owner props 由父级传入（没有 props 的槽位可省略）。`SlotScope` 只供渲染器与测试使用，**不是**业务 API。

## 4. 槽位贡献工作流

1. 新建 `src/design/contributions/<area>.tsx`。
2. 只从 `src/design` 公共入口 import 控件与 `register`（不要直连 `components/ui`、`views`、`widgets`、`design/slots`）。
3. 组件与数据：用 `useSelect` / `useActions` / `services` / `utils`；文案走 `src/i18n/locales/*.json`；样式走 CSS Module + token。
4. 导出注册函数，由 `src/design/install.ts` import 并**在 root 注册之后调用**：

   ```ts
   // contributions/example.tsx
   export function registerExample(): () => void {
       return register({name: 'shell.titlebar.actions', id: 'example', order: 200}, ExampleAction);
   }

   // install.ts
   const disposers = [
       register({name: 'root', children: [...]}, App),
       registerExample(),
   ];
   ```

5. 贡献组件里**禁止**裸 `<button>` / `<input>` / `<select>` / `<textarea>` / `<option>` / `<a>` / `<form>` / `<label>` / `<dialog>`、`React.createElement('button', ...)` 与 `dangerouslySetInnerHTML`。需要新交互控件时，先补到设计系统公共入口，再使用。
6. 运行 `pnpm check:ui` 与 `pnpm smoke`。

## 5. 新增槽位工作流

1. `src/design/slots/contract.ts`：`SLOT_KINDS` 加 `kind`，`SlotOwnerProps` 加 owner props 类型。
2. 由**拥有并渲染该位置**的组件在注册项的 `children` 里声明；当前顶层槽位由 `install.ts` 的 root 注册声明。
3. 在拥有者子树内用 `<Slot name="..." props={...}/>` 渲染；名字必须是字符串字面量（守卫要静态读取）。
4. 贡献注册到该槽位；`check:ui` 会检查：契约槽位都已声明并渲染、注册目标已声明、子槽位不重复。

## 6. 守卫（`pnpm check:ui`）

`scripts/check-ui.mjs` 只读扫描 `src/**`，无依赖注入、不启动浏览器：

- 静态对账 `SLOT_KINDS` / `SlotOwnerProps` / `register()` / `<Slot>` / `children` 声明；
- 检查 root 恰好注册一次、契约槽位全部声明且渲染、list id 唯一；
- 贡献文件必须从 `src/design/index.ts` 取控件，禁止直连内部路径；
- 贡献文件禁止裸交互元素与 `dangerouslySetInnerHTML`；
- 检查含 `register()` 的贡献模块被 `install.ts` import；
- **旧 UI 的裸交互 HTML 基线**：`src/views` 与 `src/components/shell` 现有的 `<button>` / `<input>` 等（含 `createElement` 写法）记在 `scripts/ui-raw-html-baseline.json`（0 文件 / 0 处；已清空）。**只减不增**：新文件、或计数上涨，都会失败；迁移后手动下调计数，不要新建基线项。
- 已接入 `pnpm verify`；本地可单独跑 `pnpm check:ui`。

## 7. 文件地图

| 路径 | 职责 |
|---|---|
| `src/design/index.ts` | 公共入口：基础控件 + Slot API（只做 re-export） |
| `src/design/slots/contract.ts` | 槽位 kind 与 owner props 的编译期契约 |
| `src/design/slots/registry.ts` | 单例注册表：注册校验、排序、声明表、释放 |
| `src/design/slots/react.tsx` | `<Slot>` / `<SlotRoot>` / 渲染作用域（`SlotScope` 仅内部/测试） |
| `src/design/install.ts` | root 与内置贡献的安装、HMR 清理 |
| `src/design/contributions/**` | 槽位贡献；只从公共入口取控件 |
| `src/components/ui/toolbar-action/` | 标题栏动作的公开基础控件（工具栏与贡献共用） |
| `scripts/check-ui.mjs` | 上述规则的机械守卫 |
| `scripts/ui-raw-html-baseline.json` | 旧视图/外壳裸交互 HTML 基线（只减不增） |

## 8. 已知边界与后续

- 现有视图已无裸交互 HTML，设置内置分区均已迁入槽位；设置页的旧 Section / Field / shim 与重复 CSS 已清理，`DataDirCard` 已迁入 `src/design/contributions`。
- 新增的外部设置贡献暂不自动进入锚点导航；内置分区保留原 id，仍在左侧锚点导航里。
- 没有动态运行期插件 UI；若将来要开放第三方 UI，需另立权限/沙箱/加载设计，不能直接复用本注册表绕过 ADR 0006。
- 现有组件深路径 import 暂未批量迁移；新贡献必须走 `src/design`。

## 9. 验证

```bash
pnpm check:ui       # 槽位契约 / 注册 / 贡献守卫
pnpm typecheck
pnpm smoke          # 含 SlotRegistry 正反例断言
pnpm docs:check     # 文档索引与预算
```

## 10. 主题 CSS 与 data-theme 钩子

主题市场组件不改；主题包用 CSS 覆盖生产组件。`ThemeSkin.css` 是主题文档字段（导入时读取 theme.css 合并，
核心校验字符串/512 KiB）。运行时 `sanitizeThemeCss()` 用 CSSOM 过滤 `@import`、外部网络 URL、`image-set`
和脚本类构造，再通过 constructable stylesheet / `adoptedStyleSheets` 注入，排在文档样式之后，懒加载路由 CSS
后到也不会反向覆盖；`applyInitialTheme()` 在首帧前也应用。CSS 放主题文档内以便同步首帧。

主题包图片随 JSON 导入，清单存 `ThemeSkin.assets`（核心校验纯文件名/最多 64 个），Blob 存 IndexedDB；
CSS 里 `thumb.png` / `assets/thumb.png` 会改写为 `--gently-theme-asset-<hash>` 变量，异步填入对象 URL。
当前只支持栅格图片（png/jpg/webp/gif/avif）；字体、hook 清单/检查器待后续。

用户皮肤可由核心导出完整目录包：`<data>/skins/<id>.theme/` 含 `theme.json`（CSS 已移出）、`theme.css`、
`assets/` 与背景文件；渲染层从 IndexedDB 读素材经 base64 传入，核心落盘（单次总素材 ≤64 MiB，缺少素材会拒绝）。
主题市场导入也可以直接选择主题包文件夹（`webkitdirectory`）。

组件一次性暴露稳定主题钩子（不依赖 CSS Modules 哈希类名）：`data-theme-region` / `data-theme-component` /
`data-theme-part` / `data-theme-slot` / `data-theme-item`；`.app` 另带 `data-theme-route`（当前 pathname）用于页面级选择器。
当前覆盖：
- region：titleBar/sidebar/playerBar/miniPlayer/mobileShell/mobileHeader/mobileContent/mobileNav/mobilePlayerBar
- component：page/section/sectionHeader/segmentedHeader/field/settingRow/radioGroup/button/iconButton/toolbarAction/input/
  textArea/select/checkbox/range/toggleSwitch/choiceFieldSheet/searchBox/cover/dataTable/dialog/sourceFilter/albumGrid/
  playlistGrid/emptyState/hint/actionRow/sidebarItem/overflowMenu/seekBar
- part/slot：seekBar track/fill/thumb/preview；searchBox field/panel/input/clear/submit；page header/title/subtitle/toolbar/content；
  field label/value/hint；settingRow label/hint/value；dialog panel/header/actions；sidebarItem/mobileNavItem 的 icon/label 与 data-theme-item

普通用户仍只用 token / 层级 / 背景 / 歌词窗口界面；CSS 是主题作者能力。Hook 检查器待后续。

主题 CSS 是高级能力，不是普通用户 UI 编辑器；外部资源边界（仅包内文件，禁止网络）属于安全约束，
可读性与布局破坏只警告，不做硬性钳制。
