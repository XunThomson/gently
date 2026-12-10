import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Button} from '../../components/ui/button';
import {EmptyState} from '../../components/ui/empty-state';
import {IconClose, IconGear, IconMinimize, IconPip} from '../../components/ui/icon';
import {Page} from '../../components/ui/page';
import {UnderlineRadioGroup} from '../../components/ui/radio-group';
import {SectionHeader} from '../../components/ui/section-header';
import {petDevToolsEnabled} from '../../config/devFeatures';
import {isTauriHost, petService, windowService} from '../../services';
import type {PetStateDto} from '../../services';
import {PET_SIZE_MAX, PET_SIZE_MIN} from '../../utils/petPresentation';
import styles from './pet-panel.module.css';

/**
 * 宠物设置面板（独立 Tauri 窗口，生产内置；R150 / R151）。
 *
 * 这里只做**用户配置**：当前宠物、尺寸、游走、点击穿透、窗口位置、隐藏。
 * 养成操作（喂食/摸头）与好感/等级留在宠物窗口的卡片 / HUD，不再塞进设置，
 * 避免「设置」和「养成」互相牵制（R150 拆分决策）。
 *
 * 所有内容用 `Page` 作为页面容器；窗口外壳（拖动/置顶/最小化/关闭）仍由本组件
 * 的 chrome 负责，因为 `Page` 不提供 OS 窗口能力。
 */
