import type {ComponentType} from 'react';

/**
 * 槽位的**编译期契约 + 运行时种类**。
 *
 * 这里只回答两个问题：有哪些槽位、每个槽位是单个占位（single）还是有序列表（list）。
 * 子槽位不是在这里授权的——授权发生在注册项的 `children`（声明与授权一体），
 * 本文件只是让 TypeScript 与 `pnpm check:ui` 能机械校验注册/渲染用到的名字。
 *
 * 新增一个槽位：先在 `SLOT_KINDS` 和 `SlotOwnerProps` 同步登记，再在安装处
 * （`src/design/install.ts`）的父级 `children` 里声明，并在拥有者组件里 `<Slot>` 渲染。
 */
export const SLOT_KINDS = {
    root: 'single',
    'shell.overlays': 'list',
    'shell.titlebar.actions': 'list',
    'settings.sections': 'list',
    'settings.storage.dataDir': 'single',
} as const;

export type SlotName = keyof typeof SLOT_KINDS;
export type SlotKind = (typeof SLOT_KINDS)[SlotName];
export type SlotKindOf<K extends SlotName> = (typeof SLOT_KINDS)[K];
/** `root` 由宿主渲染，不能作为 child 再声明一次。 */
export type ChildSlotName = Exclude<SlotName, 'root'>;

/**
 * 槽位拥有者通过 `<Slot name=... props=...>` 传给 occupant 的数据。
 * 没有 props 的槽位用 `{}`（不是 `Record<string, never>`，后者在没有属性时仍要求传 props）。
 */
export interface SlotOwnerProps {
    root: {};
    'shell.overlays': {};
    'shell.titlebar.actions': {};
    'settings.sections': {mobile: boolean};
    'settings.storage.dataDir': {mobile: boolean};
}

export type SlotPropsOf<K extends SlotName> = SlotOwnerProps[K];
export type SlotComponent<K extends SlotName> = ComponentType<SlotPropsOf<K>>;

/**
 * 唯一注册入口的选项。
 *
 * - `name`：要填的槽位（list 必填唯一 `id`，可选 `order`）；
 * - `children`：这个组件获授权渲染的子槽位。声明即占用：同名的第二个声明会失败。
 *
 * 这里刻意没有 DSH 的 `store` / `inject`：gently 的状态只在 `src/store`，
 * 数据只经 `src/services`，组件沿用现有 hooks，不再开第二条数据注入通道。
 */
export type RegisterOptions<K extends SlotName = SlotName> =
    SlotKindOf<K> extends 'list'
        ? {
              name: K;
              /** list 槽内唯一；重复会被注册时直接拒绝。 */
              id: string;
              /** 升序，缺省 100；同 order 按注册顺序。 */
              order?: number;
              /** 该组件获授权渲染的子槽位。 */
              children?: readonly ChildSlotName[];
          }
        : {
              name: K;
              /** 该组件获授权渲染的子槽位。 */
              children?: readonly ChildSlotName[];
          };
