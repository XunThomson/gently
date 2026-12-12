import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ConfirmHost} from '../../components/ui/dialog';
import {TMBLayout} from '../../components/layout';
import {MenuBar} from '../../components/ui/menu-bar';
import {Toolbar} from '../../components/shell/title-bar';
import {useConfirm} from '../../hooks/useConfirm';
import {isHost, petService, windowService} from '../../services';
import type {PetAssetInputDto, PetSpecDto} from '../../services';
import {pickSystemDirectory} from '../../services/path.service';
import {
    assetPayload,
    atlasPayload,
    emptyDraft,
    newAnimation,
    newBehavior,
    newId,
    readFileBase64,
    toSpecText,
    type BondTier,
    type DraftAnimation,
    type DraftBehavior,
    type DraftPet,
} from './draft';
import {clearDraft as clearStoredDraft, loadDraft, saveDraft} from './draft-store';
import {useDockLayout} from './components/sidebar/useDockLayout';
import {openCardsOnSide} from './components/sidebar/dock';
import {buildPetStudioMenus} from './menu';
import {VisualEditor} from './visual-editor';
import styles from './pet-dev-panel.module.css';

/** 从不可信 JSON 结构里安全取对象（`pet.json` 由用户提供） */
function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function text(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback;
}

function numberText(value: unknown, fallback: number): string {
    return typeof value === 'number' && Number.isFinite(value) ? String(value) : String(fallback);
}

function conditionFrom(value: unknown): DraftBehavior['when'] {
    const record = asRecord(value) ?? {};
    return {
        kind: (text(record.kind, 'idle') as DraftBehavior['when']['kind']),
        ms: numberText(record.ms, 1000),
        tier: (text(record.tier, 'shy') as BondTier),
        dir: numberText(record.dir, 1),
    };
}

function actionFrom(value: unknown): DraftBehavior['then'] {
    const record = asRecord(value) ?? {};
    return {
        kind: (text(record.kind, 'play') as DraftBehavior['then']['kind']),
        animation: text(record.animation),
        textKey: text(record.textKey),
        dir: numberText(record.dir, 1),
        interrupt: record.interrupt === true,
    };
}

/** 新动画名：避开已有名字，避免「新增 → 重名」让行为引用变得歧义 */
function nextAnimationName(animations: DraftAnimation[]): string {
    const names = new Set(animations.map((animation) => animation.name));
    let index = animations.length + 1;
    while (names.has(`animation-${index}`)) index += 1;
    return `animation-${index}`;
}

/** 复制动画时的名字：`name-copy` / `name-copy-2` … */
function copyAnimationName(animations: DraftAnimation[], base: string): string {
    const names = new Set(animations.map((animation) => animation.name));
    const stem = base || 'animation';
    let candidate = `${stem}-copy`;
    let index = 2;
    while (names.has(candidate)) {
        candidate = `${stem}-copy-${index}`;
        index += 1;
    }
    return candidate;
}

