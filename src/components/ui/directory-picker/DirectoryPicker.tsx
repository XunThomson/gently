import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import {createPortal} from 'react-dom';
import {useTranslation} from 'react-i18next';
import type {BrowseDirDto, BrowseEntryDto, BrowsePlaceDto} from '../../../api';
import {errorText} from '../../../i18n/errors';
import {
    browseDir,
    checkPath,
    createDir,
    readRecentDirs,
    rememberDir,
    type PathScope,
} from '../../../services/path.service';
import {recordPathMetric} from '../../../utils/pathMetrics';
import {
    childPath,
    collapseBreadcrumb,
    breadcrumbSegments,
    type BreadcrumbSegment,
} from '../../../utils/pathInput';
import {Button} from '../button';
import {
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
    IconClose,
    IconFolder,
    IconPlus,
} from '../icon';
import {OverflowMenu} from '../overflow-menu';
import styles from './DirectoryPicker.module.css';

/**
 * 应用内受控目录浏览器（R146）。
 *
 * 分支定位（R149）：主分支默认走**系统目录对话框**（Tauri `IFileOpenDialog` /
 * Electron `dialog.showOpenDialog`，见 `PathField.openPicker`）。这个组件保留为：
 * - `VITE_CUSTOM_PICKER=1` 的对照/兜底实现；
 * - 没有原生目录对话框的平台（Android / 浏览器 / 宿主命令失败）；
 * 它不是默认主流程，但仍保持完整可用的目录枚举、最近目录与键盘交互。
 *
 * 交互约定（对应用户的验收标准）：
 * - **点一行就进入该目录**，底部「选择此文件夹」确认当前目录——主流程零手输；
 * - 面包屑可点、可折叠（窄窗口把中间层收进 ⋯，当前层永远可见）；
 * - 左栏常驻「快捷位置」与「最近目录」；顶部可搜索当前层的子文件夹；
 * - 支持新建文件夹（父目录已存在才允许，创建后直接进入）；
 * - 读不动 / 不存在 / 空目录都有明确状态与「重试 / 上一级」，不伪装成空列表；
 * - 打开/确认/取消/失败都记**本机**埋点（不上报，见 `utils/pathMetrics`）。
 */
export interface DirectoryPickerProps {
    open: boolean;
    /** 对话框标题（缺省用「选择目录」） */
    title?: string;
    /** 最近目录 / 埋点的作用域 */
    scope: PathScope;
    /** 初始位置（空 = 主目录） */
    initialPath?: string;
    onPick: (path: string) => void;
    onClose: () => void;
}

function placeLabel(t: ReturnType<typeof useTranslation>['t'], place: BrowsePlaceDto): string {
    switch (place.kind) {
        case 'home':
            return t('pathPicker.home');
        case 'desktop':
            return t('pathPicker.desktop');
        case 'downloads':
            return t('pathPicker.downloads');
        case 'music':
            return t('pathPicker.music');
        case 'drive':
            return place.name;
        case 'data':
            return t('pathPicker.data');
        default:
            return place.name;
    }
}

