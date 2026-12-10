import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ConfirmHost} from '../../components/ui/dialog';
import {PathField} from '../../components/ui/path-field';
import {Page} from '../../components/ui/page';
import {UnderlineRadioGroup} from '../../components/ui/radio-group';
import {useConfirm} from '../../hooks/useConfirm';
import {petService, isTauriHost, windowService} from '../../services';
import type {PetAssetInputDto, PetFrameDto, PetStateDto} from '../../services';
import {clearDraft as clearStoredDraft, loadDraft, saveDraft} from './draft-store';
import {BUILTIN_PET_SPEC, loadBuiltinAtlasPayload} from '../../pet/builtin';
import {petUnlockI18nKey} from '../../utils/petGrowth';
import styles from './pet-dev-panel.module.css';

/**
 * 宠物开发面板（独立窗口，仅 debug 构建；R150）。
 *
 * 为什么必须有它：养成条件（饿 / 到档 / 每日上限 / 连续天数 / 行为条件）在真机上
 * 只能靠等或反复手点，很难判断「哪条条件没满足」。这里把三件事放到一个窗口里：
 * 1. **真实状态**：pet.state 的原始数值（资料 / 养成 / 冷却 / 解锁）；
 * 2. **行为条件**：受控输入调一次 pet.tick（dtMs=0 只读），看核心选中了哪个动画；
 * 3. **重置入口**：把宠物恢复成「新领养」状态，用来复现新宠物的条件。
 *
 * 窗口由宿主在 debug 构建里按需创建（`pet_dev_panel`），用原生标题栏，
 * 因此拖动 / 缩放 / 最小化 / 关闭都是系统行为；生产构建里这个命令只有拒绝桩。
 */

interface AtlasInfo {
    file: string;
    bytes: number;
}

interface ProbeView {
    frame: PetFrameDto;
    animation: string;
    bubbleKey: string;
    latencyMs: number;
}

function Row({label, value, mono = false}: {label: string; value: string; mono?: boolean}) {
    return (
        <div className={styles.row}>
            <span className={styles.label}>{label}</span>
            <span className={mono ? styles.mono : styles.value} title={value}>
                {value}
            </span>
        </div>
    );
}

function ToggleRow({
    label,
    checked,
    onChange,
}: {
    label: string;
    checked: boolean;
    onChange: (next: boolean) => void;
}) {
    return (
        <label className={styles.toggle}>
            <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)}/>
            <span>{label}</span>
        </label>
    );
}

function timeText(value: number, empty: string): string {
    return value > 0 ? new Date(value).toLocaleString() : empty;
}

interface DraftAsset {
    file: string;
    kind: 'gif' | 'apng' | 'webp';
    dataBase64: string;
    size: number;
}

type MediaSlot = 'idle' | 'clicked' | 'hungry';
type BasicTemplate = 'animated-single' | 'animated-multi';
const MEDIA_SLOTS: MediaSlot[] = ['idle', 'clicked', 'hungry'];
const MEDIA_SLOT_KEYS: Record<MediaSlot, string> = {
    idle: 'pet.dev.slot.idle',
    clicked: 'pet.dev.slot.clicked',
    hungry: 'pet.dev.slot.hungry',
};

function readFileBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result ?? '');
            const comma = result.indexOf(',');
            resolve(comma >= 0 ? result.slice(comma + 1) : '');
        };
        reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
        reader.readAsDataURL(file);
    });
}

function kindFromFileName(name: string): DraftAsset['kind'] | null {
    const lower = name.toLowerCase();
    if (lower.endsWith('.gif')) return 'gif';
    if (lower.endsWith('.webp')) return 'webp';
    if (lower.endsWith('.png')) return 'apng';
    return null;
}

function draftMime(kind: PetAssetInputDto['kind']): string {
    if (kind === 'gif') return 'image/gif';
    if (kind === 'webp') return 'image/webp';
    return 'image/png';
}

