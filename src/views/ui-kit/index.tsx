import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Slider from '@radix-ui/react-slider';
import * as Switch from '@radix-ui/react-switch';
import * as Tabs from '@radix-ui/react-tabs';
import {Page} from '../../components/ui/page';
import styles from './ui-kit.module.css';

/**
 * Radix 原语样板（experiment/ui-framework）。
 *
 * 这不是要替换全部页面，而是验证「换交互框架但不丢项目特点」：
 * - 交互/焦点/键盘/aria 交给 Radix；
 * - 视觉仍由现有 theme token + CSS Module 控制，不引入 Tailwind；
 * - 组件 API 不依赖 Radix 的样式约定。
 */
export default function UiKitView() {
    const {t} = useTranslation();
    const [sound, setSound] = useState(true);
    const [volume, setVolume] = useState([62]);
    const [tab, setTab] = useState('controls');

    return (
        <Page title={t('page.uiKit.title')} subtitle={t('page.uiKit.subtitle')}>
            <Tabs.Root value={tab} onValueChange={setTab} className={styles.tabs}>
                <Tabs.List className={styles.tabList} aria-label={t('page.uiKit.title')}>
                    <Tabs.Trigger value="controls" className={styles.tab}>
                        {t('page.uiKit.controls')}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="overlays" className={styles.tab}>
                        {t('page.uiKit.overlays')}
                    </Tabs.Trigger>
                </Tabs.List>

                <Tabs.Content value="controls" className={styles.panel}>
                    <div className={styles.row}>
                        <span>{t('page.uiKit.switch')}</span>
                        <Switch.Root
                            className={styles.switch}
                            checked={sound}
                            onCheckedChange={setSound}
                        >
                            <Switch.Thumb className={styles.switchThumb}/>
                        </Switch.Root>
                    </div>

                    <div className={styles.row}>
                        <span>{t('page.uiKit.slider')}</span>
                        <Slider.Root
                            className={styles.slider}
                            value={volume}
                            onValueChange={setVolume}
                            max={100}
                            step={1}
                            aria-label={t('page.uiKit.slider')}
                        >
                            <Slider.Track className={styles.sliderTrack}>
                                <Slider.Range className={styles.sliderRange}/>
                            </Slider.Track>
                            <Slider.Thumb className={styles.sliderThumb}/>
                        </Slider.Root>
                    </div>

                    <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                            <button type="button" className={styles.trigger}>
                                {t('page.uiKit.menu')}
                            </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                            <DropdownMenu.Content className={styles.menu} sideOffset={8}>
                                <DropdownMenu.Item className={styles.menuItem}>
                                    {t('page.uiKit.menuOne')}
                                </DropdownMenu.Item>
                                <DropdownMenu.Item className={styles.menuItem}>
                                    {t('page.uiKit.menuTwo')}
                                </DropdownMenu.Item>
                            </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                </Tabs.Content>

                <Tabs.Content value="overlays" className={styles.panel}>
                    <Dialog.Root>
                        <Dialog.Trigger asChild>
                            <button type="button" className={styles.trigger}>
                                {t('page.uiKit.dialog')}
                            </button>
                        </Dialog.Trigger>
                        <Dialog.Portal>
                            <Dialog.Overlay className={styles.overlay}/>
                            <Dialog.Content className={styles.dialog}>
                                <Dialog.Title className={styles.dialogTitle}>
                                    {t('page.uiKit.dialogTitle')}
                                </Dialog.Title>
                                <Dialog.Description className={styles.dialogDesc}>
                                    {t('page.uiKit.dialogDesc')}
                                </Dialog.Description>
                                <Dialog.Close asChild>
                                    <button type="button" className={styles.trigger}>
                                        {t('toolbar.close')}
                                    </button>
                                </Dialog.Close>
                            </Dialog.Content>
                        </Dialog.Portal>
                    </Dialog.Root>
                </Tabs.Content>
            </Tabs.Root>
        </Page>
    );
}