function draftFromSpec(spec: PetSpecDto, files: PetAssetInputDto[]): DraftPet {
    const base = emptyDraft();
    const atlasFile = files.find((file) => file.kind === 'sprite');
    const atlasKind = atlasFile?.file.toLowerCase().endsWith('.webp') ? 'webp' : 'png';
    const animations: DraftAnimation[] = (spec.animations ?? []).map((animation, index) => ({
        id: newId('anim'),
        name: text(animation.name, `animation-${index + 1}`),
        frames: numberText(animation.frames, 1),
        frameMs: numberText(animation.frameMs, 120),
        frameDurations: (animation.frameDurations ?? []).map((value) => String(value)),
        loop: animation.loop !== false,
        row: animation.row === null || animation.row === undefined ? '' : String(animation.row),
        motion: animation.motion ?? '',
        mediaFile: animation.media?.file ?? '',
        fitScale: numberText(animation.fit?.scale, 1),
        fitOffsetX: numberText(animation.fit?.offsetX, 0),
        fitOffsetY: numberText(animation.fit?.offsetY, 0),
        anchorX: '0.5',
        anchorY: '0.5',
    }));
    const behaviors: DraftBehavior[] = (spec.behaviors ?? []).map((behavior) => {
        const record = asRecord(behavior) ?? {};
        return {
            id: newId('behavior'),
            when: conditionFrom(record.when),
            then: actionFrom(record.then),
            cooldownMs: numberText(record.cooldownMs, 0),
        };
    });
    return {
        ...base,
        id: text(spec.id, base.id),
        name: text(spec.name, base.name),
        version: text(spec.version, base.version),
        author: text(spec.author),
        minPetCoreVersion: text(spec.minPetCoreVersion, base.minPetCoreVersion),
        atlas: atlasFile
            ? {file: atlasFile.file, dataBase64: atlasFile.dataBase64, size: 0, kind: atlasKind}
            : null,
        layout: spec.atlasLayout
            ? {
                enabled: true,
                autoFit: true,
                frameWidth: numberText(spec.atlasLayout.frameWidth, 1),
                frameHeight: numberText(spec.atlasLayout.frameHeight, 1),
                columns: numberText(spec.atlasLayout.columns, 1),
                rows: numberText(spec.atlasLayout.rows, 1),
                offsetX: numberText(spec.atlasLayout.offsetX, 0),
                offsetY: numberText(spec.atlasLayout.offsetY, 0),
                spacingX: numberText(spec.atlasLayout.spacingX, 0),
                spacingY: numberText(spec.atlasLayout.spacingY, 0),
            }
            : base.layout,
        look: spec.lookRows
            ? {enabled: true, first: String(spec.lookRows[0]), second: String(spec.lookRows[1])}
            : base.look,
        assets: files
            .filter((file) => file.kind !== 'sprite')
            .map((file) => ({
                id: newId('asset'),
                file: file.file,
                kind: file.kind as 'gif' | 'apng' | 'webp',
                dataBase64: file.dataBase64,
                size: 0,
            })),
        animations,
        behaviors,
        transitions: (spec.transitions ?? []).map((transition) => ({
            id: newId('transition'),
            from: transition.from,
            to: transition.to,
            animation: transition.animation,
        })),
    };
}

/**
 * Pet Studio：IDE 风格的宠物开发面板。
 *
 * 顶部菜单 / 侧边栏的交互入口全部落到这里：菜单项只产出命令 id，
 * 本组件把它们映射到草稿编辑、草稿持久化与 pet-core 调用。
 * 校验 / 导出 / 安装仍由 pet-core 负责，前端不复制规则。
 */
