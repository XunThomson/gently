import {useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {EmptyState} from '../../components/ui/empty-state';
import {SectionHeader} from '../../components/ui/section-header';
import {LMRLayout} from '../../components/layout';
import {AnimationTimeline} from './animation-timeline';
import {RuntimeViewport} from './runtime-viewport';
import {
    ACTION_KINDS,
    CONDITION_KINDS,
    atlasUrl,
    dataUrl,
    kindFromFileName,
    newAnimation,
    newBehavior,
    newId,
    newTransition,
    readFileBase64,
    type ActionKind,
    type BondTier,
    type ConditionKind,
    type DraftAnimation,
    type DraftAsset,
    type DraftBehavior,
    type DraftLayout,
    type DraftPet,
    type DraftTransition,
    type Motion,
} from './draft';
import styles from './pet-dev-panel.module.css';

const CONDITION_KEYS: Record<ConditionKind, string> = {
    idle: 'pet.studio.cond.idle',
    playing: 'pet.studio.cond.playing',
    silentFor: 'pet.studio.cond.silentFor',
    lyricActive: 'pet.studio.cond.lyricActive',
    pointerNear: 'pet.studio.cond.pointerNear',
    clicked: 'pet.studio.cond.clicked',
    trackChanged: 'pet.studio.cond.trackChanged',
    hungry: 'pet.studio.cond.hungry',
    bondAtLeast: 'pet.studio.cond.bondAtLeast',
    walking: 'pet.studio.cond.walking',
};

const ACTION_KEYS: Record<ActionKind, string> = {
    play: 'pet.studio.act.play',
    say: 'pet.studio.act.say',
    face: 'pet.studio.act.face',
    anchor: 'pet.studio.act.anchor',
};

const TIERS: BondTier[] = ['shy', 'friendly', 'close', 'devoted'];
const TIER_KEYS: Record<BondTier, string> = {
    shy: 'pet.studio.tier.shy',
    friendly: 'pet.studio.tier.friendly',
    close: 'pet.studio.tier.close',
    devoted: 'pet.studio.tier.devoted',
};
const MOTIONS: Array<{value: Motion | ''; key: string}> = [
    {value: '', key: 'pet.studio.motionMode.inherit'},
    {value: 'none', key: 'pet.studio.motionMode.none'},
    {value: 'walk', key: 'pet.studio.motionMode.walk'},
    {value: 'crawl', key: 'pet.studio.motionMode.crawl'},
];

interface Props {
    draft: DraftPet;
    onChange: (draft: DraftPet) => void;
    selectedAnimationId: string | null;
    onSelectAnimation: (id: string | null) => void;
    layoutMode?: 'engine' | 'code';
}

function uniqueFileName(existing: string[], requested: string): string {
    if (!existing.includes(requested)) return requested;
    const dot = requested.lastIndexOf('.');
    const stem = dot > 0 ? requested.slice(0, dot) : requested;
    const ext = dot > 0 ? requested.slice(dot) : '';
    let index = 2;
    while (existing.includes(`${stem}-${index}${ext}`)) index += 1;
    return `${stem}-${index}${ext}`;
}

export function VisualEditor({
    draft,
    onChange,
    selectedAnimationId,
    onSelectAnimation,
    layoutMode = 'engine',
}: Props) {
    const {t} = useTranslation();
    const assetInput = useRef<HTMLInputElement>(null);
    const atlasInput = useRef<HTMLInputElement>(null);
    const [assetError, setAssetError] = useState('');
    const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
    const [dragOver, setDragOver] = useState(false);

    const selectedAnimation =
        draft.animations.find((animation) => animation.id === selectedAnimationId) ??
        draft.animations[0] ??
        null;
    const selectedAsset =
        draft.assets.find((asset) => asset.id === selectedAssetId) ??
        (selectedAnimation?.mediaFile
            ? draft.assets.find((asset) => asset.file === selectedAnimation.mediaFile)
            : undefined) ??
        draft.assets[0] ??
        null;

    const update = (patch: Partial<DraftPet>) => onChange({...draft, ...patch});

    const updateAnimation = (id: string, patch: Partial<DraftAnimation>) => {
        const previous = draft.animations.find((animation) => animation.id === id);
        const animations = draft.animations.map((animation) =>
            animation.id === id ? {...animation, ...patch} : animation,
        );
        let behaviors = draft.behaviors;
        if (previous && patch.name !== undefined && patch.name !== previous.name) {
            behaviors = behaviors.map((behavior) =>
                behavior.then.kind === 'play' && behavior.then.animation === previous.name
                    ? {...behavior, then: {...behavior.then, animation: patch.name ?? ''}}
                    : behavior,
            );
        }
        onChange({...draft, animations, behaviors});
    };

    const updateBehavior = (id: string, patch: Partial<DraftBehavior>) => {
        update({
            behaviors: draft.behaviors.map((behavior) =>
                behavior.id === id ? {...behavior, ...patch} : behavior,
            ),
        });
    };

    const updateLayout = (patch: Partial<DraftLayout>) => {
        update({layout: {...draft.layout, ...patch, autoFit: false}});
    };

    const updateTransition = (id: string, patch: Partial<DraftTransition>) => {
        update({
            transitions: draft.transitions.map((transition) =>
                transition.id === id ? {...transition, ...patch} : transition,
            ),
        });
    };

    const buildAsset = async (file: File | null): Promise<DraftAsset | null> => {
        setAssetError('');
        if (!file) return null;
        const kind = kindFromFileName(file.name);
        if (!kind) {
            setAssetError(t('pet.studio.errorType'));
            return null;
        }
        if (file.size > 8 * 1024 * 1024) {
            setAssetError(t('pet.studio.errorSize'));
            return null;
        }
        const dataBase64 = await readFileBase64(file);
        if (!dataBase64) {
            setAssetError(t('pet.studio.errorRead'));
            return null;
        }
        const fileNames = draft.assets.map((asset) => asset.file);
        if (draft.atlas) fileNames.push(draft.atlas.file);
        return {
            id: newId('asset'),
            file: uniqueFileName(fileNames, file.name),
            kind,
            dataBase64,
            size: file.size,
        };
    };

    const bindAsset = (asset: DraftAsset, base: DraftPet = draft) => {
        if (selectedAnimation) {
            onChange({
                ...base,
                animations: base.animations.map((animation) =>
                    animation.id === selectedAnimation.id
                        ? {...animation, mediaFile: asset.file, frames: '1'}
                        : animation,
                ),
            });
            setSelectedAssetId(asset.id);
            return;
        }
        const stem = asset.file.replace(/\.[^.]+$/, '') || t('pet.studio.unnamed');
        const animation = {
            ...newAnimation(base.animations.length + 1),
            name: stem,
            mediaFile: asset.file,
            frames: '1',
        };
        onChange({...base, animations: [...base.animations, animation]});
        setSelectedAssetId(asset.id);
        onSelectAnimation(animation.id);
    };

    const uploadAsset = async (file: File | null) => {
        const asset = await buildAsset(file);
        if (!asset) return;
        update({assets: [...draft.assets, asset]});
        setSelectedAssetId(asset.id);
    };

    const dropAsset = (event: React.DragEvent) => {
        event.preventDefault();
        setDragOver(false);
        const id = event.dataTransfer.getData('application/x-gently-pet-asset');
        const asset = draft.assets.find((item) => item.id === id);
        if (asset) {
            bindAsset(asset);
            return;
        }
        const file = event.dataTransfer.files?.[0];
        if (!file) return;
        void buildAsset(file).then((created) => {
            if (!created) return;
            bindAsset(created, {...draft, assets: [...draft.assets, created]});
        });
    };

    const uploadAtlas = async (file: File | null) => {
        setAssetError('');
        if (!file) return;
        const lower = file.name.toLowerCase();
        const kind = lower.endsWith('.webp') ? 'webp' : lower.endsWith('.png') ? 'png' : null;
        if (!kind) {
            setAssetError(t('pet.studio.errorAtlasType'));
            return;
        }
        if (file.size > 8 * 1024 * 1024) {
            setAssetError(t('pet.studio.errorSize'));
            return;
        }
        const dataBase64 = await readFileBase64(file);
        if (!dataBase64) {
            setAssetError(t('pet.studio.errorRead'));
            return;
        }
        const fileNames = draft.assets.map((asset) => asset.file);
        const name = uniqueFileName(fileNames, file.name);
        update({atlas: {file: name, dataBase64, size: file.size, kind}});
    };

    const removeAsset = (asset: DraftAsset) => {
        update({
            assets: draft.assets.filter((item) => item.id !== asset.id),
            animations: draft.animations.map((animation) =>
                animation.mediaFile === asset.file ? {...animation, mediaFile: ''} : animation,
            ),
        });
        if (selectedAssetId === asset.id) setSelectedAssetId(null);
    };

    const removeAnimation = (animation: DraftAnimation) => {
        update({
            animations: draft.animations.filter((item) => item.id !== animation.id),
            behaviors: draft.behaviors.map((behavior) =>
                behavior.then.kind === 'play' && behavior.then.animation === animation.name
                    ? {...behavior, then: {...behavior.then, animation: ''}}
                    : behavior,
            ),
        });
        if (selectedAnimationId === animation.id) onSelectAnimation(null);
    };

    const moveAnimation = (index: number, direction: -1 | 1) => {
        const target = index + direction;
        if (target < 0 || target >= draft.animations.length) return;
        const next = [...draft.animations];
        [next[index], next[target]] = [next[target], next[index]];
        update({animations: next});
    };

    const removeBehavior = (behavior: DraftBehavior) => {
        update({behaviors: draft.behaviors.filter((item) => item.id !== behavior.id)});
    };

    const moveBehavior = (index: number, direction: -1 | 1) => {
        const target = index + direction;
        if (target < 0 || target >= draft.behaviors.length) return;
        const next = [...draft.behaviors];
        [next[index], next[target]] = [next[target], next[index]];
        update({behaviors: next});
    };

    const viewportNode = selectedAnimation ? (
        <div
            className={styles.viewportDrop}
            data-drag-over={dragOver}
            onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'copy';
                setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={dropAsset}
        >
            <RuntimeViewport
                animation={selectedAnimation}
                animationIndex={Math.max(0, draft.animations.findIndex((item) => item.id === selectedAnimation.id))}
                assets={draft.assets}
                atlas={draft.atlas}
                layout={draft.layout}
                onFitChange={(patch) => updateAnimation(selectedAnimation.id, patch)}
                onDurationChange={(durations) =>
                    updateAnimation(selectedAnimation.id, {frameDurations: durations})
                }
                onFixLayout={(frameWidth, frameHeight) =>
                    update({
                        layout: {
                            ...draft.layout,
                            enabled: true,
                            autoFit: false,
                            frameWidth: String(frameWidth),
                            frameHeight: String(frameHeight),
                        },
                    })
                }
                onLayoutChange={updateLayout}
            />
            {dragOver && <div className={styles.dropHint}>{t('pet.studio.dropHint')}</div>}
        </div>
    ) : null;

    return (
        <div className={styles.editorShell}>
            <LMRLayout
                config={{
                    gap: layoutMode === 'engine' ? 8 : 4,
                    left: {
                        size: 'fixed',
                        value: layoutMode === 'engine' ? 280 : 232,
                        min: 200,
                        max: 380,
                        resizable: true,
                    },
                    main: {size: 'ratio', value: 1},
                    right: {
                        size: 'fixed',
                        value: layoutMode === 'engine' ? 360 : 304,
                        min: 280,
                        max: 460,
                        resizable: true,
                    },
                }}
                left={
            <aside className={styles.rail}>
                <section className={styles.railSection}>
                    <SectionHeader
                        title={t('pet.studio.assets')}
                        extra={
                            <button type="button" className={styles.smallButton} onClick={() => assetInput.current?.click()}>
                                {t('pet.studio.add')}
                            </button>
                        }
                    />
                    <input
                        ref={assetInput}
                        className={styles.hiddenInput}
                        type="file"
                        accept=".gif,.webp,.png,image/gif,image/webp,image/png"
                        onChange={(event) => {
                            void uploadAsset(event.target.files?.[0] ?? null);
                            event.target.value = '';
                        }}
                    />
                    {draft.assets.length === 0 ? (
                        <p className={styles.muted}>{t('pet.studio.noAssets')}</p>
                    ) : (
                        <ul className={styles.list}>
                            {draft.assets.map((asset) => (
                                <li key={asset.id}>
                                    <button
                                        type="button"
                                        className={styles.listItem}
                                        data-active={selectedAsset?.id === asset.id}
                                        draggable
                                        onDragStart={(event) => {
                                            event.dataTransfer.setData('application/x-gently-pet-asset', asset.id);
                                            event.dataTransfer.effectAllowed = 'copy';
                                        }}
                                        onClick={() => setSelectedAssetId(asset.id)}
                                    >
                                        <span className={styles.listName}>{asset.file}</span>
                                        <span className={styles.listMeta}>{asset.kind}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {selectedAsset && (
                        <div className={styles.assetPreview}>
                            <img src={dataUrl(selectedAsset)} alt={selectedAsset.file}/>
                            <div className={styles.assetMeta}>
                                <span>{Math.max(1, Math.round(selectedAsset.size / 1024))} KB</span>
                                <button type="button" className={styles.linkButton} onClick={() => removeAsset(selectedAsset)}>
                                    {t('pet.studio.remove')}
                                </button>
                            </div>
                        </div>
                    )}

                    <SectionHeader title={t('pet.studio.atlas')}/>
                    <input
                        ref={atlasInput}
                        className={styles.hiddenInput}
                        type="file"
                        accept=".png,.webp,image/png,image/webp"
                        onChange={(event) => {
                            void uploadAtlas(event.target.files?.[0] ?? null);
                            event.target.value = '';
                        }}
                    />
                    {draft.atlas ? (
                        <div className={styles.assetPreview}>
                            <img src={atlasUrl(draft.atlas)} alt={draft.atlas.file}/>
                            <div className={styles.assetMeta}>
                                <span className={styles.listName}>{draft.atlas.file}</span>
                                <button type="button" className={styles.linkButton} onClick={() => update({atlas: null})}>
                                    {t('pet.studio.remove')}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button type="button" className={styles.secondaryButton} onClick={() => atlasInput.current?.click()}>
                            {t('pet.studio.uploadAtlas')}
                        </button>
                    )}
                </section>

                <section className={styles.railSection}>
                    <SectionHeader
                        title={t('pet.studio.animations')}
                        extra={
                            <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() => {
                                    const animation = newAnimation(draft.animations.length + 1);
                                    update({animations: [...draft.animations, animation]});
                                    onSelectAnimation(animation.id);
                                }}
                            >
                                {t('pet.studio.add')}
                            </button>
                        }
                    />
                    {draft.animations.length === 0 ? (
                        <p className={styles.muted}>{t('pet.studio.noAnimations')}</p>
                    ) : (
                        <ul className={styles.list}>
                            {draft.animations.map((animation, index) => (
                                <li key={animation.id}>
                                    <button
                                        type="button"
                                        className={styles.listItem}
                                        data-active={selectedAnimation?.id === animation.id}
                                        onClick={() => onSelectAnimation(animation.id)}
                                    >
                                        <span className={styles.listName}>{animation.name || t('pet.studio.unnamed')}</span>
                                        <span className={styles.listMeta}>
                                            {animation.mediaFile || (draft.atlas ? `row ${animation.row || '—'}` : '—')}
                                        </span>
                                    </button>
                                    <div className={styles.rowActions}>
                                        <button type="button" className={styles.iconMini} onClick={() => moveAnimation(index, -1)} aria-label={t('pet.studio.up')}>↑</button>
                                        <button type="button" className={styles.iconMini} onClick={() => moveAnimation(index, 1)} aria-label={t('pet.studio.down')}>↓</button>
                                        <button type="button" className={styles.iconMini} onClick={() => removeAnimation(animation)} aria-label={t('pet.studio.remove')}>×</button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </aside>
                }
                main={
                    <main className={styles.center}>
                        {viewportNode}
                        <AnimationTimeline
                            draft={draft}
                            selectedAnimationId={selectedAnimation?.id ?? null}
                            onSelectAnimation={onSelectAnimation}
                        />
                    </main>
                }
                right={
            <aside className={styles.inspector}>
                {assetError && <p className={styles.error}>{assetError}</p>}

                <section className={styles.card}>
                    <SectionHeader title={t('pet.studio.meta')}/>
                    <div className={styles.fieldGrid}>
                        <label className={styles.field}>
                            <span>{t('pet.studio.petId')}</span>
                            <input value={draft.id} onChange={(event) => update({id: event.target.value})}/>
                        </label>
                        <label className={styles.field}>
                            <span>{t('pet.studio.name')}</span>
                            <input value={draft.name} onChange={(event) => update({name: event.target.value})}/>
                        </label>
                        <label className={styles.field}>
                            <span>{t('pet.studio.version')}</span>
                            <input value={draft.version} onChange={(event) => update({version: event.target.value})}/>
                        </label>
                        <label className={styles.field}>
                            <span>{t('pet.studio.author')}</span>
                            <input value={draft.author} onChange={(event) => update({author: event.target.value})}/>
                        </label>
                        <label className={styles.field}>
                            <span>{t('pet.studio.minCore')}</span>
                            <input value={draft.minPetCoreVersion} onChange={(event) => update({minPetCoreVersion: event.target.value})}/>
                        </label>
                    </div>
                </section>

                <section className={styles.card}>
                    <SectionHeader title={t('pet.studio.animation')}/>
                    {selectedAnimation ? (
                        <>
                            <div className={styles.fieldGrid}>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.animationName')}</span>
                                    <input
                                        value={selectedAnimation.name}
                                        onChange={(event) => updateAnimation(selectedAnimation.id, {name: event.target.value})}
                                    />
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.frames')}</span>
                                    <input
                                        type="number"
                                        min={1}
                                        disabled={Boolean(selectedAnimation.mediaFile)}
                                        value={selectedAnimation.frames}
                                        onChange={(event) => updateAnimation(selectedAnimation.id, {frames: event.target.value})}
                                    />
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.frameMs')}</span>
                                    <input
                                        type="number"
                                        min={1}
                                        value={selectedAnimation.frameMs}
                                        onChange={(event) => updateAnimation(selectedAnimation.id, {frameMs: event.target.value})}
                                    />
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.motionLabel')}</span>
                                    <select
                                        value={selectedAnimation.motion}
                                        onChange={(event) =>
                                            updateAnimation(selectedAnimation.id, {motion: event.target.value as Motion | ''})
                                        }
                                    >
                                        {MOTIONS.map((motion) => (
                                            <option key={motion.value || 'inherit'} value={motion.value}>
                                                {t(motion.key)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.media')}</span>
                                    <select
                                        value={selectedAnimation.mediaFile}
                                        onChange={(event) =>
                                            updateAnimation(selectedAnimation.id, {
                                                mediaFile: event.target.value,
                                                frames: event.target.value ? '1' : selectedAnimation.frames,
                                            })
                                        }
                                    >
                                        <option value="">{t('pet.studio.noMedia')}</option>
                                        {draft.assets.map((asset) => (
                                            <option key={asset.id} value={asset.file}>
                                                {asset.file}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {draft.atlas && !selectedAnimation.mediaFile && (
                                    <label className={styles.field}>
                                        <span>{t('pet.studio.row')}</span>
                                        <input
                                            type="number"
                                            min={0}
                                            value={selectedAnimation.row}
                                            onChange={(event) => updateAnimation(selectedAnimation.id, {row: event.target.value})}
                                        />
                                    </label>
                                )}
                                <label className={styles.checkField}>
                                    <input
                                        type="checkbox"
                                        checked={selectedAnimation.loop}
                                        onChange={(event) => updateAnimation(selectedAnimation.id, {loop: event.target.checked})}
                                    />
                                    <span>{t('pet.studio.loop')}</span>
                                </label>
                            </div>
                            <details className={styles.details}>
                                <summary>{t('pet.studio.fit')}</summary>
                                <div className={styles.fieldGrid}>
                                    <label className={styles.field}>
                                        <span>{t('pet.studio.scale')}</span>
                                        <input
                                            type="number"
                                            step="0.01"
                                            value={selectedAnimation.fitScale}
                                            onChange={(event) => updateAnimation(selectedAnimation.id, {fitScale: event.target.value})}
                                        />
                                    </label>
                                    <label className={styles.field}>
                                        <span>{t('pet.studio.offsetX')}</span>
                                        <input
                                            type="number"
                                            value={selectedAnimation.fitOffsetX}
                                            onChange={(event) => updateAnimation(selectedAnimation.id, {fitOffsetX: event.target.value})}
                                        />
                                    </label>
                                    <label className={styles.field}>
                                        <span>{t('pet.studio.offsetY')}</span>
                                        <input
                                            type="number"
                                            value={selectedAnimation.fitOffsetY}
                                            onChange={(event) => updateAnimation(selectedAnimation.id, {fitOffsetY: event.target.value})}
                                        />
                                    </label>
                                    <label className={styles.field}>
                                        <span>{t('pet.studio.anchorX')}</span>
                                        <input
                                            type="number"
                                            min={0}
                                            max={1}
                                            step="0.01"
                                            value={selectedAnimation.anchorX}
                                            onChange={(event) => updateAnimation(selectedAnimation.id, {anchorX: event.target.value})}
                                        />
                                    </label>
                                    <label className={styles.field}>
                                        <span>{t('pet.studio.anchorY')}</span>
                                        <input
                                            type="number"
                                            min={0}
                                            max={1}
                                            step="0.01"
                                            value={selectedAnimation.anchorY}
                                            onChange={(event) => updateAnimation(selectedAnimation.id, {anchorY: event.target.value})}
                                        />
                                    </label>
                                </div>
                            </details>
                            {selectedAnimation.mediaFile && (
                                <div className={styles.inlinePreview}>
                                    {(() => {
                                        const asset = draft.assets.find((item) => item.file === selectedAnimation.mediaFile);
                                        return asset ? <img src={dataUrl(asset)} alt={asset.file}/> : null;
                                    })()}
                                </div>
                            )}
                        </>
                    ) : (
                        <EmptyState title={t('pet.studio.noAnimations')}/>
                    )}
                </section>

                <section className={styles.card}>
                    <SectionHeader title={t('pet.studio.atlasSettings')}/>
                    <label className={styles.checkField}>
                        <input
                            type="checkbox"
                            checked={draft.layout.enabled}
                            onChange={(event) => update({layout: {...draft.layout, enabled: event.target.checked}})}
                        />
                        <span>{t('pet.studio.enableLayout')}</span>
                    </label>
                    {draft.layout.enabled && (
                        <>
                            <label className={styles.checkField}>
                                <input
                                    type="checkbox"
                                    checked={draft.layout.autoFit}
                                    onChange={(event) => update({layout: {...draft.layout, autoFit: event.target.checked}})}
                                />
                                <span>{t('pet.studio.autoFit')}</span>
                            </label>
                            <div className={styles.fieldGrid}>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.frameWidth')}</span>
                                    <input value={draft.layout.frameWidth} onChange={(event) => updateLayout({frameWidth: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.frameHeight')}</span>
                                    <input value={draft.layout.frameHeight} onChange={(event) => updateLayout({frameHeight: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.columns')}</span>
                                    <input value={draft.layout.columns} onChange={(event) => updateLayout({columns: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.rows')}</span>
                                    <input value={draft.layout.rows} onChange={(event) => updateLayout({rows: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.offsetX')}</span>
                                    <input value={draft.layout.offsetX} onChange={(event) => updateLayout({offsetX: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.offsetY')}</span>
                                    <input value={draft.layout.offsetY} onChange={(event) => updateLayout({offsetY: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.spacingX')}</span>
                                    <input value={draft.layout.spacingX} onChange={(event) => updateLayout({spacingX: event.target.value})}/>
                                </label>
                                <label className={styles.field}>
                                    <span>{t('pet.studio.spacingY')}</span>
                                    <input value={draft.layout.spacingY} onChange={(event) => updateLayout({spacingY: event.target.value})}/>
                                </label>
                            </div>
                        </>
                    )}
                    <label className={styles.checkField}>
                        <input
                            type="checkbox"
                            checked={draft.look.enabled}
                            onChange={(event) => update({look: {...draft.look, enabled: event.target.checked}})}
                        />
                        <span>{t('pet.studio.enableLook')}</span>
                    </label>
                    {draft.look.enabled && (
                        <div className={styles.fieldGrid}>
                            <label className={styles.field}>
                                <span>{t('pet.studio.firstRow')}</span>
                                <input value={draft.look.first} onChange={(event) => update({look: {...draft.look, first: event.target.value}})}/>
                            </label>
                            <label className={styles.field}>
                                <span>{t('pet.studio.secondRow')}</span>
                                <input value={draft.look.second} onChange={(event) => update({look: {...draft.look, second: event.target.value}})}/>
                            </label>
                        </div>
                    )}
                </section>

                <section className={styles.card}>
                    <SectionHeader
                        title={t('pet.studio.behaviors')}
                        extra={
                            <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() => update({behaviors: [...draft.behaviors, newBehavior()]})}
                            >
                                {t('pet.studio.add')}
                            </button>
                        }
                    />
                    {draft.behaviors.length === 0 ? (
                        <p className={styles.muted}>{t('pet.studio.noBehaviors')}</p>
                    ) : (
                        <div className={styles.behaviorList}>
                            {draft.behaviors.map((behavior, index) => (
                                <div key={behavior.id} className={styles.behavior}>
                                    <div className={styles.behaviorHead}>
                                        <span>{t('pet.studio.behavior')} #{index + 1}</span>
                                        <div className={styles.rowActions}>
                                            <button type="button" className={styles.iconMini} onClick={() => moveBehavior(index, -1)} aria-label={t('pet.studio.up')}>↑</button>
                                            <button type="button" className={styles.iconMini} onClick={() => moveBehavior(index, 1)} aria-label={t('pet.studio.down')}>↓</button>
                                            <button type="button" className={styles.iconMini} onClick={() => removeBehavior(behavior)} aria-label={t('pet.studio.remove')}>×</button>
                                        </div>
                                    </div>
                                    <div className={styles.behaviorGrid}>
                                        <label className={styles.field}>
                                            <span>{t('pet.studio.when')}</span>
                                            <select
                                                value={behavior.when.kind}
                                                onChange={(event) =>
                                                    updateBehavior(behavior.id, {
                                                        when: {...behavior.when, kind: event.target.value as ConditionKind},
                                                    })
                                                }
                                            >
                                                {CONDITION_KINDS.map((kind) => (
                                                    <option key={kind} value={kind}>{t(CONDITION_KEYS[kind])}</option>
                                                ))}
                                            </select>
                                        </label>
                                        {behavior.when.kind === 'silentFor' && (
                                            <label className={styles.field}>
                                                <span>{t('pet.studio.ms')}</span>
                                                <input value={behavior.when.ms} onChange={(event) => updateBehavior(behavior.id, {when: {...behavior.when, ms: event.target.value}})}/>
                                            </label>
                                        )}
                                        {behavior.when.kind === 'bondAtLeast' && (
                                            <label className={styles.field}>
                                                <span>{t('pet.studio.tier')}</span>
                                                <select
                                                    value={behavior.when.tier}
                                                    onChange={(event) =>
                                                        updateBehavior(behavior.id, {when: {...behavior.when, tier: event.target.value as BondTier}})
                                                    }
                                                >
                                                    {TIERS.map((tier) => (
                                                        <option key={tier} value={tier}>{t(TIER_KEYS[tier])}</option>
                                                    ))}
                                                </select>
                                            </label>
                                        )}
                                        {behavior.when.kind === 'walking' && (
                                            <label className={styles.field}>
                                                <span>{t('pet.studio.direction')}</span>
                                                <select
                                                    value={behavior.when.dir}
                                                    onChange={(event) => updateBehavior(behavior.id, {when: {...behavior.when, dir: event.target.value}})}
                                                >
                                                    <option value="-1">{t('pet.studio.left')}</option>
                                                    <option value="1">{t('pet.studio.right')}</option>
                                                </select>
                                            </label>
                                        )}
                                        <label className={styles.field}>
                                            <span>{t('pet.studio.then')}</span>
                                            <select
                                                value={behavior.then.kind}
                                                onChange={(event) =>
                                                    updateBehavior(behavior.id, {
                                                        then: {...behavior.then, kind: event.target.value as ActionKind},
                                                    })
                                                }
                                            >
                                                {ACTION_KINDS.map((kind) => (
                                                    <option key={kind} value={kind}>{t(ACTION_KEYS[kind])}</option>
                                                ))}
                                            </select>
                                        </label>
                                        {behavior.then.kind === 'play' && (
                                            <>
                                                <label className={styles.field}>
                                                    <span>{t('pet.studio.animation')}</span>
                                                    <select
                                                        value={behavior.then.animation}
                                                        onChange={(event) =>
                                                            updateBehavior(behavior.id, {then: {...behavior.then, animation: event.target.value}})
                                                        }
                                                    >
                                                        <option value="">—</option>
                                                        {draft.animations.map((animation) => (
                                                            <option key={animation.id} value={animation.name}>{animation.name}</option>
                                                        ))}
                                                    </select>
                                                </label>
                                                <label className={styles.checkField}>
                                                    <input
                                                        type="checkbox"
                                                        checked={behavior.then.interrupt}
                                                        onChange={(event) =>
                                                            updateBehavior(behavior.id, {then: {...behavior.then, interrupt: event.target.checked}})
                                                        }
                                                    />
                                                    <span>{t('pet.studio.interrupt')}</span>
                                                </label>
                                            </>
                                        )}
                                        {behavior.then.kind === 'say' && (
                                            <label className={styles.field}>
                                                <span>{t('pet.studio.textKey')}</span>
                                                <input value={behavior.then.textKey} onChange={(event) => updateBehavior(behavior.id, {then: {...behavior.then, textKey: event.target.value}})}/>
                                            </label>
                                        )}
                                        {behavior.then.kind === 'face' && (
                                            <label className={styles.field}>
                                                <span>{t('pet.studio.direction')}</span>
                                                <select
                                                    value={behavior.then.dir}
                                                    onChange={(event) => updateBehavior(behavior.id, {then: {...behavior.then, dir: event.target.value}})}
                                                >
                                                    <option value="-1">{t('pet.studio.left')}</option>
                                                    <option value="1">{t('pet.studio.right')}</option>
                                                </select>
                                            </label>
                                        )}
                                        <label className={styles.field}>
                                            <span>{t('pet.studio.cooldown')}</span>
                                            <input
                                                type="number"
                                                min={0}
                                                value={behavior.cooldownMs}
                                                onChange={(event) => updateBehavior(behavior.id, {cooldownMs: event.target.value})}
                                            />
                                        </label>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <section className={styles.card}>
                    <SectionHeader
                        title={t('pet.studio.transitions')}
                        extra={
                            <button
                                type="button"
                                className={styles.smallButton}
                                onClick={() =>
                                    update({transitions: [...draft.transitions, newTransition(draft.animations)]})
                                }
                            >
                                {t('pet.studio.add')}
                            </button>
                        }
                    />
                    {draft.transitions.length === 0 ? (
                        <p className={styles.muted}>{t('pet.studio.noTransitions')}</p>
                    ) : (
                        <div className={styles.behaviorList}>
                            {draft.transitions.map((transition) => (
                                <div key={transition.id} className={styles.behavior}>
                                    <div className={styles.behaviorHead}>
                                        <span>{t('pet.studio.transition')}</span>
                                        <button
                                            type="button"
                                            className={styles.iconMini}
                                            onClick={() =>
                                                update({
                                                    transitions: draft.transitions.filter(
                                                        (item) => item.id !== transition.id,
                                                    ),
                                                })
                                            }
                                            aria-label={t('pet.studio.remove')}
                                        >
                                            ×
                                        </button>
                                    </div>
                                    <div className={styles.behaviorGrid}>
                                        <label className={styles.field}>
                                            <span>{t('pet.studio.from')}</span>
                                            <select
                                                value={transition.from}
                                                onChange={(event) =>
                                                    updateTransition(transition.id, {from: event.target.value})
                                                }
                                            >
                                                {draft.animations.map((animation) => (
                                                    <option key={animation.id} value={animation.name}>
                                                        {animation.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className={styles.field}>
                                            <span>{t('pet.studio.to')}</span>
                                            <select
                                                value={transition.to}
                                                onChange={(event) =>
                                                    updateTransition(transition.id, {to: event.target.value})
                                                }
                                            >
                                                {draft.animations.map((animation) => (
                                                    <option key={animation.id} value={animation.name}>
                                                        {animation.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className={styles.field}>
                                            <span>{t('pet.studio.via')}</span>
                                            <select
                                                value={transition.animation}
                                                onChange={(event) =>
                                                    updateTransition(transition.id, {animation: event.target.value})
                                                }
                                            >
                                                {draft.animations.map((animation) => (
                                                    <option key={animation.id} value={animation.name}>
                                                        {animation.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </aside>
                }
            />
        </div>
    );
}
