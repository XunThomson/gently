import {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {PluginInfo} from '../../../types';
import {Button} from '../../../components/ui/button';
import {PluginAuth} from './plugin-auth';
import {PluginQrLogin} from './plugin-qr-login';
import {PluginWebLogin} from './plugin-web-login';
import styles from './plugin-login.module.css';

type LoginMethod = 'oauth' | 'web' | 'qr';

/**
 * 插件登录的统一入口（R149）。
 *
 * 之前的三种登录方式（OAuth / 内置浏览器 Cookie / 二维码）是**三张并列的卡**，
 * 用户不知道先点哪个，也看不出它们其实是互斥的登录方式。这里收成一张卡：
 * - 按清单能力生成方式列表；**支持 OAuth2 时优先**（安全性最好，令牌不进页面）；
 * - 否则默认「内置浏览器登录」：打开源站自己的登录页，自动抓 Cookie 落库；
 * - 二维码只作为插件实现了 `getLoginQr` 时的备选；
 * - 只有一种方式时不显示切换条，避免多一个无意义的选择。
 *
 * 手填凭据不算「登录方式」，仍由设置面板的「高级」区提供（保留给没有登录声明的插件）。
 */
export function PluginLogin({plugin, onConfirmed}: {plugin: PluginInfo; onConfirmed: () => void}) {
    const {t} = useTranslation();
    const methods = useMemo<LoginMethod[]>(() => {
        const list: LoginMethod[] = [];
        if (plugin.manifest?.oauth) list.push('oauth');
        if (plugin.manifest?.webLogin) list.push('web');
        if (plugin.manifest?.capabilities?.includes('loginQr')) list.push('qr');
        return list;
    }, [plugin.manifest]);

    /* OAuth2 优先；没有 OAuth 就用内置浏览器（统一策略），最后才是二维码。 */
    const preferred: LoginMethod = methods.includes('oauth')
        ? 'oauth'
        : methods.includes('web')
          ? 'web'
          : 'qr';
    const [method, setMethod] = useState<LoginMethod>(preferred);
    /* 插件清单可能在重载后改变支持的方式；选中的方式失效时立即回落到当前首选，
       不渲染上一份清单留下的登录组件。父级另用 key 确保切换插件时整卡重置。 */
    const activeMethod = methods.includes(method) ? method : preferred;

    if (methods.length === 0) return null;

    const labelOf = (value: LoginMethod): string => {
        switch (value) {
            case 'oauth':
                return t('page.plugin.loginOauth');
            case 'web':
                return t('page.plugin.loginWeb');
            case 'qr':
            default:
                return t('page.plugin.loginQr');
        }
    };

    return (
        <section className={styles.card} aria-label={t('page.plugin.loginTitle')}>
            <header className={styles.head}>
                <span className={styles.title}>{t('page.plugin.loginTitle')}</span>
                <p className={styles.hint}>
                    {activeMethod === 'oauth'
                        ? t('page.plugin.loginOauthHint')
                        : activeMethod === 'web'
                          ? t('page.plugin.loginWebHint')
                          : t('page.plugin.loginQrHint')}
                </p>
            </header>

            {methods.length > 1 && (
                <div className={styles.tabs} role="tablist" aria-label={t('page.plugin.loginTitle')}>
                    {methods.map((value) => (
                        <Button
                            key={value}
                            size="sm"
                            variant={value === activeMethod ? 'primary' : 'ghost'}
                            role="tab"
                            aria-selected={value === activeMethod}
                            onClick={() => setMethod(value)}
                        >
                            {labelOf(value)}
                        </Button>
                    ))}
                </div>
            )}

            {activeMethod === 'oauth' && <PluginAuth plugin={plugin}/>}
            {activeMethod === 'web' && (
                <PluginWebLogin pluginId={plugin.id} onConfirmed={onConfirmed}/>
            )}
            {activeMethod === 'qr' && (
                <PluginQrLogin pluginId={plugin.id} onConfirmed={onConfirmed}/>
            )}
        </section>
    );
}

export default PluginLogin;
