import {useTranslation} from 'react-i18next';
import {Page} from '../../components/ui/page';
import {VinylStage} from '../../components/vinyl/VinylStage';
import {useSelect} from '../../store';
import styles from './hot.module.css';

/**
 * 发现页（R145 → R146）。
 *
 * 原来的「热门推荐」依赖推荐数据与源侧推荐，数据质量有限且已被裁掉；
 * 现在 `/hot` 只保留**发现**：一张 Three.js 的唱片/封套场景，作为后续
 * 「播放器背景/视觉实验」的落点。手机端在 `MobileShell` 里被重定向回主页，
 * 这个页面只服务桌面端。
 *
 * R146：舞台抽成共享组件（`components/vinyl`），沉浸页复用同一份 3D 场景；
 * 发现页保留自己的文案与封面背板，沉浸页则**不要图片背景**。
 */
export default function HotView() {
    const {t} = useTranslation();
    const playing = useSelect((s) => s.player.playing);
    const detail = useSelect((s) => s.player.detail);
    const current = useSelect((s) => s.player.current);
    const background = useSelect((s) => s.ui.background);
    const customBackground = Boolean(background.asset) || background.kind === 'web';
    const artwork = detail?.artwork ?? current?.artwork ?? '';

    return (
        <Page title={t('page.hot.discoverTitle')} subtitle={t('page.hot.discoverSubtitle')}>
            <section className={styles.section}>
                <VinylStage
                    backgroundUrl={artwork}
                    coverUrl={artwork}
                    playing={playing}
                    customBackground={customBackground}
                />
            </section>
        </Page>
    );
}
