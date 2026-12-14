import {lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {PathProblem} from '../../../api';
import {errorText} from '../../../i18n/errors';
import {
    checkPath,
    pathPickerAvailable,
    pickSystemDirectory,
    readRecentDirs,
    rememberDir,
    type PathScope,
} from '../../../services/path.service';
import {customPickerEnabled} from '../../../config/picker';
import {recordPathMetric} from '../../../utils/pathMetrics';
import {parsePathList, sanitizePath, splitPathList} from '../../../utils/pathInput';
import {Button} from '../button';
import {IconChevronDown, IconClose, IconFolderOpen} from '../icon';
import {OverflowMenu} from '../overflow-menu';
/* 自制选择器是**独立分支**：懒加载，只有启用分支或原生对话框不可用时才下载这段代码。 */
const DirectoryPicker = lazy(() =>
    import('../directory-picker').then((module) => ({default: module.DirectoryPicker})),
);
import styles from './PathField.module.css';

/**
 * 路径输入（R146 / R149）：**系统选择器优先、手动输入兜底**。
 *
 * 交互收敛：
 * 1. 路径框本身就是主触发区：点击/回车即尝试打开目录选择器；
 * 2. 没有可用选择器或选择流程未通过时，同一个框降级为输入态，不叠多层控件；
 * 3. 「高级」保留为强制手动输入的兜底入口；
 * 4. 最近目录放在次级菜单里，不抢占主交互；
 * 5. 手动输入仍逐行校验（规范化/存在/目录/读写/敏感位置），错误按行定位。
 */
export interface PathFieldProps {
    /** 最近目录 / 埋点作用域 */
    scope: PathScope;
    value: string;
    onChange: (value: string) => void;
    /** 允许选多个目录（每行一个） */
    multiple?: boolean;
    /** 要求目录已存在（缺省 true：清单类目录不存在一定是拼错了） */
    requireExisting?: boolean;
    /** 要求目录可写（下载 / 数据目录迁移） */
    requireWritable?: boolean;
    label?: string;
    placeholder?: string;
    hint?: string;
    disabled?: boolean;
    /** 输入框 id（label 的 htmlFor 用） */
    inputId?: string;
    /** 选择器标题（缺省「选择目录」） */
    pickerTitle?: string;
}

interface LineProblem {
    line: number;
    path: string;
    problems: PathProblem[];
}

function problemText(
    t: ReturnType<typeof useTranslation>['t'],
    problem: PathProblem,
): string {
    const key = `pathField.problems.${problem}`;
    return t(key, {defaultValue: problem});
}

export function PathField({
                              scope,
                              value,
                              onChange,
                              multiple = false,
                              requireExisting = true,
                              requireWritable = false,
                              label,
                              placeholder,
                              hint,
                              disabled = false,
                              inputId,
                              pickerTitle,
                          }: PathFieldProps) {
    const {t} = useTranslation();
    const paths = useMemo(() => splitPathList(value), [value]);
    const pickerAvailable = pathPickerAvailable();

    const [pickerOpen, setPickerOpen] = useState(false);
    const [manualOpen, setManualOpen] = useState(() => !pickerAvailable);
    const [manual, setManual] = useState(value);
    const [checking, setChecking] = useState(false);
    const [lineProblems, setLineProblems] = useState<LineProblem[]>([]);
    const [applyError, setApplyError] = useState<string | null>(null);
    const [sensitiveHits, setSensitiveHits] = useState<string[]>([]);
    const [recent, setRecent] = useState<string[]>([]);
    const manualOpenedAtRef = useRef(0);
    const fellBackRef = useRef(false);

    /* 没有核心 = 选择器不可用：直接降级为输入态并说明原因（一次，不反复打扰） */
    useEffect(() => {
        if (pickerAvailable || fellBackRef.current) return;
        fellBackRef.current = true;
        setManualOpen(true);
        manualOpenedAtRef.current = Date.now();
        recordPathMetric('fallback');
    }, [pickerAvailable]);

    useEffect(() => {
        if (manualOpen) setManual(value);
    }, [manualOpen, value]);

    const rememberAndRefresh = (dirs: string[]) => {
        for (const path of dirs) rememberDir(scope, path);
        setRecent(readRecentDirs(scope));
    };

    /**
     * 系统选择器选中后：仍逐行过 `pathCheck`（存在/目录/可写/敏感），
     * 不能因为来自系统对话框就跳过约束。多选目录与已有值去重合并。
     * 若校验未通过，自动降级到手动输入回填原值，方便用户直接改。
     */
    const applyPicked = async (picked: string[]) => {
        setApplyError(null);
        setChecking(true);
        const problems: LineProblem[] = [];
        const normalized: string[] = [];
        let firstError: string | null = null;

        for (let index = 0; index < picked.length; index += 1) {
            const line = picked[index];
            const result = await checkPath(line);
            if (!result.ok) {
                problems.push({line: index + 1, path: line, problems: []});
                if (!firstError) setApplyError(errorText(t, result.error));
                firstError = firstError ?? errorText(t, result.error);
                continue;
            }
            const issues = result.data.problems.filter((problem) => {
                if (!requireExisting && problem === 'notFound') return false;
                if (!requireWritable && problem === 'notWritable') return false;
                return true;
            });
            if (issues.length > 0) {
                problems.push({line: index + 1, path: line, problems: issues as PathProblem[]});
                continue;
            }
            normalized.push(result.data.normalized);
        }
        setChecking(false);
        if (problems.length > 0) {
            setLineProblems(problems);
            setManual(picked.join('\n'));
            setManualOpen(true);
            manualOpenedAtRef.current = Date.now();
            recordPathMetric('manualRejected');
            return;
        }
        if (normalized.length === 0) return;
        const merged = multiple
            ? Array.from(new Set([...paths, ...normalized]))
            : normalized.slice(0, 1);
        onChange(merged.join('\n'));
        rememberAndRefresh(merged);
        recordPathMetric('pickerPick');
    };

    const openPicker = () => {
        if (disabled) return;
        /* 主分支：系统目录对话框；没有原生实现时回退到应用内选择器 */
        if (!customPickerEnabled) {
            recordPathMetric('pickerOpen');
            void (async () => {
                try {
                    const picked = await pickSystemDirectory(multiple);
                    if (picked === null) {
                        /* 平台没有原生对话框：回退到应用内选择器（不重复记 pickerOpen） */
                        setRecent(readRecentDirs(scope));
                        setPickerOpen(true);
                        return;
                    }
                    if (picked.length === 0) {
                        recordPathMetric('pickerCancel'); // 用户取消
                        return;
                    }
                    await applyPicked(picked);
                } catch (error) {
                    /* 选择器异常：直接降级到输入态保底 */
                    setManualOpen(true);
                    manualOpenedAtRef.current = Date.now();
                    setApplyError(error instanceof Error ? error.message : String(error));
                    recordPathMetric('fallback');
                }
            })();
            return;
        }
        setRecent(readRecentDirs(scope));
        setPickerOpen(true);
    };

    const toggleManual = () => {
        setManualOpen((prev) => {
            if (!prev) {
                manualOpenedAtRef.current = Date.now();
                recordPathMetric('manualOpen');
                setManual(value);
                setLineProblems([]);
                setApplyError(null);
                setSensitiveHits([]);
            }
            return !prev;
        });
    };

    /**
     * 校验并套用：逐行 `system.pathCheck`，只接受满足约束的行。
     * 一次校验把「哪一行、什么问题」全部列出来，而不是只报第一个。
     */
    const applyManual = async () => {
        setApplyError(null);
        recordPathMetric('manualSubmit');
        const parsed = parsePathList(manual);
        /* 单选字段只接受第一行：多粘了一行不该让整次提交失败 */
        const lines = multiple ? parsed : parsed.slice(0, 1);
        if (lines.length === 0) {
            setLineProblems([{line: 1, path: manual, problems: ['empty']}]);
            recordPathMetric('manualRejected');
            return;
        }
        setChecking(true);
        const problems: LineProblem[] = [];
        const normalized: string[] = [];
        const sensitive: string[] = [];

        for (let index = 0; index < lines.length; index += 1) {
            const line = lines[index];
            const result = await checkPath(line);
            if (!result.ok) {
                problems.push({line: index + 1, path: line, problems: []});
                setApplyError(errorText(t, result.error));
                continue;
            }
            const check = result.data;
            const issues = check.problems.filter((problem) => {
                if (!requireExisting && problem === 'notFound') return false;
                if (!requireWritable && problem === 'notWritable') return false;
                return true;
            });
            if (issues.length > 0) {
                problems.push({line: index + 1, path: line, problems: issues as PathProblem[]});
                continue;
            }
            if (check.sensitive) sensitive.push(check.normalized);
            normalized.push(check.normalized);
        }

        setChecking(false);
        setSensitiveHits(sensitive);

        if (problems.length > 0) {
            setLineProblems(problems);
            recordPathMetric('manualRejected');
            return;
        }

        const accepted = multiple ? normalized : normalized.slice(0, 1);
        onChange(accepted.join('\n'));
        rememberAndRefresh(accepted);
        recordPathMetric('manualAccepted', Date.now() - manualOpenedAtRef.current);
        setLineProblems([]);
        /* 无选择器时保持输入态；有选择器时应用后收起回路径展示态 */
        if (pickerAvailable) setManualOpen(false);
    };

    const onManualPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const text = event.clipboardData.getData('text');
        if (!text) return;
        /* 粘贴清理：引号 / 多行 / 一行多个带引号的路径 / file:// 前缀 全部归一化 */
        const cleaned = parsePathList(text);
        if (cleaned.length === 0) return;
        event.preventDefault();
        const area = event.currentTarget;
        const start = area.selectionStart ?? manual.length;
        const end = area.selectionEnd ?? manual.length;
        const insert = cleaned.join('\n');
        const next = `${manual.slice(0, start)}${insert}${manual.slice(end)}`;
        setManual(next);
    };

    const removePath = (path: string) => {
        onChange(
            splitPathList(value)
                .filter((item) => item !== path)
                .join('\n'),
        );
    };

    return (
        <div className={styles.root} data-disabled={disabled}>
            {label && (
                <span className={styles.label} id={inputId ? `${inputId}-label` : undefined}>
                    {label}
                </span>
            )}

            {manualOpen ? (
                <div className={styles.manual}>
                    <textarea
                        id={inputId}
                        className={styles.textarea}
                        rows={multiple ? 3 : 1}
                        value={manual}
                        placeholder={
                            placeholder ??
                            (multiple ? t('pathField.multiPlaceholder') : t('pathField.placeholder'))
                        }
                        aria-label={t('pathField.manualToggle')}
                        spellCheck={false}
                        autoCapitalize="off"
                        autoCorrect="off"
                        style={{resize: multiple ? 'vertical' : 'none'}}
                        onChange={(event) => {
                            setManual(event.target.value);
                            setApplyError(null);
                        }}
                        onPaste={onManualPaste}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.shiftKey && !multiple) {
                                event.preventDefault();
                                void applyManual();
                            }
                        }}
                    />

                    <div className={styles.manualFooter}>
                        <div className={styles.manualActions}>
                            <Button
                                size="sm"
                                variant="primary"
                                disabled={checking}
                                onClick={() => void applyManual()}
                            >
                                {checking ? t('pathField.validating') : t('pathField.apply')}
                            </Button>
                            {pickerAvailable && (
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        setManualOpen(false);
                                        setLineProblems([]);
                                        setApplyError(null);
                                        setSensitiveHits([]);
                                        openPicker();
                                    }}
                                >
                                    {t('pathField.backToPicker')}
                                </Button>
                            )}
                            {!pickerAvailable && (
                                <span className={styles.fallbackInline}>
                                    {t('pathField.unavailable')}
                                </span>
                            )}
                        </div>
                        {pickerAvailable && (
                            <button
                                type="button"
                                className={styles.collapseLink}
                                onClick={() => {
                                    setManualOpen(false);
                                    setLineProblems([]);
                                    setApplyError(null);
                                    setSensitiveHits([]);
                                }}
                            >
                                {t('pathField.manualHide')}
                            </button>
                        )}
                    </div>

                    {applyError && <p className={styles.error}>{applyError}</p>}
                    {lineProblems.length > 0 && (
                        <ul className={styles.problems}>
                            {lineProblems.map((item) => (
                                <li key={`${item.line}:${item.path}`} className={styles.problem}>
                                    <span className={styles.problemLine}>
                                        {t('pathField.line', {line: item.line})}
                                    </span>
                                    <span className={styles.problemPath} title={item.path}>
                                        {sanitizePath(item.path) || t('pathField.empty')}
                                    </span>
                                    <span className={styles.problemText}>
                                        {item.problems.length === 0
                                            ? t('pathField.checkFailed')
                                            : item.problems.map((problem) => problemText(t, problem)).join(' · ')}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {sensitiveHits.length > 0 && (
                        <p className={styles.warning}>{t('pathField.sensitive')}</p>
                    )}
                </div>
            ) : (
                <>
                    <div
                        id={inputId}
                        className={styles.value}
                        role="button"
                        tabIndex={disabled ? -1 : 0}
                        aria-disabled={disabled}
                        aria-label={paths.length === 0 || multiple ? t('pathField.choose') : t('pathField.chooseAnother')}
                        onClick={() => {
                            if (!disabled) openPicker();
                        }}
                        onKeyDown={(event) => {
                            if (disabled) return;
                            if (event.target !== event.currentTarget) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                openPicker();
                            }
                        }}
                    >
                        <div className={styles.valueMain}>
                            {paths.length === 0 ? (
                                <span className={styles.placeholder}>
                                    {placeholder ?? t('pathField.noPath')}
                                </span>
                            ) : paths.length === 1 ? (
                                <span className={styles.path} title={paths[0]}>{paths[0]}</span>
                            ) : (
                                <ul className={styles.chips}>
                                    {paths.map((path) => (
                                        <li key={path} className={styles.chip} title={path}>
                                            <span className={styles.chipText}>{path}</span>
                                            {!disabled && (
                                                <button
                                                    type="button"
                                                    className={styles.chipRemove}
                                                    aria-label={`${t('pathField.remove')} ${path}`}
                                                    title={t('pathField.remove')}
                                                    onClick={(event) => {
                                                        event.stopPropagation();
                                                        removePath(path);
                                                    }}
                                                >
                                                    <IconClose size={11}/>
                                                </button>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>

                        <span className={styles.valueAction} aria-hidden="true">
                            <IconFolderOpen size={14}/>
                        </span>
                    </div>

                    <div className={styles.actions}>
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={disabled}
                            onClick={toggleManual}
                            title={t('pathField.manualHint')}
                        >
                            {t('pathField.manualToggle')}
                            <IconChevronDown size={12}/>
                        </Button>

                        {recent.length > 0 && pickerAvailable && (
                            <OverflowMenu
                                label={t('pathField.recent')}
                                variant="bordered"
                                actions={recent.map((path) => ({
                                    key: path,
                                    label: path,
                                    onClick: () => {
                                        const next = multiple
                                            ? Array.from(new Set([...paths, path]))
                                            : [path];
                                        onChange(next.join('\n'));
                                        rememberAndRefresh([path]);
                                    },
                                }))}
                            />
                        )}
                    </div>
                </>
            )}

            {hint && <p className={styles.hint}>{hint}</p>}

            {!pickerAvailable && !manualOpen && (
                <p className={styles.fallbackNote}>{t('pathField.unavailable')}</p>
            )}

            {pickerOpen && (
                <Suspense fallback={null}>
                    <DirectoryPicker
                        open
                        title={pickerTitle ?? t('pathField.pickerTitle')}
                        scope={scope}
                        initialPath={paths[0]}
                        onClose={() => setPickerOpen(false)}
                        onPick={(path) => {
                            const next = multiple
                                ? Array.from(new Set([...paths, path]))
                                : [path];
                            onChange(next.join('\n'));
                            rememberAndRefresh(next);
                            setPickerOpen(false);
                        }}
                    />
                </Suspense>
            )}
        </div>
    );
}

export default PathField;