export function PetDevPanelApp() {
    const {t} = useTranslation();
    const confirm = useConfirm();
    const [state, setState] = useState<PetStateDto | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [atlas, setAtlas] = useState<AtlasInfo | null | undefined>(undefined);
    const [probe, setProbe] = useState<ProbeView | null>(null);
    const [probeError, setProbeError] = useState('');
    const [playing, setPlaying] = useState(false);
    const [lyricActive, setLyricActive] = useState(false);
    const [clicked, setClicked] = useState(false);
    const [pointerNear, setPointerNear] = useState(false);
    const [trackChanged, setTrackChanged] = useState(false);
    const [walkDir, setWalkDir] = useState<'none' | 'left' | 'right'>('none');
    const [lookDir, setLookDir] = useState('0');
    const [dtMs, setDtMs] = useState('0');
    const [rawOpen, setRawOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [exportDir, setExportDir] = useState('');
    const [packageNotice, setPackageNotice] = useState('');
    const [packageError, setPackageError] = useState('');
    const [draftId, setDraftId] = useState('gif-pet');
    const [draftName, setDraftName] = useState('GIF 小宠');
    const [mediaSlots, setMediaSlots] = useState<Record<MediaSlot, DraftAsset | null>>({
        idle: null,
        clicked: null,
        hungry: null,
    });
    const [template, setTemplate] = useState<BasicTemplate>('animated-multi');
    const [draftNotice, setDraftNotice] = useState('');
    const [draftError, setDraftError] = useState('');
    const [draftSpec, setDraftSpec] = useState('');
    const [draftLoaded, setDraftLoaded] = useState(false);
    const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
    const [mode, setMode] = useState<'basic' | 'advanced'>('basic');

    const refresh = async () => {
        const result = await petService.state();
        if (result.ok && result.data) {
            setState(result.data);
            setError('');
        } else if (result.error) {
            setError(result.error.message);
        }
    };

    useEffect(() => {
        let alive = true;
        void loadDraft().then((stored) => {
            if (!alive) return;
            if (stored) {
                setDraftId(stored.id);
                setDraftName(stored.name);
                setDraftSpec(stored.spec);
                setMediaSlots(stored.slots);
                setTemplate(stored.template ?? 'animated-multi');
                setDraftSavedAt(stored.updatedAt || null);
            }
            setDraftLoaded(true);
        });
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        if (!draftLoaded) return;
        const timer = window.setTimeout(() => {
            void saveDraft({
                version: 1,
                id: draftId,
                name: draftName,
                spec: draftSpec,
                slots: mediaSlots,
                template,
                updatedAt: Date.now(),
            }).then((ok) => {
                if (ok) setDraftSavedAt(Date.now());
            });
        }, 600);
        return () => window.clearTimeout(timer);
    }, [draftLoaded, draftId, draftName, draftSpec, mediaSlots, template]);

    useEffect(() => {
        let alive = true;
        const pull = async () => {
            const result = await petService.state();
            if (!alive) return;
            if (result.ok && result.data) {
                setState(result.data);
                setError('');
            } else if (result.error) {
                setError(result.error.message);
            }
        };
        void pull();
        const timer = window.setInterval(() => void pull(), 1000);
        return () => {
            alive = false;
            window.clearInterval(timer);
        };
    }, []);

    useEffect(() => {
        if (!isTauriHost()) return;
        let unlisten: (() => void) | undefined;
        void (async () => {
            /* 原生标题栏的 X 只隐藏，不销毁：开发面板要能反复打开，不能关一次就没了。 */
            const {getCurrentWindow} = await import('@tauri-apps/api/window');
            const win = getCurrentWindow();
            unlisten = await win.onCloseRequested((event) => {
                event.preventDefault();
                void win.hide();
            });
        })();
        return () => unlisten?.();
    }, []);

    const current = state?.pets.find((pet) => pet.active) ?? state?.pets[0] ?? null;
    const growth = current?.growth ?? null;
    const activeId = current?.id ?? '';

    useEffect(() => {
        if (!activeId) {
            setAtlas(null);
            return;
        }
        let alive = true;
        setAtlas(undefined);
        void (async () => {
            const result = await petService.atlas(activeId);
            if (!alive) return;
            if (!result.ok) {
                setAtlas(null);
                return;
            }
            setAtlas(
                result.data
                    ? {file: result.data.file, bytes: Math.round(result.data.dataBase64.length * 0.75)}
                    : null,
            );
        })();
        return () => {
            alive = false;
        };
    }, [activeId]);

    const interact = async (kind: 'feed' | 'touch') => {
        if (!current || busy) return;
        setBusy(true);
        const result = await petService.interact(current.id, kind);
        setBusy(false);
        if (!result.ok && result.error) setError(result.error.message);
        await refresh();
    };

    const probeFrame = async () => {
        if (!current || busy) return;
        setBusy(true);
        setProbeError('');
        const started = performance.now();
        const result = await petService.tick({
            petId: current.id,
            dtMs: Math.max(0, Math.round(Number(dtMs) || 0)),
            playing,
            elapsedMs: 0,
            lyricActive,
            trackHash: trackChanged ? 1 : 0,
            pointerX: pointerNear ? 8 : null,
            pointerY: pointerNear ? 8 : null,
            clicked,
            lookDir: Number(lookDir) || 0,
            walkDir: walkDir === 'left' ? -1 : walkDir === 'right' ? 1 : null,
        });
        const latencyMs = Math.round(performance.now() - started);
        setBusy(false);
        if (!result.ok || !result.data) {
            setProbe(null);
            setProbeError(result.error?.message ?? t('pet.dev.error'));
            return;
        }
        const {frame, bubble} = result.data;
        setProbe({
            frame,
            animation: current.spec.animations[frame.animation]?.name ?? String(frame.animation),
            bubbleKey: bubble?.key ?? '',
            latencyMs,
        });
        /* 点击 / 换歌是「一次性输入」：探完就复位，免得下一帧还以为又点了一次 */
        setClicked(false);
        setTrackChanged(false);
        await refresh();
    };

    const reinstallBuiltin = async () => {
        if (busy) return;
        setBusy(true);
        setError('');
        const payload = await loadBuiltinAtlasPayload();
        const result = await petService.install(BUILTIN_PET_SPEC, payload ?? undefined);
        setBusy(false);
        if (!result.ok) {
            setError(result.error?.message ?? t('pet.dev.error'));
            return;
        }
        windowService.notifyPetWindowReset();
        await refresh();
    };

    const resetToNewborn = (id: string) => {
        confirm({
            titleKey: 'pet.dev.confirmResetTitle',
            descKey: 'pet.dev.confirmResetDesc',
            tone: 'danger',
            onConfirm: () => void (async () => {
                if (busy) return;
                setBusy(true);
                setError('');
                const removed = await petService.remove(id);
                if (!removed.ok) {
                    setBusy(false);
                    setError(removed.error?.message ?? t('pet.dev.error'));
                    return;
                }
                const payload = await loadBuiltinAtlasPayload();
                const installed = await petService.install(BUILTIN_PET_SPEC, payload ?? undefined);
                setBusy(false);
                if (!installed.ok) {
                    setError(installed.error?.message ?? t('pet.dev.error'));
                    return;
                }
                windowService.notifyPetWindowReset();
                await refresh();
            })(),
        });
    };

    const copyRaw = async () => {
        if (!state) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            setError(t('pet.dev.copyFailed'));
        }
    };

    const unlockLabel = (key: string): string => {
        const i18nKey = petUnlockI18nKey(key);
        return i18nKey ? t(i18nKey) : t('pet.unlock.unknown', {key});
    };

    const currentPackage = async (): Promise<{
        spec: string;
        atlas?: {file: string; dataBase64: string};
        assets: PetAssetInputDto[];
    } | null> => {
        if (!current) return null;
        const spec = JSON.stringify(current.spec, null, 2);
        const result = await petService.assets(current.id);
        const files = result.ok && result.data ? result.data.files : [];
        let atlas: {file: string; dataBase64: string} | undefined;
        const assets: PetAssetInputDto[] = [];
        for (const file of files) {
            if (file.kind === 'sprite') {
                atlas = {file: file.file, dataBase64: file.dataBase64};
            } else {
                assets.push(file);
            }
        }
        return {spec, atlas, assets};
    };

    const validateCurrent = async () => {
        if (!current || busy) return;
        setBusy(true);
        setPackageError('');
        setPackageNotice('');
        const payload = await currentPackage();
        setBusy(false);
        if (!payload) return;
        const result = await petService.validate(payload.spec, payload.assets, payload.atlas);
        if (!result.ok || !result.data) {
            setPackageError(result.error?.message ?? t('pet.dev.error'));
            return;
        }
        setPackageNotice(
            result.data.warnings.length > 0
                ? result.data.warnings.join(' · ')
                : t('pet.dev.validationOk'),
        );
    };

    const doExport = async () => {
        if (!current || busy || !exportDir) return;
        setBusy(true);
        setPackageError('');
        setPackageNotice('');
        const payload = await currentPackage();
        if (!payload) {
            setBusy(false);
            return;
        }
        const result = await petService.export(
            exportDir,
            payload.spec,
            payload.atlas,
            payload.assets,
            true,
        );
        setBusy(false);
        if (!result.ok || !result.data) {
            setPackageError(result.error?.message ?? t('pet.dev.error'));
            return;
        }
        setPackageNotice(t('pet.dev.exportDone', {dir: result.data.dir}));
    };

    const exportCurrent = () => {
        if (!exportDir) {
            setPackageError(t('pet.dev.exportDirRequired'));
            return;
        }
        confirm({
            titleKey: 'pet.dev.confirmExportTitle',
            descKey: 'pet.dev.confirmExportDesc',
            onConfirm: () => void doExport(),
        });
    };

    const draftAssets = (): PetAssetInputDto[] =>
        (template === 'animated-single' ? ['idle' as MediaSlot] : MEDIA_SLOTS).flatMap((slot) => {
            const asset = mediaSlots[slot];
            return asset ? [{file: asset.file, kind: asset.kind, dataBase64: asset.dataBase64}] : [];
        });

    const buildDraftSpec = (): string | null => {
        const idle = mediaSlots.idle;
        if (!idle) {
            setDraftError(t('pet.dev.draftIdleRequired'));
            return null;
        }
        const assets = (template === 'animated-single' ? ['idle' as MediaSlot] : MEDIA_SLOTS).flatMap((slot) => {
            const asset = mediaSlots[slot];
            return asset ? [{file: asset.file, kind: asset.kind, dataBase64: asset.dataBase64}] : [];
        });
        const animations = (template === 'animated-single' ? ['idle' as MediaSlot] : MEDIA_SLOTS).flatMap((slot) => {
            const asset = mediaSlots[slot];
            if (!asset) return [];
            return [{
                name: slot,
                frames: 1,
                frameMs: slot === 'clicked' ? 600 : slot === 'hungry' ? 900 : 1200,
                loop: slot !== 'clicked',
                motion: 'none',
                media: {file: asset.file, loop: slot !== 'clicked'},
            }];
        });
        const behaviors: unknown[] = [];
        if (template !== 'animated-single' && mediaSlots.hungry) {
            behaviors.push({
                when: {kind: 'hungry'},
                then: {kind: 'play', animation: 'hungry'},
                cooldownMs: 1200,
            });
        }
        if (template !== 'animated-single' && mediaSlots.clicked) {
            behaviors.push({
                when: {kind: 'clicked'},
                then: {kind: 'play', animation: 'clicked', interrupt: true},
                cooldownMs: 400,
            });
        }
        behaviors.push(
            {when: {kind: 'playing'}, then: {kind: 'play', animation: 'idle'}, cooldownMs: 6000},
            {when: {kind: 'idle'}, then: {kind: 'play', animation: 'idle'}, cooldownMs: 1200},
        );
        return JSON.stringify(
            {
                id: draftId.trim(),
                name: draftName.trim() || draftId.trim(),
                version: '1.0.0',
                minPetCoreVersion: '1.1.0',
                assets,
                animations,
                behaviors,
            },
            null,
            2,
        );
    };

    const uploadDraft = async (slot: MediaSlot, file: File | null) => {
        setDraftError('');
        setDraftNotice('');
        if (!file) return;
        const kind = kindFromFileName(file.name);
        if (!kind) {
            setDraftError(t('pet.dev.draftUnsupported'));
            return;
        }
        if (file.size > 8 * 1024 * 1024) {
            setDraftError(t('pet.dev.draftTooLarge'));
            return;
        }
        const dataBase64 = await readFileBase64(file);
        if (!dataBase64) {
            setDraftError(t('pet.dev.draftReadFailed'));
            return;
        }
        const extension = kind === 'apng' ? 'png' : kind;
        setMediaSlots((previous) => ({
            ...previous,
            [slot]: {
                file: `${slot}.${extension}`,
                kind,
                dataBase64,
                size: file.size,
            },
        }));
    };

    const validateSpecText = async (specText: string) => {
        if (busy) return;
        setDraftNotice('');
        setDraftError('');
        setBusy(true);
        const result = await petService.validate(specText, draftAssets());
        setBusy(false);
        if (!result.ok || !result.data) {
            setDraftError(result.error?.message ?? t('pet.dev.error'));
            return;
        }
        setDraftNotice(
            result.data.warnings.length > 0
                ? result.data.warnings.join(' · ')
                : t('pet.dev.validationOk'),
        );
    };

    const exportSpecText = (specText: string) => {
        if (!exportDir) {
            setDraftError(t('pet.dev.exportDirRequired'));
            return;
        }
        confirm({
            titleKey: 'pet.dev.confirmExportTitle',
            descKey: 'pet.dev.confirmExportDesc',
            onConfirm: () => void (async () => {
                setBusy(true);
                setDraftError('');
                setDraftNotice('');
                const result = await petService.export(exportDir, specText, undefined, draftAssets(), true);
                setBusy(false);
                if (!result.ok || !result.data) {
                    setDraftError(result.error?.message ?? t('pet.dev.error'));
                    return;
                }
                setDraftNotice(t('pet.dev.exportDone', {dir: result.data.dir}));
            })(),
        });
    };

    const installSpecText = async (specText: string) => {
        if (busy) return;
        setBusy(true);
        setDraftError('');
        setDraftNotice('');
        const installed = await petService.install(specText, undefined, draftAssets());
        if (!installed.ok) {
            setBusy(false);
            setDraftError(installed.error?.message ?? t('pet.dev.error'));
            return;
        }
        const id = installed.data?.spec.id;
        if (id) await petService.setActive(id);
        setBusy(false);
        windowService.notifyPetWindowReset();
        setDraftNotice(t('pet.dev.draftInstalled', {id: id ?? draftId}));
        await refresh();
    };

    const validateDraft = () => {
        const spec = buildDraftSpec();
        if (spec) void validateSpecText(spec);
    };

    const exportDraft = () => {
        const spec = buildDraftSpec();
        if (spec) exportSpecText(spec);
    };

    const installDraft = () => {
        const spec = buildDraftSpec();
        if (spec) void installSpecText(spec);
    };

    const advancedSpecText = (): string | null => {
        if (!draftSpec.trim()) {
            setDraftError(t('pet.dev.specEmpty'));
            return null;
        }
        return draftSpec;
    };

    const generateAdvancedSpec = () => {
        const spec = buildDraftSpec();
        if (spec) setDraftSpec(spec);
    };

    const validateAdvanced = () => {
        const spec = advancedSpecText();
        if (spec) void validateSpecText(spec);
    };

    const exportAdvanced = () => {
        const spec = advancedSpecText();
        if (spec) exportSpecText(spec);
    };

    const installAdvanced = () => {
        const spec = advancedSpecText();
        if (spec) void installSpecText(spec);
    };

    const changeMode = (next: 'basic' | 'advanced') => {
        setMode(next);
        if (next === 'advanced' && !draftSpec.trim() && mediaSlots.idle) {
            const spec = buildDraftSpec();
            if (spec) setDraftSpec(spec);
        }
    };

    const resetDraft = async () => {
        await clearStoredDraft();
        setDraftId('gif-pet');
        setDraftName('GIF 小宠');
        setDraftSpec('');
        setMediaSlots({idle: null, clicked: null, hungry: null});
        setTemplate('animated-multi');
        setDraftSavedAt(null);
        setDraftNotice(t('pet.dev.draftCleared'));
        setDraftError('');
    };

    const clearCurrentDraft = () => {
        confirm({
            titleKey: 'pet.dev.clearDraftTitle',
            descKey: 'pet.dev.clearDraftDesc',
            onConfirm: () => void resetDraft(),
        });
    };

    return (
        <div className={styles.root}>
            <Page
                title={t('pet.dev.studio')}
                subtitle={t('pet.dev.subtitle')}
                toolbar={
                    <>
                        <UnderlineRadioGroup
                            name="pet-dev-mode"
                            value={mode}
                            options={[
                                {value: 'basic', label: t('pet.dev.modeBasic')},
                                {value: 'advanced', label: t('pet.dev.modeAdvanced')},
                            ]}
                            onChange={changeMode}
                        />
                        <button type="button" className={styles.button} onClick={() => void refresh()}>
                            {t('pet.dev.refresh')}
                        </button>
                    </>
                }
            >
            {error && <p className={styles.error}>{error}</p>}

            {mode === 'advanced' && (
                <>
            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.specEditor')}</h2>
                <p className={styles.hint}>{t('pet.dev.specHint')}</p>
                <div className={styles.actions}>
                    <button type="button" className={styles.button} onClick={generateAdvancedSpec}>
                        {t('pet.dev.specGenerate')}
                    </button>
                </div>
                <textarea
                    className={styles.specEditor}
                    value={draftSpec}
                    onChange={(event) => setDraftSpec(event.target.value)}
                    spellCheck={false}
                    placeholder={t('pet.dev.specPlaceholder')}
                />
                <div className={styles.actions}>
                    <button type="button" className={styles.button} disabled={busy} onClick={validateAdvanced}>
                        {t('pet.dev.draftValidate')}
                    </button>
                    <button type="button" className={styles.button} disabled={busy || !exportDir} onClick={exportAdvanced}>
                        {t('pet.dev.draftExport')}
                    </button>
                    <button type="button" className={styles.primary} disabled={busy} onClick={installAdvanced}>
                        {t('pet.dev.draftInstall')}
                    </button>
                </div>
                {draftError && <p className={styles.error}>{draftError}</p>}
                {draftNotice && <p className={styles.hint}>{draftNotice}</p>}
            </section>

            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.state')}</h2>
                {state ? (
                    <>
                        <Row label={t('pet.dev.core')} value={state.coreVersion} mono/>
                        <Row label={t('pet.dev.dataDir')} value={state.dataDir} mono/>
                        <Row label={t('pet.dev.database')} value={state.dbPath} mono/>
                        <Row
                            label={t('pet.dev.activePet')}
                            value={current ? `${current.name} (${current.id}) · ${current.version}` : t('pet.dev.noPet')}
                        />
                        {current && (
                            <>
                                <Row
                                    label={t('pet.dev.profile')}
                                    value={`${t(`pet.mood.${current.mood}`)} · ${current.hungry ? t('pet.dev.hungry') : t('pet.dev.notHungry')}`}
                                />
                                <Row label={t('pet.dev.affection')} value={String(Math.round(current.profile.affection))}/>
                                <Row label={t('pet.dev.hunger')} value={String(current.profile.hunger)}/>
                                <Row
                                    label={t('pet.dev.lastFed')}
                                    value={timeText(current.profile.lastFedAt, t('pet.dev.never'))}
                                />
                                <Row
                                    label={t('pet.dev.lastTouched')}
                                    value={timeText(current.profile.lastTouchedAt, t('pet.dev.never'))}
                                />
                            </>
                        )}
                    </>
                ) : (
                    <p className={styles.muted}>{t('pet.dev.noPet')}</p>
                )}
            </section>

            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.growth')}</h2>
                {growth ? (
                    <>
                        <Row
                            label={t('pet.status.level', {level: growth.level})}
                            value={t('pet.status.xp', {xp: growth.xp, next: growth.nextLevelXp})}
                        />
                        <Row label={t('pet.dev.daysVisited')} value={String(growth.daysVisited)}/>
                        <Row label={t('pet.dev.streak')} value={t('pet.status.streak', {days: growth.streakDays})}/>
                        <Row label={t('pet.dev.feeds')} value={String(growth.feeds)}/>
                        <Row label={t('pet.dev.touches')} value={String(growth.touches)}/>
                        <Row
                            label={t('pet.dev.today')}
                            value={`${growth.todayFed} / ${growth.todayTouched}`}
                        />
                        {growth.unlocked.length > 0 && (
                            <div className={styles.chips}>
                                {growth.unlocked.map((key) => (
                                    <span key={key} className={styles.chip}>
                                        {unlockLabel(key)}
                                    </span>
                                ))}
                            </div>
                        )}
                    </>
                ) : (
                    <p className={styles.muted}>{t('pet.dev.noPet')}</p>
                )}
            </section>

            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.atlas')}</h2>
                <Row
                    label={t('pet.dev.atlasFile')}
                    value={
                        atlas === undefined
                            ? t('pet.dev.loading')
                            : atlas === null
                              ? t('pet.dev.atlasNone')
                              : `${atlas.file} · ~${Math.max(1, Math.round(atlas.bytes / 1024))} KB`
                    }
                    mono
                />
            </section>
                </>
            )}

            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.package')}</h2>
                <p className={styles.hint}>{t('pet.dev.packageHint')}</p>
                <PathField
                    scope="pet"
                    value={exportDir}
                    onChange={setExportDir}
                    requireWritable
                    label={t('pet.dev.exportDir')}
                    pickerTitle={t('pet.dev.exportDir')}
                />
                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.button}
                        disabled={!current || busy}
                        onClick={() => void validateCurrent()}
                    >
                        {t('pet.dev.validateCurrent')}
                    </button>
                    <button
                        type="button"
                        className={styles.primary}
                        disabled={!current || busy || !exportDir}
                        onClick={exportCurrent}
                    >
                        {t('pet.dev.exportCurrent')}
                    </button>
                </div>
                {packageError && <p className={styles.error}>{packageError}</p>}
                {packageNotice && <p className={styles.hint}>{packageNotice}</p>}
            </section>

            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.draft')}</h2>
                <p className={styles.hint}>{t('pet.dev.draftHint')}</p>
                <label className={styles.control}>
                    <span>{t('pet.dev.template')}</span>
                    <select
                        value={template}
                        onChange={(event) => setTemplate(event.target.value as BasicTemplate)}
                    >
                        <option value="animated-single">{t('pet.dev.templateSingle')}</option>
                        <option value="animated-multi">{t('pet.dev.templateMulti')}</option>
                    </select>
                </label>
                <div className={styles.draftFields}>
                    <label className={styles.control}>
                        <span>{t('pet.dev.draftId')}</span>
                        <input value={draftId} onChange={(event) => setDraftId(event.target.value)}/>
                    </label>
                    <label className={styles.control}>
                        <span>{t('pet.dev.draftName')}</span>
                        <input value={draftName} onChange={(event) => setDraftName(event.target.value)}/>
                    </label>
                </div>
                <div className={styles.draftFiles}>
                    {MEDIA_SLOTS.map((slot) => {
                        const asset = mediaSlots[slot];
                        return (
                            <label key={slot} className={styles.draftFile}>
                                <span>{t(MEDIA_SLOT_KEYS[slot])}</span>
                                <input
                                    type="file"
                                    accept=".gif,.webp,.png,image/gif,image/webp,image/png"
                                    onChange={(event) => void uploadDraft(slot, event.target.files?.[0] ?? null)}
                                />
                                <span className={styles.hint}>
                                    {asset
                                        ? `${asset.file} · ${Math.max(1, Math.round(asset.size / 1024))} KB`
                                        : t('pet.dev.slotEmpty')}
                                </span>
                            </label>
                        );
                    })}
                </div>
                {mediaSlots.idle && (
                    <img
                        className={styles.draftPreview}
                        src={`data:${draftMime(mediaSlots.idle.kind)};base64,${mediaSlots.idle.dataBase64}`}
                        alt={t('pet.dev.draftPreview')}
                    />
                )}
                <div className={styles.actions}>
                    <button type="button" className={styles.button} disabled={busy} onClick={() => void validateDraft()}>
                        {t('pet.dev.draftValidate')}
                    </button>
                    <button type="button" className={styles.button} disabled={busy || !exportDir} onClick={exportDraft}>
                        {t('pet.dev.draftExport')}
                    </button>
                    <button type="button" className={styles.primary} disabled={busy} onClick={() => void installDraft()}>
                        {t('pet.dev.draftInstall')}
                    </button>
                    <button type="button" className={styles.button} onClick={() => void windowService.showPetPanel()}>
                        {t('pet.dev.openPanel')}
                    </button>
                    <button type="button" className={styles.button} disabled={busy} onClick={clearCurrentDraft}>
                        {t('pet.dev.draftClear')}
                    </button>
                </div>
                {draftError && <p className={styles.error}>{draftError}</p>}
                {draftNotice && <p className={styles.hint}>{draftNotice}</p>}
                {draftSavedAt && (
                    <p className={styles.hint}>
                        {t('pet.dev.draftSaved', {
                            time: new Date(draftSavedAt).toLocaleTimeString(),
                        })}
                    </p>
                )}
            </section>

            {mode === 'advanced' && (
                <>
            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.tick')}</h2>
                <p className={styles.hint}>{t('pet.dev.tickHint')}</p>
                <div className={styles.toggles}>
                    <ToggleRow label={t('pet.dev.playing')} checked={playing} onChange={setPlaying}/>
                    <ToggleRow label={t('pet.dev.lyric')} checked={lyricActive} onChange={setLyricActive}/>
                    <ToggleRow label={t('pet.dev.clicked')} checked={clicked} onChange={setClicked}/>
                    <ToggleRow label={t('pet.dev.pointerNear')} checked={pointerNear} onChange={setPointerNear}/>
                    <ToggleRow label={t('pet.dev.trackChanged')} checked={trackChanged} onChange={setTrackChanged}/>
                </div>
                <div className={styles.controls}>
                    <label className={styles.control}>
                        <span>{t('pet.dev.walk')}</span>
                        <select
                            value={walkDir}
                            onChange={(event) => setWalkDir(event.target.value as 'none' | 'left' | 'right')}
                        >
                            <option value="none">{t('pet.dev.walkNone')}</option>
                            <option value="left">{t('pet.dev.walkLeft')}</option>
                            <option value="right">{t('pet.dev.walkRight')}</option>
                        </select>
                    </label>
                    <label className={styles.control}>
                        <span>{t('pet.dev.look')}</span>
                        <input
                            type="number"
                            min={0}
                            max={15}
                            value={lookDir}
                            onChange={(event) => setLookDir(event.target.value)}
                        />
                    </label>
                    <label className={styles.control}>
                        <span>{t('pet.dev.dt')}</span>
                        <input
                            type="number"
                            min={0}
                            step={50}
                            value={dtMs}
                            onChange={(event) => setDtMs(event.target.value)}
                        />
                    </label>
                </div>
                <button
                    type="button"
                    className={styles.primary}
                    disabled={!current || busy}
                    onClick={() => void probeFrame()}
                >
                    {t('pet.dev.probe')}
                </button>
                {probeError && <p className={styles.error}>{probeError}</p>}
                {probe && (
                    <div className={styles.result}>
                        <Row label={t('pet.dev.animation')} value={`${probe.animation} (${probe.frame.animation})`}/>
                        <Row label={t('pet.dev.frame')} value={String(probe.frame.frame)}/>
                        <Row label={t('pet.dev.look')} value={probe.frame.look === null ? t('pet.dev.none') : String(probe.frame.look)}/>
                        <Row label={t('pet.dev.motion')} value={probe.frame.motion ?? t('pet.dev.none')}/>
                        <Row
                            label={t('pet.dev.bubble')}
                            value={probe.bubbleKey ? t(probe.bubbleKey) : t('pet.dev.none')}
                        />
                        <Row label={t('pet.dev.latency')} value={`${probe.latencyMs} ms`}/>
                    </div>
                )}
            </section>

            <section className={styles.card}>
                <h2 className={styles.sectionTitle}>{t('pet.dev.actions')}</h2>
                <div className={styles.actions}>
                    <button type="button" className={styles.button} disabled={!current || busy} onClick={() => void interact('feed')}>
                        {t('pet.action.feed')}
                    </button>
                    <button type="button" className={styles.button} disabled={!current || busy} onClick={() => void interact('touch')}>
                        {t('pet.action.touch')}
                    </button>
                    <button type="button" className={styles.button} onClick={() => void windowService.showPetPanel()}>
                        {t('pet.dev.openPanel')}
                    </button>
                    <button type="button" className={styles.button} onClick={() => void windowService.showPetWindow()}>
                        {t('pet.dev.showWindow')}
                    </button>
                    <button type="button" className={styles.button} onClick={() => void windowService.hidePetWindow()}>
                        {t('pet.dev.hideWindow')}
                    </button>
                    <button type="button" className={styles.button} onClick={() => void windowService.resetPetWindowPosition()}>
                        {t('pet.dev.resetWindow')}
                    </button>
                    <button type="button" className={styles.button} disabled={busy} onClick={() => void reinstallBuiltin()}>
                        {t('pet.dev.reinstall')}
                    </button>
                    <button
                        type="button"
                        className={styles.danger}
                        disabled={!current || busy}
                        onClick={() => current && resetToNewborn(current.id)}
                    >
                        {t('pet.dev.resetPet')}
                    </button>
                </div>
                <p className={styles.hint}>{t('pet.dev.resetPetHint')}</p>
            </section>

            <section className={styles.card}>
                <div className={styles.rawHead}>
                    <h2 className={styles.sectionTitle}>{t('pet.dev.raw')}</h2>
                    <div className={styles.actions}>
                        <button type="button" className={styles.button} onClick={() => setRawOpen((open) => !open)}>
                            {rawOpen ? t('pet.dev.rawHide') : t('pet.dev.rawShow')}
                        </button>
                        <button type="button" className={styles.button} onClick={() => void copyRaw()} disabled={!state}>
                            {copied ? t('pet.dev.copied') : t('pet.dev.copy')}
                        </button>
                    </div>
                </div>
                {rawOpen && (
                    <pre className={styles.raw}>{state ? JSON.stringify(state, null, 2) : t('pet.dev.noPet')}</pre>
                )}
            </section>
                </>
            )}
            </Page>

            <ConfirmHost/>
        </div>
    );
}

export default PetDevPanelApp;
