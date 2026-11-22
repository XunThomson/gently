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
import {browseDir, createDir, readRecentDirs, rememberDir, type PathScope} from '../../../services/path.service';
import {recordPathMetric} from '../../../utils/pathMetrics';
import {
    childPath,
    collapseBreadcrumb,
    breadcrumbSegments,
    type BreadcrumbSegment,
} from '../../../utils/pathInput';
import {Button} from '../button';
import {IconChevronLeft, IconClose, IconFolder, IconPlus} from '../icon';
import {OverflowMenu} from '../overflow-menu';
import styles from './DirectoryPicker.module.css';

/**
 * 应用内受控目录浏览器（R146）。
 *
 * 为什么不用系统对话框：本机离线 crate 缓存里没有 `tauri-plugin-dialog` / `rfd`，
 * 新增原生对话框需要联网拉依赖；而目录枚举本身（`system.browse`）不依赖任何新 crate，
 * 桌面 / 安卓 / 浏览器降级都是同一套交互。系统对话框以后可以作为增强，不作为前提。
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
        void load(initialPath || undefined);
    }, [open, initialPath, scope, load]);

    /* 切换目录 */
    const navigate = useCallback(
        (path: string | null | undefined) => {
            if (!path) return;
            setRequested(path);
            setQuery('');
            setCreating(false);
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
                        <ul className={styles.railList}>
                            {(data?.places ?? []).map((place) => (
                                <li key={`${place.kind}:${place.path}`}>
                                    <button
                                        type="button"
                                        className={styles.railItem}
                                        data-active={place.path === currentPath}
                                        title={place.path}
                                        onClick={() => navigate(place.path)}
                                    >
                                        <IconFolder size={14}/>
                                        <span className={styles.railText}>{placeLabel(t, place)}</span>
                                    </button>
                                </li>
                            ))}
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
                                <ul className={styles.entries}>
                                    {entries.map((entry: BrowseEntryDto) => (
                                        <li key={entry.path}>
                                            <button
                                                type="button"
                                                className={styles.entry}
                                                title={entry.path}
                                                onClick={() => navigate(entry.path)}
                                            >
                                                <IconFolder size={16}/>
                                                <span className={styles.entryName}>{entry.name}</span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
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
