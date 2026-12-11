import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ConfirmHost} from '../../components/ui/dialog';
import {TMBLayout} from '../../components/layout';
import {PathField} from '../../components/ui/path-field';
import {useConfirm} from '../../hooks/useConfirm';
import {petService, windowService} from '../../services';
import type {PetAssetInputDto, PetSpecDto} from '../../services';
import {
    assetPayload,
    atlasPayload,
    emptyDraft,
    newId,
    readFileBase64,
    toSpecText,
    type BondTier,
    type DraftAnimation,
    type DraftBehavior,
    type DraftPet,
} from './draft';
import {clearDraft as clearStoredDraft, loadDraft, saveDraft} from './draft-store';
import {VisualEditor} from './visual-editor';
import styles from './pet-dev-panel.module.css';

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
 * Pet Studio：可视化编辑 `pet.json`，不预设动画名或交互槽位。
 *
 * 窗口只负责编辑与输出；校验/导出/安装仍走 pet-core，不在前端复制一套规则。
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
    const folderInput = useRef<HTMLInputElement>(null);

    useEffect(() => {
        folderInput.current?.setAttribute('webkitdirectory', '');
        folderInput.current?.setAttribute('directory', '');
    }, []);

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

    useEffect(() => {
        if (!loaded) return;
        const timer = window.setTimeout(() => {
            void saveDraft(draft).then((ok) => {
                if (ok) setSavedAt(Date.now());
            });
        }, 600);
        return () => window.clearTimeout(timer);
    }, [loaded, draft]);

    const specText = toSpecText(draft);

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

    const doExport = async () => {
        if (!exportDir) {
            setError(t('pet.studio.exportDirRequired'));
            return;
        }
        setBusy(true);
        setError('');
        setNotice('');
        const result = await petService.export(
            exportDir,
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

    const runExport = () => {
        if (!exportDir) {
            setError(t('pet.studio.exportDirRequired'));
            return;
        }
        confirm({
            titleKey: 'pet.studio.exportTitle',
            descKey: 'pet.studio.exportDesc',
            onConfirm: () => void doExport(),
        });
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

    return (
        <div className={styles.root}>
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
                    top: {size: 'fixed', value: 46, resizable: false, scroll: false},
                    main: {size: 'ratio', value: 1},
                    bottom: {size: 'fixed', value: 24, resizable: false, scroll: false},
                }}
                top={
                    <header className={styles.topBar}>
                        <div className={styles.brand}>
                            <strong>Pet Studio</strong>
                            <span>{draft.name || t('pet.studio.unnamed')}</span>
                        </div>
                        <div className={styles.headerActions}>
                            <button
                                type="button"
                                className={styles.button}
                                data-active={layoutMode === 'engine'}
                                onClick={() => setLayoutMode('engine')}
                            >
                                {t('pet.studio.layoutEngine')}
                            </button>
                            <button
                                type="button"
                                className={styles.button}
                                data-active={layoutMode === 'code'}
                                onClick={() => setLayoutMode('code')}
                            >
                                {t('pet.studio.layoutCode')}
                            </button>
                            <span className={styles.separator}/>
                            <button type="button" className={styles.button} disabled={busy}
                                    onClick={() => folderInput.current?.click()}>
                                {t('pet.studio.importFolder')}
                            </button>
                            <button type="button" className={styles.button} disabled={busy}
                                    onClick={() => void windowService.showPetWindow()}>
                                {t('pet.studio.preview')}
                            </button>
                            <button type="button" className={styles.button} disabled={busy} onClick={requestLoadCurrent}>
                                {t('pet.studio.loadCurrent')}
                            </button>
                            <button type="button" className={styles.button} disabled={busy} onClick={newDraft}>
                                {t('pet.studio.new')}
                            </button>
                            <span className={styles.separator}/>
                            <button type="button" className={styles.button} disabled={busy}
                                    onClick={() => void runValidate()}>
                                {t('pet.studio.validate')}
                            </button>
                            <button type="button" className={styles.button} disabled={busy || !exportDir}
                                    onClick={runExport}>
                                {t('pet.studio.export')}
                            </button>
                            <button type="button" className={styles.primary} disabled={busy}
                                    onClick={() => void runInstall()}>
                                {t('pet.studio.install')}
                            </button>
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
                                onChange={setDraft}
                                selectedAnimationId={selectedAnimationId}
                                onSelectAnimation={setSelectedAnimationId}
                                layoutMode={layoutMode}
                            />
                        </div>
                        <div className={styles.output}>
                            <PathField
                                scope="pet"
                                value={exportDir}
                                onChange={setExportDir}
                                requireWritable
                                label={t('pet.studio.exportDir')}
                                pickerTitle={t('pet.studio.exportDir')}
                            />
                        </div>
                    </div>
                }
                bottom={
                    <footer className={styles.statusBar}>
                        <span>{draft.id}</span>
                        <span>{t('pet.studio.animationsCount', {count: draft.animations.length})}</span>
                        <span>{t('pet.studio.assetsCount', {count: draft.assets.length})}</span>
                        <span className={styles.statusSpacer}/>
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
