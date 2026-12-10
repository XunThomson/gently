import {useTranslation} from 'react-i18next';
import {Button} from '../../../components/ui/button';
import {petDevToolsEnabled} from '../../../config/devFeatures';
import {isTauriHost, windowService} from '../../../services';
import {useActions, useSelect} from '../../../store';
import styles from '../setting.module.css';
import {ToggleField} from './toggle-field';

/**
 * 设置页的宠物开关（R145 收敛）。
 *
 * 用户明确要求：设置里的宠物配置**只保留启用项**。锁定、大小、走动、安装包
 * 这些都已经收进宠物自己的控制面板（独立窗口，后续接入），不再在设置页重复一份，
 * 避免「设置里改一次、面板里又改一次」的双入口。
 */
export function PetCard() {
    const {t} = useTranslation();
    const enabled = useSelect((state) => state.ui.petEnabled);
    const {setPetEnabled} = useActions().ui;

    return (
        <>
            <ToggleField
                label={t('page.setting.petToggle')}
                hint={t('page.setting.petHint')}
                checked={enabled}
                onChange={setPetEnabled}
            />
            {/* 控制面板是独立窗口（R145）；入口不能只藏在宠物右键菜单里，
                否则用户打开设置页后根本不知道它存在（R149 用户实测）。 */}
            <div className={styles.inlineActions}>
                <Button
                    size="sm"
                    variant="ghost"
                    disabled={!enabled}
                    onClick={() => void windowService.showPetPanel()}
                >
                    {t('page.setting.petOpenPanel')}
                </Button>
                {/* 开发面板只在 Tauri dev 构建里存在；普通宠物设置是产品能力，不受此开关影响。 */}
                {petDevToolsEnabled && isTauriHost() && (
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void windowService.showPetDevPanel()}
                    >
                        {t('pet.dev.open')}
                    </Button>
                )}
            </div>
            {!enabled && <p className={styles.hint}>{t('page.setting.petPanelNeedsEnabled')}</p>}
        </>
    );
}

export default PetCard;