export function DirectoryPicker({
    open,
    title,
    scope,
    initialPath,
    onPick,
    onClose,
}: DirectoryPickerProps) {
    const {t} = useTranslation();
    const [requested, setRequested] = useState(initialPath ?? '');
    const [data, setData] = useState<BrowseDirDto | null>(null);
    const [loading, setLoading] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [creating, setCreating] = useState(false);
    const [newName, setNewName] = useState('');
    const [createError, setCreateError] = useState<string | null>(null);
    const [recent, setRecent] = useState<string[]>([]);
    const ticketRef = useRef(0);
    const openedAtRef = useRef(0);
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const newNameRef = useRef<HTMLInputElement | null>(null);
    const addressRef = useRef<HTMLInputElement | null>(null);
    /* IDEA 风格的地址栏：可直接编辑/粘贴路径，Enter 校验后跳转；Esc 还原。 */
    const [address, setAddress] = useState('');
    const [addressError, setAddressError] = useState<string | null>(null);
    /* 左侧目录树：按需加载子目录并缓存，展开状态与当前浏览位置相互独立。 */
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [treeChildren, setTreeChildren] = useState<Record<string, BrowseEntryDto[]>>({});
    const [treeLoading, setTreeLoading] = useState<Record<string, boolean>>({});
    /** 右侧列表的键盘高亮行（-1 = 没有） */
    const [activeIndex, setActiveIndex] = useState(-1);

    const load = useCallback(
        async (path?: string) => {
            const ticket = ++ticketRef.current;
            setLoading(true);
            setFailure(null);
            const result = await browseDir(path);
            if (ticket !== ticketRef.current) return;
            setLoading(false);
            if (!result.ok) {
                setData(null);
                setFailure(errorText(t, result.error));
                recordPathMetric('pickerFail');
                return;
            }
            setData(result.data);
            /* 目录读不动：数据仍然回来了（readable=false），保留它让用户能「上一级」 */
        },
        [t],
    );

    /* 打开时重置状态：每次进来都从调用方给的初始位置开始 */
    useEffect(() => {
        if (!open) return;
        openedAtRef.current = Date.now();
        recordPathMetric('pickerOpen');
        setRecent(readRecentDirs(scope));
        setRequested(initialPath ?? '');
        setData(null);
        setQuery('');
        setCreating(false);
        setNewName('');
        setCreateError(null);
        setAddressError(null);
        setActiveIndex(-1);
        setExpanded({});
        setTreeChildren({});
        setTreeLoading({});
        void load(initialPath || undefined);
    }, [open, initialPath, scope, load]);

    /* 当前目录变化时同步地址栏（用户正在编辑时不覆盖，避免打字被异步结果打断） */
    useEffect(() => {
        if (!open) return;
        if (document.activeElement === addressRef.current) return;
        setAddress(data?.current ?? requested);
        setAddressError(null);
    }, [open, data?.current, requested]);

    /* 切换目录 */
    const navigate = useCallback(
        (path: string | null | undefined) => {
            if (!path) return;
            setRequested(path);
            setQuery('');
            setCreating(false);
            setActiveIndex(-1);
            void load(path);
        },
        [load],
    );

    /* 回到主目录：`browse()` 不传 path 时由核心决定起点 */
    const goHome = useCallback(() => {
        setRequested('');
        setQuery('');
        setCreating(false);
        void load(undefined);
    }, [load]);

    /* Esc 关闭 / Tab 焦点留在对话框里（模态语义） */
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
                event.preventDefault();
                addressRef.current?.focus();
                addressRef.current?.select();
                return;
            }
            if (event.key === 'Escape') {
                event.stopPropagation();
                onClose();
            }
            if (event.key === 'Tab') {
                const focusable = Array.from(
                    dialogRef.current?.querySelectorAll<HTMLElement>(
                        'button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])',
                    ) ?? [],
                );
                if (focusable.length === 0) return;
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                } else if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                }
            }
        };
        document.addEventListener('keydown', onKeyDown, true);
        const timer = window.setTimeout(() => dialogRef.current?.focus(), 0);
        return () => {
            document.removeEventListener('keydown', onKeyDown, true);
            window.clearTimeout(timer);
        };
    }, [open, onClose]);

    const currentPath = data?.current ?? requested;
    const segments = useMemo(() => collapseBreadcrumb(breadcrumbSegmentsSafe(currentPath)), [currentPath]);

    const entries = useMemo(() => {
        const list = data?.entries ?? [];
        const keyword = query.trim().toLowerCase();
        if (!keyword) return list;
        return list.filter((entry) => entry.name.toLowerCase().includes(keyword));
    }, [data, query]);

    const choose = (path: string) => {
        if (!path) return;
        rememberDir(scope, path);
        recordPathMetric('pickerPick', Date.now() - openedAtRef.current);
        onPick(path);
    };

    const close = () => {
        recordPathMetric('pickerCancel');
        onClose();
    };

    const doCreate = async () => {
        const name = newName.trim();
        if (!name || !currentPath) return;
        setCreateError(null);
        const result = await createDir(childPath(currentPath, name));
        if (!result.ok) {
            setCreateError(errorText(t, result.error));
            return;
        }
        setCreating(false);
        setNewName('');
        navigate(result.data.path);
    };

    /** 展开/收起左侧树节点；第一次展开时懒加载子目录。 */
    const toggleTree = async (path: string) => {
        if (expanded[path]) {
            setExpanded((prev) => ({...prev, [path]: false}));
            return;
        }
        setExpanded((prev) => ({...prev, [path]: true}));
        if (treeChildren[path] || treeLoading[path]) return;
        setTreeLoading((prev) => ({...prev, [path]: true}));
        const result = await browseDir(path);
        setTreeLoading((prev) => ({...prev, [path]: false}));
        if (result.ok) {
            setTreeChildren((prev) => ({...prev, [path]: result.data.entries}));
        } else {
            setTreeChildren((prev) => ({...prev, [path]: []}));
        }
    };

    /* 进入新目录 / 搜索过滤后，键盘高亮回到第一行 */
    useEffect(() => {
        setActiveIndex(currentPath && entries.length > 0 ? 0 : -1);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在目录或过滤结果变化时复位
    }, [currentPath, entries.length, query]);

    /* 键盘高亮行跟随滚动，不要求用户自己找 */
    useEffect(() => {
        if (activeIndex < 0) return;
        document.getElementById(`path-entry-${activeIndex}`)?.scrollIntoView({block: 'nearest'});
    }, [activeIndex]);

    /** 地址栏提交：先 `pathCheck`（存在 / 是目录），再把规范化路径交给浏览。 */
    const submitAddress = async () => {
        const value = address.trim();
        if (!value) return;
        const result = await checkPath(value);
        if (!result.ok) {
            setAddressError(errorText(t, result.error));
            return;
        }
        if (!result.data.isDir) {
            setAddressError(t('pathPicker.notADirectory'));
            return;
        }
        setAddressError(null);
        navigate(result.data.normalized);
    };

    /** 左侧目录树的一行（递归；子目录按需加载）。 */
    const renderTreeNode = (
        node: {name: string; path: string; kind?: string},
        depth: number,
    ) => {
        const openNode = expanded[node.path] === true;
        const children = treeChildren[node.path] ?? [];
        const label = node.kind ? placeLabel(t, node as BrowsePlaceDto) : node.name;
        return (
            <li key={`${node.path}:${depth}`}>
                <div
                    className={styles.treeRow}
                    style={{paddingLeft: `calc(var(--space-2) * ${depth})`}}
                >
                    <button
                        type="button"
                        className={styles.treeToggle}
                        aria-label={openNode ? t('pathPicker.collapse') : t('pathPicker.expand')}
                        aria-expanded={openNode}
                        onClick={() => void toggleTree(node.path)}
                    >
                        {openNode ? <IconChevronDown size={13}/> : <IconChevronRight size={13}/>}
                    </button>
                    <button
                        type="button"
                        className={styles.railItem}
                        data-active={node.path === currentPath}
                        title={node.path}
                        onClick={() => navigate(node.path)}
                    >
                        <IconFolder size={14}/>
                        <span className={styles.railText}>{label}</span>
                    </button>
                </div>
                {openNode && (
                    <ul className={styles.treeChildren}>
                        {treeLoading[node.path] ? (
                            <li className={styles.treeHint}>{t('pathPicker.loading')}</li>
                        ) : children.length === 0 ? (
                            <li className={styles.treeHint}>{t('pathPicker.empty')}</li>
                        ) : (
                            children.map((child) =>
                                renderTreeNode({name: child.name, path: child.path}, depth + 1),
                            )
                        )}
                    </ul>
                )}
            </li>
        );
    };

    if (!open || typeof document === 'undefined') return null;

    const readError = !data?.readable && data?.error;
    const failed = !!failure || !!readError;
    const failureText = failure ?? (data?.error === 'permissionDenied'
        ? t('pathPicker.permissionDenied')
        : data?.error === 'notFound'
          ? t('pathPicker.notFound')
          : data?.error ?? '');

    return createPortal(
        <div className={styles.overlay} role="presentation" onClick={close}>
            <div
                ref={dialogRef}
                className={styles.dialog}
                role="dialog"
                aria-modal="true"
                aria-label={title ?? t('pathPicker.dialogTitle')}
                tabIndex={-1}
                onClick={(event) => event.stopPropagation()}
            >
                <header className={styles.header}>
                    <h2 className={styles.title}>{title ?? t('pathPicker.dialogTitle')}</h2>
                    <button
                        type="button"
                        className={styles.iconButton}
                        aria-label={t('pathPicker.cancel')}
                        title={t('pathPicker.cancel')}
                        onClick={close}
                    >
                        <IconClose size={15}/>
                    </button>
                </header>

                <div className={styles.body}>
                    <aside className={styles.rail}>
                        <p className={styles.railTitle}>{t('pathPicker.places')}</p>
                        {/* IDEA 风格目录树：快捷位置是根，展开时懒加载子目录。
                            点名字进入该目录，点左侧箭头只展开/收起。 */}
                        <ul className={`${styles.railList} ${styles.treeList}`}>
                            {(data?.places && data.places.length > 0
                                ? data.places
                                : currentPath
                                  ? [{kind: 'data', name: currentPath, path: currentPath}]
                                  : []
                            ).map((place) => renderTreeNode(place, 0))}
                        </ul>

                        {recent.length > 0 && (
                            <>
                                <p className={styles.railTitle}>{t('pathPicker.recent')}</p>
                                <ul className={styles.railList}>
                                    {recent.map((path) => (
                                        <li key={path}>
                                            <button
                                                type="button"
                                                className={styles.railItem}
                                                data-active={path === currentPath}
                                                title={path}
                                                onClick={() => navigate(path)}
                                            >
                                                <IconFolder size={14}/>
                                                <span className={styles.railText}>{path}</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </>
                        )}
                    </aside>

                    <section className={styles.main}>
                        {/* 地址栏（IDEA 风格）：可直接编辑/粘贴；Ctrl+L 聚焦，Enter 跳转，Esc 还原 */}
                        <div className={styles.addressRow}>
                            <input
                                ref={addressRef}
                                className={styles.address}
                                value={address}
                                spellCheck={false}
                                autoCapitalize="off"
                                autoCorrect="off"
                                aria-label={t('pathPicker.address')}
                                placeholder={t('pathPicker.addressPlaceholder')}
                                onChange={(event) => {
                                    setAddress(event.target.value);
                                    setAddressError(null);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                        event.preventDefault();
                                        void submitAddress();
                                    } else if (event.key === 'Escape') {
                                        event.preventDefault();
                                        setAddress(data?.current ?? requested);
                                        setAddressError(null);
                                    }
                                }}
                            />
                            <Button size="sm" variant="ghost" onClick={() => void submitAddress()}>
                                {t('pathPicker.go')}
                            </Button>
                        </div>
                        {addressError && <p className={styles.error}>{addressError}</p>}

                        <div className={styles.toolbar}>
                            <button
                                type="button"
                                className={styles.upButton}
                                aria-label={t('pathPicker.up')}
                                title={t('pathPicker.up')}
                                disabled={!data?.parent || loading}
                                onClick={() => navigate(data?.parent)}
                            >
                                <IconChevronLeft size={15}/>
                            </button>

                            <nav className={styles.breadcrumb} aria-label={t('pathPicker.dialogTitle')}>
                                {segments.head.map((segment) => (
                                    <span key={segment.path} className={styles.crumbWrap}>
                                        <button
                                            type="button"
                                            className={styles.crumb}
                                            title={segment.path}
                                            onClick={() => navigate(segment.path)}
                                        >
                                            {segment.name}
                                        </button>
                                        <span className={styles.separator} aria-hidden="true">/</span>
                                    </span>
                                ))}
                                {segments.hidden.length > 0 && (
                                    <span className={styles.crumbWrap}>
                                        <OverflowMenu
                                            label={t('pathPicker.hiddenCrumb')}
                                            variant="inline"
                                            iconSize={14}
                                            actions={segments.hidden.map((segment) => ({
                                                key: segment.path,
                                                label: segment.name,
                                                onClick: () => navigate(segment.path),
                                            }))}
                                        />
                                        <span className={styles.separator} aria-hidden="true">/</span>
                                    </span>
                                )}
                                {segments.tail.map((segment, index) => (
                                    <span key={segment.path} className={styles.crumbWrap}>
                                        <button
                                            type="button"
                                            className={styles.crumb}
                                            data-current={index === segments.tail.length - 1}
                                            title={segment.path}
                                            onClick={() => navigate(segment.path)}
                                        >
                                            {segment.name}
                                        </button>
                                        {index < segments.tail.length - 1 && (
                                            <span className={styles.separator} aria-hidden="true">/</span>
                                        )}
                                    </span>
                                ))}
                            </nav>
                        </div>

                        <div className={styles.searchRow}>
                            <input
                                className={styles.search}
                                type="search"
                                value={query}
                                placeholder={t('pathPicker.searchPlaceholder')}
                                aria-label={t('pathPicker.searchPlaceholder')}
                                onChange={(event) => setQuery(event.target.value)}
                            />
                            <Button
                                size="sm"
                                variant="ghost"
                                icon={<IconPlus size={14}/>}
                                disabled={!data?.readable || creating}
                                onClick={() => {
                                    setCreating((prev) => !prev);
                                    setCreateError(null);
                                    window.setTimeout(() => newNameRef.current?.focus(), 0);
                                }}
                            >
                                {t('pathPicker.newFolder')}
                            </Button>
                        </div>

                        {creating && (
                            <div className={styles.createRow}>
                                <input
                                    ref={newNameRef}
                                    className={styles.createInput}
                                    value={newName}
                                    placeholder={t('pathPicker.newFolderPlaceholder')}
                                    aria-label={t('pathPicker.newFolderPlaceholder')}
                                    maxLength={120}
                                    onChange={(event) => setNewName(event.target.value)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') void doCreate();
                                    }}
                                />
                                <Button size="sm" variant="primary" disabled={!newName.trim()} onClick={() => void doCreate()}>
                                    {t('pathPicker.create')}
                                </Button>
                            </div>
                        )}
                        {createError && <p className={styles.error}>{createError}</p>}

                        <div className={styles.listArea}>
                            {loading ? (
                                <p className={styles.state}>{t('pathPicker.loading')}</p>
                            ) : failed ? (
                                <div className={styles.stateBlock}>
                                    <p className={styles.state}>{failureText || t('pathPicker.readFailed')}</p>
                                    <div className={styles.stateActions}>
                                        <Button size="sm" variant="ghost" onClick={() => void load(currentPath)}>
                                            {t('pathPicker.retry')}
                                        </Button>
                                        {data?.parent && (
                                            <Button size="sm" variant="ghost" onClick={() => navigate(data?.parent)}>
                                                {t('pathPicker.up')}
                                            </Button>
                                        )}
                                        <Button size="sm" variant="ghost" onClick={goHome}>
                                            {t('pathPicker.home')}
                                        </Button>
                                    </div>
                                </div>
                            ) : entries.length === 0 ? (
                                <p className={styles.state}>
                                    {query.trim() ? t('pathPicker.noMatches') : t('pathPicker.empty')}
                                </p>
                            ) : (
                                <div
                                    className={styles.entries}
                                    role="listbox"
                                    tabIndex={0}
                                    aria-label={t('pathPicker.dialogTitle')}
                                    aria-activedescendant={
                                        activeIndex >= 0 ? `path-entry-${activeIndex}` : undefined
                                    }
                                    onFocus={() => setActiveIndex((prev) => (prev < 0 ? 0 : prev))}
                                    onKeyDown={(event) => {
                                        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                                            event.preventDefault();
                                            const delta = event.key === 'ArrowDown' ? 1 : -1;
                                            setActiveIndex((prev) => {
                                                if (entries.length === 0) return -1;
                                                const next = prev < 0 ? 0 : prev + delta;
                                                return Math.max(0, Math.min(entries.length - 1, next));
                                            });
                                        } else if (event.key === 'Home') {
                                            event.preventDefault();
                                            setActiveIndex(entries.length > 0 ? 0 : -1);
                                        } else if (event.key === 'End') {
                                            event.preventDefault();
                                            setActiveIndex(entries.length > 0 ? entries.length - 1 : -1);
                                        } else if (event.key === 'Enter') {
                                            event.preventDefault();
                                            const entry = entries[activeIndex];
                                            if (entry) navigate(entry.path);
                                        } else if (event.key === 'Backspace' && data?.parent) {
                                            event.preventDefault();
                                            navigate(data.parent);
                                        }
                                    }}
                                >
                                    {entries.map((entry: BrowseEntryDto, index: number) => (
                                        <button
                                            key={entry.path}
                                            id={`path-entry-${index}`}
                                            type="button"
                                            role="option"
                                            aria-selected={index === activeIndex}
                                            className={styles.entry}
                                            data-active={index === activeIndex}
                                            title={entry.path}
                                            onMouseEnter={() => setActiveIndex(index)}
                                            onClick={() => navigate(entry.path)}
                                        >
                                            <IconFolder size={16}/>
                                            <span className={styles.entryName}>{entry.name}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <footer className={styles.footer}>
                            <span className={styles.currentPath} title={currentPath}>
                                {currentPath}
                            </span>
                            <div className={styles.footerActions}>
                                <Button size="sm" variant="ghost" onClick={close}>
                                    {t('pathPicker.cancel')}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={!currentPath || loading || failed}
                                    onClick={() => choose(currentPath)}
                                >
                                    {t('pathPicker.select')}
                                </Button>
                            </div>
                        </footer>
                    </section>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/* 面包屑切段对空路径要安全：选择器首帧还没有 `current` */
function breadcrumbSegmentsSafe(path: string): BreadcrumbSegment[] {
    if (!path) return [];
    return breadcrumbSegments(path);
}

export default DirectoryPicker;
