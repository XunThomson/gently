import {useTranslation} from 'react-i18next';
import {SectionHeader} from '../../components/ui/section-header';
import type {DraftPet} from './draft';
import styles from './pet-dev-panel.module.css';

interface Props {
    draft: DraftPet;
    selectedAnimationId: string | null;
    onSelectAnimation: (id: string) => void;
}

function animationDuration(animation: DraftPet['animations'][number]): number {
    const frames = Math.max(1, Math.round(Number(animation.frames) || 1));
    const base = Math.max(1, Number(animation.frameMs) || 120);
    if (Array.isArray(animation.frameDurations) && animation.frameDurations.length === frames) {
        return animation.frameDurations.reduce((sum, value) => sum + Math.max(1, Number(value) || base), 0);
    }
    return frames * base;
}

/**
 * 动画时间轴：按真实总时长画 clip，点击选中；过场作为独立连线列出。
 *
 * 这不是花架子：时长来自 `frameDurations` / `frames × frameMs`，改帧长后条宽立即变化；
 * GIF 与 sprite 共用同一套时间轴，后续帧拼接可以在这个面板上扩展。
 */
export function AnimationTimeline({draft, selectedAnimationId, onSelectAnimation}: Props) {
    const {t} = useTranslation();
    const durations = draft.animations.map(animationDuration);
    const max = Math.max(1, ...durations);

    return (
        <section className={styles.timelinePanel}>
            <SectionHeader
                title={t('pet.studio.timeline')}
                extra={<span className={styles.status}>{t('pet.studio.timelineHint')}</span>}
            />
            {draft.animations.length === 0 ? (
                <p className={styles.muted}>{t('pet.studio.noAnimations')}</p>
            ) : (
                <div className={styles.timelineRows}>
                    {draft.animations.map((animation, index) => (
                        <button
                            key={animation.id}
                            type="button"
                            className={styles.timelineRow}
                            data-active={selectedAnimationId === animation.id}
                            onClick={() => onSelectAnimation(animation.id)}
                        >
                            <span className={styles.timelineName}>{animation.name || t('pet.studio.unnamed')}</span>
                            <span className={styles.timelineTrack}>
                                <span
                                    className={styles.timelineBar}
                                    data-index={index % 4}
                                    style={{width: `${Math.max(4, (durations[index] / max) * 100)}%`}}
                                />
                            </span>
                            <span className={styles.timelineMs}>
                                {animationDuration(animation)} ms
                            </span>
                        </button>
                    ))}
                </div>
            )}
            {draft.transitions.length > 0 && (
                <div className={styles.timelineLinks}>
                    <span className={styles.timelineLinksTitle}>{t('pet.studio.timelineLinks')}</span>
                    {draft.transitions.map((transition) => (
                        <span key={transition.id} className={styles.timelineLink}>
                            {transition.from} → {transition.to} · {transition.animation}
                        </span>
                    ))}
                </div>
            )}
        </section>
    );
}
