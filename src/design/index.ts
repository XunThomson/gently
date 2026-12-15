/**
 * gently 设计系统公共入口。
 *
 * 规则：
 * - 槽位贡献（`src/design/contributions/**`）只能从这里拿基础控件与 Slot API；
 *   不许直接 import `components/ui/**` 或 `views/**` 的内部路径（`pnpm check:ui` 会拦）。
 * - 这里只做 re-export，不放业务逻辑。现有视图的历史深路径暂不批量迁移。
 */

/* ---------- Slot 组合系统 ---------- */
export {
    SLOT_KINDS,
    Slot,
    SlotRegistry,
    SlotRegistryError,
    SlotRoot,
    defaultRegistry,
    register,
} from './slots';
export type {
    ChildSlotName,
    RegisterOptions,
    SlotComponent,
    SlotEntry,
    SlotKind,
    SlotKindOf,
    SlotMeta,
    SlotName,
    SlotOwnerProps,
    SlotPropsOf,
    SlotRootProps,
} from './slots';

/* ---------- 基础控件 ---------- */
export * from '../components/ui/button';
export * from '../components/ui/page';
export * from '../components/ui/empty-state';
export * from '../components/ui/section-header';
export * from '../components/ui/search-box';
export * from '../components/ui/radio-group';
export * from '../components/ui/source-filter';
export * from '../components/ui/dialog';
export * from '../components/ui/album-grid';
export * from '../components/ui/playlist-grid';
export * from '../components/ui/reason-chip';
export * from '../components/ui/download-mark';
export * from '../components/ui/cover';
export * from '../components/ui/lyrics';
export * from '../components/ui/row-actions';
export * from '../components/ui/data-table';
export * from '../components/ui/directory-picker';
export * from '../components/ui/overflow-menu';
export * from '../components/ui/icon-button';
export * from '../components/ui/path-field';
export * from '../components/ui/segmented-header';
export * from '../components/ui/menu-bar';
export * from '../components/ui/icon';
export * from '../components/ui/toolbar-action';
export * from '../components/ui/section';
export * from '../components/ui/field';
export * from '../components/ui/hint';
export * from '../components/ui/action-row';
export * from '../components/ui/pressable';
export * from '../components/ui/input';
export * from '../components/ui/form';
export * from '../components/ui/label';
export * from '../components/ui/text-input';
export * from '../components/ui/text-area';
export * from '../components/ui/select';
export * from '../components/ui/file-input';
export * from '../components/ui/range-field';
export * from '../components/ui/checkbox-field';
export * from '../components/ui/toggle-field';
export * from '../components/ui/choice-field';
export * from '../components/ui/lyrics-window-settings';