export function PetDevPanelApp() {
    const {t} = useTranslation();
    const confirm = useConfirm();
    const [draft, setDraft] = useState<DraftPet>(emptyDraft);
    const [selectedAnimationId, setSelectedAnimationId] = useState<string | null>(null);
    const [exportDir, setExportDir] = useState('');
    const [loaded, setLoaded] = useState(false);
    const [savedAt, setSavedAt] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [layoutMode, setLayoutMode] = useState<'engine' | 'code'>('engine');
    const dock = useDockLayout();
    const [maximized, setMaximized] = useState(false);
    const folderInput = useRef<HTMLInputElement>(null);
    const isTauri = isHost();

    /* 恢复草稿 → 允许自动保存 */
    useEffect(() => {
        let alive = true;
        void loadDraft().then((stored) => {
            if (!alive) return;
            if (stored) {
                setDraft(stored.draft);
                setSavedAt(stored.updatedAt || null);
                setSelectedAnimationId(stored.draft.animations[0]?.id ?? null);
            }
            setLoaded(true);
        });
        return () => {
            alive = false;
        };
    }, []);

    /* React 不会透传非标准属性：手动把 input 变成「选择文件夹」 */
    useEffect(() => {
        folderInput.current?.setAttribute('webkitdirectory', '');
        folderInput.current?.setAttribute('directory', '');
    }, []);

    /* 草稿变更后防抖保存（菜单里的 Ctrl+S 是立即保存） */
    useEffect(() => {
        if (!loaded) return;
        const timer = window.setTimeout(() => {
            void saveDraft(draft).then((ok) => {
                if (ok) setSavedAt(Date.now());
            });
        }, 600);
        return () => window.clearTimeout(timer);
    }, [loaded, draft]);

    /* Ctrl+S：保存当前草稿（菜单里的快捷键提示必须真的可用） */
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
            event.preventDefault();
            void saveDraft(draft).then((ok) => {
                if (!ok) {
                    setError(t('pet.studio.error'));
                    return;
                }
                setSavedAt(Date.now());
                setNotice(t('pet.studio.menu.saveDone'));
            });
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [draft, t]);

    const specText = toSpecText(draft);
    const selectedIndex = selectedAnimationId
        ? draft.animations.findIndex((animation) => animation.id === selectedAnimationId)
        : -1;

    const saveNow = async () => {
        const ok = await saveDraft(draft);
        if (!ok) {
            setError(t('pet.studio.error'));
            return;
        }
        setSavedAt(Date.now());
        setNotice(t('pet.studio.menu.saveDone'));
    };

    const runValidate = async () => {
        if (busy) return;
        setBusy(true);
        setError('');
        setNotice('');
        const result = await petService.validate(specText, assetPayload(draft), atlasPayload(draft));
        setBusy(false);
        if (!result.ok || !result.data) {
            setError(result.error?.message ?? t('pet.studio.error'));
            return;
        }
        setNotice(
            result.data.warnings.length > 0
                ? result.data.warnings.join(' · ')
                : t('pet.studio.validateOk'),
        );
    };

    const doExport = async (dir: string) => {
        setBusy(true);
        setError('');
        setNotice('');
        const result = await petService.export(
            dir,
            specText,
            atlasPayload(draft),
            assetPayload(draft),
            true,
        );
        setBusy(false);
        if (!result.ok || !result.data) {
            setError(result.error?.message ?? t('pet.studio.error'));
            return;
        }
        setNotice(t('pet.studio.exportDone', {dir: result.data.dir}));
    };

    /** 导出：没有导出目录时先弹系统目录选择器，再二次确认 */
    const requestExport = async () => {
        let dir = exportDir;
        if (!dir) {
            const picked = await pickSystemDirectory(false);
            if (picked === null) {
                setError(t('pet.studio.menu.exportDirFailed'));
                return;
            }
            if (picked.length === 0) return;
            dir = picked[0];
            setExportDir(dir);
        }
        confirm({
            titleKey: 'pet.studio.exportTitle',
            descKey: 'pet.studio.exportDesc',
            onConfirm: () => void doExport(dir),
        });
    };

    const chooseExportDir = async () => {
        const picked = await pickSystemDirectory(false);
        if (picked === null) {
            setError(t('pet.studio.menu.exportDirFailed'));
            return;
        }
        if (picked.length === 0) return;
        setExportDir(picked[0]);
        setNotice(t('pet.studio.menu.exportDirSet', {dir: picked[0]}));
    };

    const runInstall = async () => {
        if (busy) return;
        setBusy(true);
        setError('');
        setNotice('');
        const result = await petService.install(specText, atlasPayload(draft), assetPayload(draft));
        if (!result.ok) {
            setBusy(false);
            setError(result.error?.message ?? t('pet.studio.error'));
            return;
        }
        const id = result.data?.spec.id;
        if (id) await petService.setActive(id);
        setBusy(false);
        windowService.notifyPetWindowReset();
        setNotice(t('pet.studio.installDone', {id: id ?? draft.id}));
    };

    const loadCurrent = async () => {
        if (busy) return;
        setBusy(true);
        setError('');
        setNotice('');
        const state = await petService.state();
        const current = state.ok
            ? state.data?.pets.find((pet) => pet.active) ?? state.data?.pets[0]
            : null;
        if (!current) {
            setBusy(false);
            setError(t('pet.studio.noCurrent'));
            return;
        }
        const files = await petService.assets(current.id);
        setBusy(false);
        if (!files.ok || !files.data) {
            setError(files.error?.message ?? t('pet.studio.error'));
            return;
        }
        const next = draftFromSpec(current.spec, files.data.files);
        setDraft(next);
        setSelectedAnimationId(next.animations[0]?.id ?? null);
        setNotice(t('pet.studio.loaded', {name: current.name}));
    };

    const requestLoadCurrent = () => {
        const hasDraft =
            draft.animations.length > 0 ||
            draft.assets.length > 0 ||
            draft.behaviors.length > 0 ||
            Boolean(draft.atlas);
        if (!hasDraft) {
            void loadCurrent();
            return;
        }
        confirm({
            titleKey: 'pet.studio.loadTitle',
            descKey: 'pet.studio.loadDesc',
            onConfirm: () => void loadCurrent(),
        });
    };

    const newDraft = () => {
        confirm({
            titleKey: 'pet.studio.newTitle',
            descKey: 'pet.studio.newDesc',
            onConfirm: () => {
                void clearStoredDraft();
                setDraft(emptyDraft());
                setSelectedAnimationId(null);
                setSavedAt(null);
                setNotice(t('pet.studio.newDone'));
                setError('');
            },
        });
    };

    const reloadDraft = async () => {
        const stored = await loadDraft();
        if (!stored) {
            setNotice(t('pet.studio.menu.noDraft'));
            return;
        }
        setDraft(stored.draft);
        setSelectedAnimationId(stored.draft.animations[0]?.id ?? null);
        setSavedAt(stored.updatedAt || null);
        setNotice(t('pet.studio.menu.reloaded'));
    };

    const addAnimation = () => {
        const animation = {
            ...newAnimation(draft.animations.length + 1),
            name: nextAnimationName(draft.animations),
        };
        setDraft({...draft, animations: [...draft.animations, animation]});
        setSelectedAnimationId(animation.id);
    };

    const addBehavior = () => {
        setDraft({...draft, behaviors: [...draft.behaviors, newBehavior()]});
    };

    const removeSelectedAnimation = () => {
        const animation = selectedIndex >= 0 ? draft.animations[selectedIndex] : null;
        if (!animation) return;
        confirm({
            titleKey: 'pet.studio.menu.removeTitle',
            descKey: 'pet.studio.menu.removeDesc',
            descParams: {name: animation.name},
            tone: 'danger',
            onConfirm: () => {
                const animations = draft.animations.filter((item) => item.id !== animation.id);
                setDraft({
                    ...draft,
                    animations,
                    behaviors: draft.behaviors.map((behavior) =>
                        behavior.then.kind === 'play' && behavior.then.animation === animation.name
                            ? {...behavior, then: {...behavior.then, animation: ''}}
                            : behavior,
                    ),
                });
                setSelectedAnimationId(animations[0]?.id ?? null);
                setNotice(t('pet.studio.menu.removed', {name: animation.name}));
            },
        });
    };

    const duplicateSelectedAnimation = () => {
        if (selectedIndex < 0) return;
        const source = draft.animations[selectedIndex];
        const clone: DraftAnimation = {
            ...source,
            id: newId('anim'),
            name: copyAnimationName(draft.animations, source.name),
        };
        const animations = [...draft.animations];
        animations.splice(selectedIndex + 1, 0, clone);
        setDraft({...draft, animations});
        setSelectedAnimationId(clone.id);
    };

    const moveSelectedAnimation = (direction: -1 | 1) => {
        const target = selectedIndex + direction;
        if (selectedIndex < 0 || target < 0 || target >= draft.animations.length) return;
        const animations = [...draft.animations];
        [animations[selectedIndex], animations[target]] = [animations[target], animations[selectedIndex]];
        setDraft({...draft, animations});
    };

    const selectAnimationAt = (index: number) => {
        if (draft.animations.length === 0) return;
        const target = index < 0 ? draft.animations.length - 1 : index;
        setSelectedAnimationId(draft.animations[target]?.id ?? null);
    };

    const selectAnimationOffset = (offset: number) => {
        if (draft.animations.length === 0) return;
        const current = selectedIndex >= 0 ? selectedIndex : 0;
        const next = (current + offset + draft.animations.length) % draft.animations.length;
        setSelectedAnimationId(draft.animations[next].id);
    };

    const importFolder = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = '';
        if (files.length === 0) return;
        setError('');
        setNotice('');
        const specFile = files.find((file) => /(^|\/)pet\.json$/i.test(file.webkitRelativePath || file.name));
        if (!specFile) {
            setError(t('pet.studio.importNoSpec'));
            return;
        }
        let spec: PetSpecDto;
        try {
            spec = JSON.parse(await specFile.text()) as PetSpecDto;
        } catch {
            setError(t('pet.studio.importBadSpec'));
            return;
        }
        const specPath = specFile.webkitRelativePath || specFile.name;
        const slash = specPath.lastIndexOf('/');
        const root = slash >= 0 ? specPath.slice(0, slash + 1) : '';
        const lookup = new Map<string, File>();
        for (const file of files) {
            const path = file.webkitRelativePath || file.name;
            lookup.set(path.startsWith(root) ? path.slice(root.length) : path, file);
        }
        const inputs: PetAssetInputDto[] = [];
        const missing: string[] = [];
        const add = async (file: string, kind: PetAssetInputDto['kind']) => {
            const found = lookup.get(file);
            if (!found) {
                missing.push(file);
                return;
            }
            const dataBase64 = await readFileBase64(found);
            if (!dataBase64) missing.push(file);
            else inputs.push({file, kind, dataBase64});
        };
        if (spec.atlas) await add(spec.atlas, 'sprite');
        for (const asset of spec.assets ?? []) await add(asset.file, asset.kind);
        if (missing.length > 0) {
            setError(t('pet.studio.importMissing', {files: missing.join(', ')}));
            return;
        }
        const next = draftFromSpec(spec, inputs);
        setDraft(next);
        setSelectedAnimationId(next.animations[0]?.id ?? null);
        setNotice(t('pet.studio.importDone', {name: next.name}));
    };

    const menus = buildPetStudioMenus(t, {
        layoutMode,
        sceneOpen: dock.layout.open.scene,
        filesOpen: dock.layout.open.filesystem,
        sidebarLeftVisible: openCardsOnSide(dock.layout, 'left').length > 0,
        sidebarRightVisible: openCardsOnSide(dock.layout, 'right').length > 0,
        animationCount: draft.animations.length,
        selectedIndex,
        maximized,
        windowControlsEnabled: isTauri,
    });

    const menuHandlers: Record<string, () => void> = {
        'file.newDraft': newDraft,
        'file.loadCurrent': requestLoadCurrent,
        'file.import': () => folderInput.current?.click(),
        'file.save': () => void saveNow(),
        'file.reload': () => void reloadDraft(),
        'file.exportDir': () => void chooseExportDir(),
        'file.export': () => void requestExport(),
        'file.close': () => void windowService.close(),
        'edit.addAnimation': addAnimation,
        'edit.addBehavior': addBehavior,
        'edit.removeAnimation': removeSelectedAnimation,
        'edit.clear': newDraft,
        'view.engine': () => setLayoutMode('engine'),
        'view.code': () => setLayoutMode('code'),
        'view.scene': () => dock.toggleOpen('scene'),
        'view.files': () => dock.toggleOpen('filesystem'),
        'view.sidebarLeft': () => dock.toggleSide('left'),
        'view.sidebarRight': () => dock.toggleSide('right'),
        'view.reset': dock.resetLayout,
        'navigate.next': () => selectAnimationOffset(1),
        'navigate.prev': () => selectAnimationOffset(-1),
        'navigate.first': () => selectAnimationAt(0),
        'navigate.last': () => selectAnimationAt(-1),
        'build.validate': () => void runValidate(),
        'build.install': () => void runInstall(),
        'refactor.duplicate': duplicateSelectedAnimation,
        'refactor.up': () => moveSelectedAnimation(-1),
        'refactor.down': () => moveSelectedAnimation(1),
        'run.show': () => void windowService.showPetWindow(),
        'run.hide': () => void windowService.hidePetWindow(),
        'window.minimize': () => void windowService.minimize(),
        'window.maximize': () => {
            void windowService.toggleMaximize();
            setMaximized((value) => !value);
        },
        'window.close': () => void windowService.close(),
    };

    const onCommand = (id: string) => menuHandlers[id]?.();

    return (
        <div className={styles.root}>
            {/* 菜单「导入文件夹」的隐藏入口；webkitdirectory 由浏览器隐式支持 */}
            <input
                ref={folderInput}
                className={styles.hiddenInput}
                type="file"
                multiple
                onChange={(event) => void importFolder(event)}
            />
            <TMBLayout
                config={{
                    gap: 0,
                    top: {size: 'fixed', value: 40, resizable: false, scroll: false},
                    main: {size: 'ratio', value: 1},
                    bottom: {size: 'fixed', value: 24, resizable: false, scroll: false},
                }}
                top={
                    <header className={styles.topBar} data-tauri-drag-region="deep">
                        <span className={styles.brand} aria-hidden="true">
                            <img src="/logo.png" alt=""/>
                        </span>
                        <div className={styles.menuBarHost} data-no-drag>
                            <MenuBar
                                menus={menus}
                                onCommand={onCommand}
                                ariaLabel={t('pet.studio.menu.label')}
                            />
                        </div>
                        <span className={styles.windowTitle}>
                            {draft.name || t('pet.studio.unnamed')} — Pet Studio
                        </span>
                        <div className={styles.dragSpacer} data-tauri-drag-region="deep"/>
                        <div className={styles.windowControls}>
                            <Toolbar
                                items={[]}
                                windowControls
                                windowControlsEnabled={isTauri}
                                maximized={maximized}
                                onMinimizeClick={() => void windowService.minimize()}
                                onMaximizeClick={() => {
                                    void windowService.toggleMaximize();
                                    setMaximized((value) => !value);
                                }}
                                onCloseClick={() => void windowService.close()}
                            />
                        </div>
                    </header>
                }
                main={
                    <div className={styles.mainArea}>
                        {(error || notice) && (
                            <div className={styles.noticeBar}>
                                {error && <span className={styles.error}>{error}</span>}
                                {notice && <span className={styles.muted}>{notice}</span>}
                            </div>
                        )}
                        <div className={styles.editorHost}>
                            <VisualEditor
                                draft={draft}
                                selectedAnimationId={selectedAnimationId}
                                onSelectAnimation={setSelectedAnimationId}
                                layoutMode={layoutMode}
                                onLayoutModeChange={setLayoutMode}
                                dock={dock.layout}
                                onActivateCard={dock.activateCard}
                                onCloseCard={dock.closeCard}
                                onMoveItem={dock.moveItem}
                                onAddAnimation={addAnimation}
                                onPreview={() => void windowService.showPetWindow()}
                            />
                        </div>
                    </div>
                }
                bottom={
                    <footer className={styles.statusBar}>
                        <span className={styles.statusPath}>{draft.id} · pet.json</span>
                        <span>{t('pet.studio.animationsCount', {count: draft.animations.length})}</span>
                        <span>{t('pet.studio.assetsCount', {count: draft.assets.length})}</span>
                        <span>{layoutMode === 'engine' ? t('pet.studio.layoutEngine') : t('pet.studio.layoutCode')}</span>
                        <span className={styles.statusSpacer}/>
                        <span className={styles.statusMeta}>UTF-8</span>
                        <span className={styles.statusMeta}>LF</span>
                        <span className={styles.statusMeta}>2 spaces</span>
                        <span className={styles.statusExport} title={exportDir || undefined}>
                            {exportDir
                                ? `${t('pet.studio.exportDir')}: ${exportDir}`
                                : t('pet.studio.menu.noExportDir')}
                        </span>
                        {savedAt && (
                            <span>{t('pet.studio.saved', {time: new Date(savedAt).toLocaleTimeString()})}</span>
                        )}
                    </footer>
                }
            />
            <ConfirmHost/>
        </div>
    );
}

export default PetDevPanelApp;
