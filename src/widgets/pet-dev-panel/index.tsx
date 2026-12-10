import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {ConfirmHost} from '../../components/ui/dialog';
import {useConfirm} from '../../hooks/useConfirm';
import {petService, isTauriHost, windowService} from '../../services';
import type {PetFrameDto, PetStateDto} from '../../services';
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

    return (
        <div className={styles.root}>
            <header className={styles.head}>
                <div>
                    <h1 className={styles.title}>{t('pet.dev.title')}</h1>
                    <p className={styles.subtitle}>{t('pet.dev.subtitle')}</p>
                </div>
                <button type="button" className={styles.button} onClick={() => void refresh()}>
                    {t('pet.dev.refresh')}
                </button>
            </header>

            {error && <p className={styles.error}>{error}</p>}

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

            <ConfirmHost/>
        </div>
    );
}

export default PetDevPanelApp;
