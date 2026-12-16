import {
    ActionRow,
    Button,
    EmptyState,
    FileInput,
    Hint,
    IconTrash,
    Input,
    Page,
    Pressable,
    Section,
    TextArea,
    UnderlineRadioGroup,
} from '../../design';
import {useEffect, useMemo, useRef, useState} from 'react';
import type {ChangeEvent} from 'react';
import {useTranslation} from 'react-i18next';
import {useNavigate} from 'react-router';
import {useConfirm} from '../../hooks/useConfirm';
import {useSkinBackground} from '../../hooks/useSkinBackground';
import {errorText} from '../../i18n/errors';
import {coreSystem, isHost, skinService, themeAssetService} from '../../services';
import {applyThemeCss, useTheme} from '../../theme';
import type {ThemeSkin} from '../../theme';
import {copyText} from '../../utils/clipboard';
import {downloadTextFile} from '../../utils/downloadFile';
import {matchesQuery} from '../../utils/helpers';
import {
    attachThemeCss,
    attachThemeImages,
    backgroundKindOfFile,
    isThemeImageFile,
    pickSkinPackageFiles,
    themeAssetBasename,
} from '../../utils/skinPackage';
import {isMobilePlatform} from '../../utils/platform';
import {ThemePreviewControls} from './components/theme-preview-controls';
import styles from './theme.module.css';

/** 导入 / 删除后的提示停留时长 */
const STATUS_TIMEOUT = 2500;

/**
 * 主题市场：浏览 / 搜索 / 应用内置与自定义主题包，支持导入、导出、删除；
 * 右上角的入口进入独立的「自定义主题项」页。
 *
 * 主题模式在设置页；背景、歌词窗口外观和层级/组件细调在自定义主题项页。
 * 所有主题状态仍集中在 `ThemeProvider`（store 的 ui 切片）。
 */