export function PetPanelApp() {
    const {t} = useTranslation();
    const [state, setState] = useState<PetStateDto | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [size, setSize] = useState(() => windowService.petSize());
    const [sizeInput, setSizeInput] = useState(() => String(windowService.petSize()));
    const [roam, setRoam] = useState(() => windowService.petRoam());
    const [locked, setLocked] = useState(() => windowService.petLocked());
    const [pinned, setPinned] = useState(() => windowService.petPanelPinned());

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
        const timer = window.setInterval(() => void pull(), 5000);
        const saveGeometry = () => void windowService.savePetPanelGeometry();
        window.addEventListener('pagehide', saveGeometry);
        window.addEventListener('beforeunload', saveGeometry);
        return () => {
            alive = false;
            window.clearInterval(timer);
            window.removeEventListener('pagehide', saveGeometry);
            window.removeEventListener('beforeunload', saveGeometry);
        };
    }, []);

    const current = state?.pets.find((pet) => pet.active) ?? state?.pets[0] ?? null;

    const selectPet = async (id: string) => {
        if (busy || current?.id === id) return;
        setBusy(true);
        const result = await petService.setActive(id);
        setBusy(false);
        if (!result.ok && result.error) setError(result.error.message);
        await refresh();
    };

    const commitSize = (value: number) => {
        const clamped = Math.min(PET_SIZE_MAX, Math.max(PET_SIZE_MIN, Math.round(value)));
        setSize(clamped);
        setSizeInput(String(clamped));
        windowService.setPetSize(clamped);
    };

    const hidePet = async () => {
        await windowService.hidePetWindow();
        windowService.notifyPetWindowClosed();
        await windowService.hidePetPanel();
    };

    const togglePin = async () => {
        const next = !pinned;
        setPinned(next);
        await windowService.setPetPanelPinned(next);
    };

    const resetPosition = async () => {
        setBusy(true);
        await windowService.resetPetWindowPosition();
        setBusy(false);
    };

    return (
        <div className={styles.root}>
            <div className={styles.chrome} data-tauri-drag-region="deep">
                <div className={styles.windowActions}>
                    {petDevToolsEnabled && isTauriHost() && (
                        <button
                            type="button"
                            className={styles.iconButton}
                            data-no-drag
                            aria-label={t('pet.dev.open')}
                            title={t('pet.dev.open')}
                            onClick={() => void windowService.showPetDevPanel()}
                        >
                            <IconGear size={16}/>
                        </button>
                    )}
                    <button
                        type="button"
                        className={styles.iconButton}
                        data-no-drag
                        aria-pressed={pinned}
                        aria-label={pinned ? t('pet.panel.unpin') : t('pet.panel.pin')}
                        title={pinned ? t('pet.panel.unpin') : t('pet.panel.pin')}
                        onClick={() => void togglePin()}
                    >
                        <IconPip size={16}/>
                    </button>
                    <button
                        type="button"
                        className={styles.iconButton}
                        data-no-drag
                        aria-label={t('toolbar.minimize')}
                        title={t('toolbar.minimize')}
                        onClick={() => void windowService.minimize()}
                    >
                        <IconMinimize size={16}/>
                    </button>
                    <button
                        type="button"
                        className={styles.iconButton}
                        data-no-drag
                        aria-label={t('common.close')}
                        title={t('common.close')}
                        onClick={() => void windowService.hidePetPanel()}
                    >
                        <IconClose size={16}/>
                    </button>
                </div>
            </div>

            <div className={styles.pageHost}>
                <Page
                    title={t('pet.panel.title')}
                    subtitle={
                        current
                            ? `${current.name} · v${current.version}`
                            : t('pet.panel.empty')
                    }
                    toolbar={<span className={styles.badge}>{t('pet.panel.product')}</span>}
                >
                    {error && <p className={styles.error}>{error}</p>}

                    <section className={styles.section}>
                        <SectionHeader
                            title={t('pet.panel.pet')}
                            subtitle={t('pet.panel.petHint')}
                        />
                        {state && state.pets.length > 0 ? (
                            <UnderlineRadioGroup
                                name="pet-current"
                                value={current?.id ?? ''}
                                options={state.pets.map((pet) => ({
                                    value: pet.id,
                                    label: `${pet.name}${pet.active ? ' ✓' : ''}`,
                                }))}
                                onChange={(id) => void selectPet(id)}
                                className={styles.radio}
                            />
                        ) : (
                            <EmptyState
                                title={t('pet.panel.empty')}
                                hint={t('pet.panel.emptyHint')}
                            />
                        )}
                    </section>

                    <section className={styles.section}>
                        <SectionHeader title={t('pet.panel.appearance')}/>
                        <div className={styles.sizeRow}>
                            <span>{t('pet.action.size')}</span>
                            <span className={styles.value}>{size} px</span>
                        </div>
                        <input
                            className={styles.range}
                            type="range"
                            min={PET_SIZE_MIN}
                            max={PET_SIZE_MAX}
                            step={1}
                            value={size}
                            aria-label={t('pet.action.size')}
                            onChange={(event) => commitSize(Number(event.target.value))}
                        />
                        <input
                            className={styles.number}
                            type="number"
                            min={PET_SIZE_MIN}
                            max={PET_SIZE_MAX}
                            value={sizeInput}
                            aria-label={t('pet.action.size')}
                            onChange={(event) => setSizeInput(event.target.value)}
                            onBlur={() => commitSize(Number(sizeInput))}
                            onKeyDown={(event) => {
                                if (event.key !== 'Enter') return;
                                event.preventDefault();
                                event.currentTarget.blur();
                            }}
                        />
                    </section>

                    <section className={styles.section}>
                        <SectionHeader title={t('pet.panel.behavior')}/>
                        <button
                            type="button"
                            className={styles.switchRow}
                            role="switch"
                            aria-checked={roam}
                            onClick={() => {
                                const next = !roam;
                                setRoam(next);
                                windowService.setPetRoam(next);
                            }}
                        >
                            <span>{roam ? t('pet.action.roamStop') : t('pet.action.roamStart')}</span>
                            <span className={styles.switch} data-on={roam} aria-hidden="true">
                                <i/>
                            </span>
                        </button>
                        <button
                            type="button"
                            className={styles.switchRow}
                            role="switch"
                            aria-checked={locked}
                            onClick={() => {
                                const next = !locked;
                                setLocked(next);
                                void windowService.setPetLocked(next);
                            }}
                        >
                            <span>{locked ? t('pet.action.unlock') : t('pet.action.lock')}</span>
                            <span className={styles.switch} data-on={locked} aria-hidden="true">
                                <i/>
                            </span>
                        </button>
                        <p className={styles.hint}>{t('pet.action.lockHint')}</p>
                        <div className={styles.inlineActions}>
                            <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void resetPosition()}
                            >
                                {t('pet.panel.resetPosition')}
                            </Button>
                            <Button
                                size="sm"
                                variant="danger"
                                disabled={busy}
                                onClick={() => void hidePet()}
                            >
                                {t('pet.action.hide')}
                            </Button>
                        </div>
                    </section>

                    <section className={styles.section}>
                        <SectionHeader title={t('pet.panel.about')}/>
                        <div className={styles.infoRow}>
                            <span className={styles.infoLabel}>{t('pet.dev.core')}</span>
                            <span className={styles.infoValue}>{state?.coreVersion ?? '—'}</span>
                        </div>
                        <div className={styles.infoRow}>
                            <span className={styles.infoLabel}>{t('pet.panel.dataDir')}</span>
                            <span className={styles.infoValue} title={state?.dataDir}>
                                {state?.dataDir ?? '—'}
                            </span>
                        </div>
                    </section>
                </Page>
            </div>
        </div>
    );
}

export default PetPanelApp;
