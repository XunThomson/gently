import type {ReactNode} from 'react';

/**
 * 菜单节点。同一套结构用于顶级菜单面板与任意层级的子菜单。
 *
 * - `type: 'divider'` 时只渲染一条分割线，其余字段被忽略；
 * - `children` 非空表示「有子菜单」，点击/Hover 展开而不是执行命令；
 * - `id` 是**命令标识**：叶子节点被选中时 `MenuBar.onCommand(id)` 收到它，
 *   由调用方映射到具体动作（菜单组件本身不碰业务）。
 */
export interface MenuNode {
    id: string;
    type?: 'item' | 'divider';
    /** 已翻译的展示文案（菜单组件不读 i18n） */
    label?: string;
    /** 左侧图标；与 `checked` 同时存在时优先显示勾选态 */
    icon?: ReactNode;
    /** 右侧快捷键提示文本（只展示，不注册快捷键） */
    shortcut?: string;
    disabled?: boolean;
    /** 勾选态（布局 / 面板显隐这类开关项） */
    checked?: boolean;
    /** 子菜单；存在即视为父级项 */
    children?: MenuNode[];
}

/** 一个顶级菜单（File / Edit / ...） */
export interface TopLevelMenu {
    id: string;
    label: string;
    items: MenuNode[];
}
