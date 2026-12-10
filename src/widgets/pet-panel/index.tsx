import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {IconClose, IconGear, IconMinimize, IconPip} from '../../components/ui/icon';
import {petFeatureEnabled} from '../../config/devFeatures';
import {isTauriHost, petService, windowService} from '../../services';
import type {PetStateDto} from '../../services';
import {PET_SIZE_MAX, PET_SIZE_MIN} from '../../utils/petPresentation';
import {petUnlockI18nKey} from '../../utils/petGrowth';
import styles from './pet-panel.module.css';

/**
 * 宠物控制面板（独立 Tauri 窗口，R145 / R150）。
 *
 * 与宠物本体窗分离：面板自己是一个**普通置顶小窗**——可以拖动标题栏、拖边框缩放、
 * 最小化、关闭，也可以取消置顶让它留在主窗口后面。数据全部走 pet-core 的
 * `pet.state / pet.interact`；尺寸/游走走窗口服务。
 *
 * R150 去掉了「失焦自动收起」与「主窗口点一下就收起」：那会让面板不像窗口，
 * 用户刚拖到顺手的位置就消失。现在只有关闭按钮会收起它。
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
        /* 养成数值会随时间衰减，面板开着时每 2 秒拉一次（切到后台也不停，
           因为它本身就是用来观察变化的开发/调试窗口）。 */
        const timer = window.setInterval(() => void pull(), 2000);
        /* 应用退出 / 窗口被关闭时也把几何落盘：不能只依赖关闭按钮。 */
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
    const growth = current?.growth ?? null;

    const interact = async (kind: 'feed' | 'touch') => {
        if (!current || busy) return;
        setBusy(true);
        const result = await petService.interact(current.id, kind);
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

    const unlockLabel = (key: string): string => {
        const i18nKey = petUnlockI18nKey(key);
        return i18nKey ? t(i18nKey) : t('pet.unlock.unknown', {key});
    };

    const meta = current
        ? `${current.name} · ${t(`pet.mood.${current.mood}`)} · ${t('pet.status.level', {level: current.growth.level})}`
        : t('pet.panel.empty');

    return (
        <div className={styles.root}>
            <header className={styles.head} data-tauri-drag-region="deep">
                <div className={styles.headText}>
                    <h1 className={styles.title}>{t('pet.panel.title')}</h1>
                    <p className={styles.meta}>{meta}</p>
                </div>
                <div className={styles.windowActions}>
                    {petFeatureEnabled && isTauriHost() && (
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
            </header>

            <div className={styles.body}>
                {error && <p className={styles.error}>{error}</p>}

                <section className={styles.section}>
                    <h2 className={styles.sectionTitle}>{t('pet.panel.status')}</h2>
                    {current && growth ? (
                        <>
                            <div className={styles.stats}>
                                <div className={styles.stat}>
                                    <span className={styles.statLabel}>
                                        {t('pet.status.level', {level: growth.level})}
                                    </span>
                                    <span className={styles.statValue}>
                                        {t('pet.status.xp', {xp: growth.xp, next: growth.nextLevelXp})}
                                    </span>
                                </div>
                                <div className={styles.stat}>
                                    <span className={styles.statLabel}>{t('pet.status.affection')}</span>
                                    <span className={styles.statValue}>{Math.round(current.profile.affection)}</span>
                                </div>
                                <div className={styles.stat}>
                                    <span className={styles.statLabel}>{t('pet.status.satiety')}</span>
                                    <span className={styles.statValue}>{100 - current.profile.hunger}%</span>
                                </div>
                                <div className={styles.stat}>
                                    <span className={styles.statLabel}>{t('pet.status.streakShort')}</span>
                                    <span className={styles.statValue}>
                                        {t('pet.status.daysValue', {days: growth.streakDays})}
                                    </span>
                                </div>
                            </div>
                            {growth.unlocked.length > 0 && (
                                <div className={styles.unlocks}>
                                    {growth.unlocked.map((key) => (
                                        <span key={key} className={styles.unlock}>
                                            {unlockLabel(key)}
                                        </span>
                                    ))}
                                </div>
                            )}
                        </>
                    ) : (
                        <p className={styles.empty}>{t('pet.panel.empty')}</p>
                    )}
                </section>

                <section className={styles.section}>
                    <h2 className={styles.sectionTitle}>{t('pet.panel.quick')}</h2>
                    <div className={styles.actions}>
                        <button
                            type="button"
                            className={styles.action}
                            disabled={!current || busy}
                            onClick={() => void interact('feed')}
                        >
                            {t('pet.action.feed')}
                        </button>
                        <button
                            type="button"
                            className={styles.action}
                            disabled={!current || busy}
                            onClick={() => void interact('touch')}
                        >
                            {t('pet.action.touch')}
                        </button>
                    </div>
                </section>

                <section className={styles.section}>
                    <h2 className={styles.sectionTitle}>{t('pet.panel.appearance')}</h2>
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
                    <h2 className={styles.sectionTitle}>{t('pet.panel.behavior')}</h2>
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
                    <button type="button" className={styles.hide} onClick={() => void hidePet()}>
                        {t('pet.action.hide')}
                    </button>
                </section>
            </div>
        </div>
    );
}

export default PetPanelApp;
