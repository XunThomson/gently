import {useMemo, useRef, useState, type KeyboardEvent, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {IconChevronDown, IconChevronRight} from '../../../../components/ui/icon';
import styles from './Sidebar.module.css';

export interface TreeNodeData {
    id: string;
    /** 已翻译的节点文案 */
    label: string;
    icon?: ReactNode;
    /** 行尾的次要信息（帧数 / 文件类型 / 冷却时间） */
    meta?: string;
    children?: TreeNodeData[];
    /** 默认折叠（默认全部展开；行为 / 过场这类长列表会显式置 false） */
    defaultExpanded?: boolean;
}

export interface TreeViewProps {
    nodes: TreeNodeData[];
    /** 与调用方的选中态保持一致（例如动画选择） */
    selectedId: string | null;
    onSelect: (node: TreeNodeData) => void;
    ariaLabel: string;
}

/** 收集默认折叠的文件夹（新加入的节点默认展开，不需要反向同步 expanded 集合） */
function collectDefaultCollapsed(nodes: TreeNodeData[], acc = new Set<string>()): Set<string> {
    for (const node of nodes) {
        if ((node.children?.length ?? 0) > 0) {
            if (node.defaultExpanded === false) acc.add(node.id);
            collectDefaultCollapsed(node.children ?? [], acc);
        }
    }
    return acc;
}

function flattenNodes(nodes: TreeNodeData[], acc = new Map<string, TreeNodeData>()): Map<string, TreeNodeData> {
    for (const node of nodes) {
        acc.set(node.id, node);
        flattenNodes(node.children ?? [], acc);
    }
    return acc;
}

/**
 * 通用树（场景树 / 文件树共用）。
 *
 * - 文件夹默认展开，`defaultExpanded: false` 的默认折叠；
 * - 行点击选中，双击文件夹折叠 / 展开；
 * - 键盘：↑ / ↓ 移动，← / → 折叠展开或回到父级，Enter / Space 选中；
 * - 行高、缩进、字号全部来自 `components.ide` 主题 token。
 */
export function TreeView({nodes, selectedId, onSelect, ariaLabel}: TreeViewProps) {
    const {t} = useTranslation();
    const rootRef = useRef<HTMLDivElement>(null);
    const [collapsed, setCollapsed] = useState<Set<string>>(() => collectDefaultCollapsed(nodes));
    const nodeMap = useMemo(() => flattenNodes(nodes), [nodes]);

    const toggle = (id: string) => {
        setCollapsed((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const root = rootRef.current;
        if (!root) return;
        const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-tree-row]'));
        if (rows.length === 0) return;
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const index = active ? rows.indexOf(active) : -1;
        const row = index >= 0 ? rows[index] : null;
        const nodeId = row?.dataset.treeRow;
        const node = nodeId ? nodeMap.get(nodeId) : undefined;
        const hasChildren = (node?.children?.length ?? 0) > 0;
        const expanded = hasChildren && nodeId ? !collapsed.has(nodeId) : false;

        switch (event.key) {
            case 'ArrowDown': {
                event.preventDefault();
                rows[Math.min(index + 1, rows.length - 1)]?.focus({preventScroll: true});
                break;
            }
            case 'ArrowUp': {
                event.preventDefault();
                rows[Math.max(index - 1, 0)]?.focus({preventScroll: true});
                break;
            }
            case 'Home': {
                event.preventDefault();
                rows[0]?.focus({preventScroll: true});
                break;
            }
            case 'End': {
                event.preventDefault();
                rows[rows.length - 1]?.focus({preventScroll: true});
                break;
            }
            case 'ArrowRight': {
                if (!node || !nodeId) break;
                event.preventDefault();
                if (hasChildren && collapsed.has(nodeId)) toggle(nodeId);
                else if (hasChildren) rows[index + 1]?.focus({preventScroll: true});
                break;
            }
            case 'ArrowLeft': {
                if (!node || !nodeId) break;
                event.preventDefault();
                if (hasChildren && expanded) {
                    toggle(nodeId);
                } else {
                    /* 回到父级：li → ul(group) → li(父) → 父行 */
                    const parent = row?.closest('li')?.parentElement?.closest('li');
                    parent?.querySelector<HTMLElement>(':scope > [data-tree-row]')?.focus({preventScroll: true});
                }
                break;
            }
            case 'Enter':
            case ' ': {
                if (!node) break;
                event.preventDefault();
                onSelect(node);
                break;
            }
            default:
                break;
        }
    };

    const renderNodes = (nodes: TreeNodeData[], level: number): ReactNode => (
        <ul role="group" className={styles.treeGroup}>
            {nodes.map((node) => {
                const hasChildren = (node.children?.length ?? 0) > 0;
                const expanded = hasChildren && !collapsed.has(node.id);
                const selected = selectedId === node.id;
                return (
                    <li key={node.id} role="none" className={styles.treeNode}>
                        <div
                            role="treeitem"
                            aria-level={level}
                            aria-selected={selected}
                            aria-expanded={hasChildren ? expanded : undefined}
                            tabIndex={selected ? 0 : -1}
                            data-tree-row={node.id}
                            data-selected={selected || undefined}
                            className={styles.treeRow}
                            style={{
                                paddingLeft: `calc(var(--ide-tree-indent) * ${level - 1} + var(--space-1))`,
                            }}
                            onClick={() => {
                                onSelect(node);
                                const row = rootRef.current?.querySelector<HTMLElement>(
                                    `[data-tree-row="${node.id}"]`,
                                );
                                row?.focus({preventScroll: true});
                            }}
                            onDoubleClick={hasChildren ? () => toggle(node.id) : undefined}
                        >
                            {hasChildren ? (
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    className={styles.chevron}
                                    aria-label={
                                        expanded
                                            ? t('pet.studio.sidebar.collapse', {name: node.label})
                                            : t('pet.studio.sidebar.expand', {name: node.label})
                                    }
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        toggle(node.id);
                                    }}
                                >
                                    {expanded ? <IconChevronDown size={12}/> : <IconChevronRight size={12}/>}
                                </button>
                            ) : (
                                <span className={styles.chevronPlaceholder} aria-hidden="true"/>
                            )}
                            <span className={styles.treeIcon} aria-hidden="true">{node.icon}</span>
                            <span className={styles.treeLabel}>{node.label}</span>
                            {node.meta && <span className={styles.treeMeta}>{node.meta}</span>}
                        </div>
                        {hasChildren && expanded && renderNodes(node.children ?? [], level + 1)}
                    </li>
                );
            })}
        </ul>
    );

    return (
        <div
            ref={rootRef}
            role="tree"
            tabIndex={0}
            aria-label={ariaLabel}
            className={styles.tree}
            onKeyDown={onKeyDown}
            onFocus={(event) => {
                if (event.target !== event.currentTarget) return;
                const root = rootRef.current;
                const selectedRow = root?.querySelector<HTMLElement>('[data-tree-row][aria-selected="true"]');
                const firstRow = root?.querySelector<HTMLElement>('[data-tree-row]');
                (selectedRow ?? firstRow)?.focus({preventScroll: true});
            }}
        >
            {nodes.length > 0 ? renderNodes(nodes, 1) : (
                <p className={styles.treeEmpty}>{t('pet.studio.sidebar.emptyTree')}</p>
            )}
        </div>
    );
}