export default function ThemeView() {
    const {t} = useTranslation();
    const navigate = useNavigate();
    const {presetId, setPreset, skins, skin, installSkin, removeSkin, exportSkin} = useTheme();
    const confirm = useConfirm();

    const [query, setQuery] = useState('');
    const [activeTag, setActiveTag] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const folderRef = useRef<HTMLInputElement>(null);
    const [exportingPackage, setExportingPackage] = useState(false);
    /* 手机上「粘贴本机路径」不成立（没有可访问的绝对路径），导入只保留
       粘贴 JSON 与原生文件选择器——这也是移动端与桌面端隔离的一部分。 */
    const mobile = isMobilePlatform();
    /**
     * 导入面板：**粘贴 JSON / 粘贴本机路径 / 原生文件选择器**三条来源。
     *
     * 为什么不能只有文件选择器：桌面端没有 Tauri 的 dialog 插件，`<input type=file>` 那扇
     * 原生选择器在自动化环境里驱动不了（R49 实测：点得开、按钮点不动），而插件页早就用
     * 「粘贴文本 / 粘贴路径」解决了同一个问题——皮肤没有理由更差。核心侧 `skin.preview/install`
     * 收的就是同一个 `ImportSource`，所以这三条来源只是同一能力的三种入口。
     */
    const [importing, setImporting] = useState(false);
    const [sourceMode, setSourceMode] = useState<'json' | 'path'>('json');
    const [sourceText, setSourceText] = useState('');
    const [busy, setBusy] = useState(false);

    /* 主题包背景：这里负责把素材绑定到皮肤；切换皮肤时由 App 的全局外观效果应用，
       导入主题包绑定好素材后仍需立即补一次（此时全局效果可能已先跑过）。 */
    const {bindSkinBackground, applySkinBackground} = useSkinBackground();

    /* 提示自动消失：定时器只在 effect 内注册，SSR 下不会执行 */
    useEffect(() => {
        if (!status) return;
        const timer = setTimeout(() => setStatus(null), STATUS_TIMEOUT);
        return () => clearTimeout(timer);
    }, [status]);

    /* 全部皮肤标签的并集（仅当至少一个皮肤带标签时才展示筛选行） */
    const tags = useMemo(() => {
        const union = new Set<string>();
        skins.forEach((item) => item.tags?.forEach((tag) => union.add(tag)));
        return [...union];
    }, [skins]);

    /* 选中的标签被删除后回落到「全部」，避免网格卡在空态 */
    useEffect(() => {
        if (activeTag && !tags.includes(activeTag)) setActiveTag(null);
    }, [activeTag, tags]);

    const visibleSkins = useMemo(
        () =>
            skins.filter(
                (item) =>
                    (!activeTag || item.tags?.includes(activeTag)) &&
                    matchesQuery(item.name, item.description, item.author, query),
            ),
        [skins, activeTag, query],
    );

    /** 导入结果的统一收尾：成功就装上并提示，失败按「被拒键名 / 错误码 / 原因」逐级说清 */
    const applyOutcome = (
        outcome: Awaited<ReturnType<typeof skinService.importFromText>>,
    ): void => {
        if (outcome.ok && outcome.skin) {
            installSkin(outcome.skin);
            setStatus(t('skin.imported', {name: outcome.skin.name}));
            setSourceText('');
            setImporting(false);
            return;
        }
        if (outcome.conflict === 'builtin') {
            setStatus(t('skin.builtinIdConflict'));
            return;
        }
        setStatus(
            outcome.rejectedKeys && outcome.rejectedKeys.length > 0
                ? t('skin.importRejected', {keys: outcome.rejectedKeys.join(', ')})
                : outcome.code
                    ? errorText(t, {code: outcome.code, message: outcome.reason ?? ''})
                    : t('skin.importFailed', {reason: outcome.reason ?? ''}),
        );
    };

    /** 面板里的「导入」：按当前来源（粘贴 JSON / 粘贴路径）走核心 */
    const submitSource = async () => {
        const value = sourceText.trim();
        if (!value) {
            setStatus(t('skin.importFailed', {reason: t('skin.jsonPlaceholder')}));
            return;
        }
        setBusy(true);
        try {
            applyOutcome(
                sourceMode === 'json'
                    ? await skinService.importFromText(value)
                    : await skinService.importFromPath(value),
            );
        } finally {
            setBusy(false);
        }
    };

    /**
     * 有文件？ ──否──▶ return
     *    │是
     * 找到 JSON？ ──否──▶ 报错 return
     *    │是
     * 校验 JSON ──▶ applyOutcome（成功/失败都反映到 UI）
     *    │
     * 有背景且类型对且校验通过？ ──否──▶ return（JSON 部分已完成，合法结束）
     *    │是
     * 存背景 ──失败──▶ return
     *    │成功
     * 再应用一次皮肤 ──▶ 提示成功
     * */
    const importFiles = async (files: File[]) => {
        if (files.length === 0) return;

        /* **主题包**（R87）：可以一次选中 `skin.json` + `bg.mp4`（也可以只选 JSON）。
           JSON 走原来的导入/校验链路；背景素材按皮肤 id 存进 IndexedDB 并立刻应用，
           用户不需要（也不该）再跑去设置页手动导入一遍背景。 */
        const picked = pickSkinPackageFiles(files.map((file) => file.name));
        if (!picked.json) {
            setStatus(t(picked.reason === 'ambiguous-json' ? 'skin.packageAmbiguous' : 'skin.packageNoJson'));
            return;
        }

        const jsonFile = files.find((file) => file.name === picked.json || file.name.endsWith(`/${picked.json}`) || file.name.endsWith(`\\${picked.json}`));
        const backgroundFile = picked.background
            ? files.find((file) => file.name === picked.background || file.name.endsWith(`/${picked.background}`) || file.name.endsWith(`\\${picked.background}`))
            : undefined;
        if (!jsonFile) {
            setStatus(t('skin.packageNoJson'));
            return;
        }

        /* 主题包 v2 的 CSS：和 theme.json 一起选中。CSS 作为主题文档的 `css`
           字段进入核心；主题作者可以只发布 CSS，不需要改组件。 */
        const cssFiles = files.filter((file) => file.name.toLowerCase().endsWith('.css'));
        if (cssFiles.length > 1) {
            setStatus(t('skin.packageAmbiguousCss'));
            return;
        }
        const cssFile = cssFiles[0];
        let jsonText = await jsonFile.text();
        if (cssFile) {
            let cssText: string;
            try {
                cssText = await cssFile.text();
            } catch {
                setStatus(t('skin.packageInvalidCss'));
                return;
            }
            const attached = attachThemeCss(jsonText, cssText);
            if (!attached.ok) {
                setStatus(t('skin.packageInvalidJson'));
                return;
            }
            jsonText = attached.json;
        }

        const assetFiles = files.filter((file) => isThemeImageFile(file.name));
        const assetNames = assetFiles.map((file) => themeAssetBasename(file.name));
        if (new Set(assetNames).size !== assetNames.length) {
            setStatus(t('skin.packageDuplicateImages'));
            return;
        }
        const withAssets = attachThemeImages(jsonText, assetNames);
        if (!withAssets.ok) {
            setStatus(t('skin.packageInvalidJson'));
            return;
        }
        jsonText = withAssets.json;

        /* 桌面端由**本机核心**校验（结构 + 令牌键名白名单）；浏览器预览用本地解析兜底 */
        const outcome = await skinService.importFromText(jsonText);
        applyOutcome(outcome);
        if (!outcome.ok || !outcome.skin) return;

        /* 图片由渲染层存 IndexedDB（主题 JSON 只存清单）；空清单会清掉旧图片。 */
        const assetSave = await themeAssetService.save(
            outcome.skin.id,
            assetFiles.map((file) => ({name: themeAssetBasename(file.name), blob: file})),
        );
        if (!assetSave.ok) {
            setStatus(t('skin.packageAssetFailed'));
            return;
        }
        /* 资产刚写入，主题 CSS 可能已经按空清单跑过；强制重放一次以加载图片。 */
        applyThemeCss(outcome.skin.css, {themeId: outcome.skin.id, force: true});

        const kind = backgroundFile ? backgroundKindOfFile(backgroundFile.name) : null;
        if (!backgroundFile || !kind) return;

        if (await bindSkinBackground(outcome.skin.id, backgroundFile, kind)) {
            // 素材刚存好：可能刚才那次自动应用只拿到了参数，这里补一次（用的是同一套皮肤）
            await applySkinBackground(outcome.skin);
            setStatus(
                t('skin.packageImported', {name: outcome.skin.name, background: backgroundFile.name}),
            );
        }
    };

    /**
     * 文件选择器的薄包装：清空 value 后交给 `importFiles`。
     *
     * 浏览器有个坑：同一个文件连续选两次不会触发 change；清空 value 后下次选择才算新选择。
     * 目录选择（`FileInput directory`）直接走 `importFiles`，无需这里。
     */
    const handleImport = (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        const files = Array.from(input.files ?? []);
        input.value = '';
        void importFiles(files);
    };

    /**
     * 导出当前皮肤。
     *
     * 桌面端**必须走核心落盘**：宿主没有浏览器的下载处理器，`<a download>` 点了没有任何反应
     * （R68 用户报的「导出按钮没反应」）。顺序：
     * 1. 用户皮肤 → `skin.export{format:'file'}` 写 `<data>/skins/<id>.json`，再 `system.reveal`
     *    在资源管理器里选中它；
     * 2. 内置预设（核心不认识它们）或落盘失败 → 复制 JSON 到剪贴板，并如实提示；
     * 3. 连剪贴板都失败 → 把 JSON 摊进导入面板的文本框，用户自己复制（不假装成功）。
     *
     * exportSkin() 拿到 JSON
     *         │
     *    ┌────┴─────────────────────────────┐
     *    浏览器预览                          桌面端
     *         │                              │
     *    ① 锚点下载                       ② builtin===false 且存盘成功？
     *    （成功 → return）                 ├─ 是 → 存盘 + reveal 弹出文件夹 → return
     *                                      │
     *                                   ③ 复制到剪贴板成功？
     *                                      ├─ 是 → 提示已复制 → return
     *                                      │
     *                                   ④ 全摊开：开面板 + 塞文本 + 提示"复制失败"
     */
    const handleExport = async () => {
        const json = await exportSkin();

        /* 浏览器预览没有核心：锚点下载在浏览器里是可行的，保留这条路 */
        if (!isHost()) {
            downloadTextFile(`${skin.id}.json`, json, 'application/json');
            setStatus(t('skin.exportedDownload', {name: skin.name}));
            return;
        }

        const path = skin.builtin === false ? await skinService.exportToFile(skin.id) : null;
        if (path) {
            await coreSystem.reveal(path);
            setStatus(t('skin.exportedToFile', {name: skin.name}));
            return;
        }

        if (await copyText(json)) {
            setStatus(t('skin.exportCopied', {name: skin.name}));
            return;
        }

        /* 最后的兜底：把内容摊开（导入面板的文本框）让用户手动复制 */
        setSourceMode('json');
        setSourceText(json);
        setImporting(true);
        setStatus(t('skin.exportCopyFailed'));
    };

    /**
     * 导出完整主题包目录：`theme.json` + `theme.css` + `assets/` + 背景。
     *
     * 只有已安装到核心的用户皮肤有核心侧文档可落盘；内置主题没有素材目录，仍走 JSON 导出。
     * 图片/背景在 IndexedDB，由 skinService 读出后交给核心写入 `<data>/skins/<id>.theme/`。
     */
    const handleExportPackage = async () => {
        if (exportingPackage) return;
        setExportingPackage(true);
        try {
            const outcome = await skinService.exportPackage(skin);
            if (!outcome.ok) {
                if (outcome.reason === 'too-large') setStatus(t('skin.packageExportTooLarge'));
                else if (outcome.reason === 'missing-assets') {
                    setStatus(t('skin.packageExportMissingAssets'));
                } else if (outcome.reason === 'missing-background') {
                    setStatus(t('skin.packageExportMissingBackground'));
                } else if (outcome.reason === 'unsupported') {
                    setStatus(t('skin.packageExportUnsupported'));
                } else setStatus(t('skin.packageExportFailed'));
                return;
            }
            await coreSystem.reveal(outcome.path);
            setStatus(t('skin.exportedPackage', {name: skin.name}));
        } finally {
            setExportingPackage(false);
        }
    };

    const handleRemove = (target: ThemeSkin) => {
        confirm({
            titleKey: 'confirm.deleteSkinTitle',
            descKey: 'confirm.deleteSkinDesc',
            descParams: {name: target.name},
            tone: 'danger',
            onConfirm: () => {
                removeSkin(target.id);
                setStatus(t('skin.removed', {name: target.name}));
            },
        });
    };

    return (
        <Page title={t('page.theme.title')} subtitle={t('page.theme.subtitle')}>
            <div className={styles.sections}>
                <ThemePreviewControls/>
                <Section
                    id="theme-customize-entry"
                    title={t('page.theme.customizeEntryTitle')}
                    description={t('page.theme.customizeEntryHint')}
                >
                    <ActionRow>
                        <Button
                            size="sm"
                            variant="primary"
                            onClick={() => navigate('/theme/customize')}
                        >
                            {t('page.theme.customizeEntryAction')}
                        </Button>
                    </ActionRow>
                </Section>

                <Section
                    id="theme-presets"
                    title={t('page.theme.presetsTitle')}
                    description={t('page.theme.presetsHint')}
                >
                    <div className={styles.skinToolbar}>
                        <Input
                            className={styles.search}
                            type="search"
                            value={query}
                            placeholder={t('skin.searchPlaceholder')}
                            aria-label={t('skin.searchPlaceholder')}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                        <Button size="sm" onClick={() => setImporting((prev) => !prev)}>
                            {importing ? t('skin.close') : t('skin.import')}
                        </Button>
                        <Button size="sm" onClick={handleExport}>
                            {t('skin.export')}
                        </Button>
                        {isHost() && skin.builtin === false && (
                            <Button
                                size="sm"
                                disabled={exportingPackage}
                                onClick={() => void handleExportPackage()}
                            >
                                {exportingPackage ? t('skin.exportingPackage') : t('skin.exportPackage')}
                            </Button>
                        )}
                        <Input
                            ref={fileRef}
                            className={styles.fileInput}
                            type="file"
                            /* 主题包：JSON（必需）+ CSS（可选）+ 一个背景素材（可选） */
                            multiple
                            accept=".json,application/json,.css,text/css,.png,.jpg,.jpeg,.webp,.gif,.avif,.mp4,.webm,.m4v,.ogg,.html,.htm"
                            onChange={handleImport}
                        />
                        <FileInput
                            inputRef={folderRef}
                            multiple
                            directory
                            onFiles={(files) => {
                                if (files && files.length > 0) void importFiles(Array.from(files));
                            }}
                        />
                    </div>

                    {status && <p className={styles.status}>{status}</p>}

            {/* ---------- 导入面板：粘贴 JSON / 粘贴路径 / 原生选择器 ---------- */}
            {importing && (
                <section className={styles.importPanel}>
                    <div className={styles.importTabs}>
                        {!mobile && (
                            <UnderlineRadioGroup
                                name="skin-source"
                                value={sourceMode}
                                onChange={(value) => setSourceMode(value as 'json' | 'path')}
                                options={[
                                    {value: 'json', label: t('skin.sourceJson')},
                                    {value: 'path', label: t('skin.sourcePath')},
                                ]}
                            />
                        )}
                        <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()}>
                            {t('skin.fromFile')}
                        </Button>
                        {!mobile && (
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => folderRef.current?.click()}
                            >
                                {t('skin.fromFolder')}
                            </Button>
                        )}
                    </div>

                    <Hint>{t('skin.packageHint')}</Hint>

                    {mobile || sourceMode === 'json' ? (
                        <div className={styles.importField}>
                            <span className={styles.importLabel}>{t('skin.jsonLabel')}</span>
                            <TextArea
                                variant="unstyled"
                                className={styles.importTextarea}
                                value={sourceText}
                                placeholder={t('skin.jsonPlaceholder')}
                                onChange={(event) => setSourceText(event.target.value)}
                            />
                        </div>
                    ) : (
                        <div className={styles.importField}>
                            <span className={styles.importLabel}>{t('skin.pathLabel')}</span>
                            <Input
                                className={styles.importInput}
                                type="text"
                                value={sourceText}
                                placeholder={t('skin.pathPlaceholder')}
                                onChange={(event) => setSourceText(event.target.value)}
                            />
                            <p className={styles.importHint}>{t('skin.pathHint')}</p>
                        </div>
                    )}

                    <div className={styles.importActions}>
                        <Button size="sm" variant="primary" disabled={busy} onClick={() => void submitSource()}>
                            {busy ? t('skin.submitting') : t('skin.submit')}
                        </Button>
                    </div>
                </section>
            )}

            {tags.length > 0 && (
                <div className={styles.tagRow} role="group" aria-label={t('skin.tagAll')}>
                    <Pressable
                        type="button"
                        className={[styles.chip, activeTag === null ? styles.chipActive : '']
                            .filter(Boolean)
                            .join(' ')}
                        aria-pressed={activeTag === null}
                        onClick={() => setActiveTag(null)}
                    >
                        {t('skin.tagAll')}
                    </Pressable>
                    {tags.map((tag) => (
                        <Pressable
                            key={tag}
                            type="button"
                            className={[styles.chip, activeTag === tag ? styles.chipActive : '']
                                .filter(Boolean)
                                .join(' ')}
                            aria-pressed={activeTag === tag}
                            onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                        >
                            {tag}
                        </Pressable>
                    ))}
                </div>
            )}

            {visibleSkins.length === 0 ? (
                <EmptyState title={t('skin.searchPlaceholder')}/>
            ) : (
                <div className={styles.grid}>
                    {visibleSkins.map((item) => {
                        const active = item.id === presetId;

                        return (
                            <div
                                key={item.id}
                                className={[styles.card, active ? styles.cardActive : '']
                                    .filter(Boolean)
                                    .join(' ')}
                            >
                                <div className={styles.preview}>
                                    {/* 缺色卡的用户皮肤（合法文档）不该把整页打成错误边界 */}
                                    {(item.swatches ?? []).map((color, index) => (
                                        <span
                                            key={`${item.id}-${index}`}
                                            className={styles.swatch}
                                            style={{background: color}}
                                        />
                                    ))}
                                </div>

                                <div className={styles.cardHead}>
                                    <span className={styles.name}>{item.name}</span>
                                    {!item.builtin && (
                                        <span className={styles.customTag}>
                                            {t('skin.customTag')}
                                        </span>
                                    )}
                                </div>

                                <span className={styles.description}>{item.description}</span>
                                <span className={styles.author}>
                                    {t('page.theme.by', {name: item.author})}
                                </span>

                                {item.tags && item.tags.length > 0 && (
                                    <div className={styles.cardTags}>
                                        {item.tags.map((tag) => (
                                            <span key={tag} className={styles.cardTag}>
                                                {tag}
                                            </span>
                                        ))}
                                    </div>
                                )}

                                <div className={styles.actions}>
                                    <Button
                                        className={styles.apply}
                                        size="sm"
                                        variant={active ? 'default' : 'primary'}
                                        disabled={active}
                                        onClick={() => setPreset(item.id)}
                                    >
                                        {t(active ? 'page.theme.applied' : 'page.theme.apply')}
                                    </Button>

                                    {!item.builtin && (
                                        <Button
                                            className={styles.remove}
                                            size="sm"
                                            variant="danger"
                                            icon={<IconTrash size={14}/>}
                                            onClick={() => handleRemove(item)}
                                        >
                                            {t('skin.remove')}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
                </Section>
            </div>
        </Page>
    );
}
