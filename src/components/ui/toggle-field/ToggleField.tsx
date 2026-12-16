import {useTranslation} from 'react-i18next';
import {isMobilePlatform} from '../../../utils/platform';
import {Field} from '../field';
import {UnderlineRadioGroup} from '../radio-group';
import {SettingRow} from '../setting-row';
import styles from './ToggleField.module.css';

export interface ToggleFieldProps {
    label: string;
    hint?: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/**
 * 设置里的开关行。
 *
 * 桌面沿用「启用 / 禁用」行内单选；手机用整行可点的开关行（role=switch），
 * 与安卓设置一致，不再把两个单选文字塞进行尾。
 */
export function ToggleField({label, hint, checked, onChange}: ToggleFieldProps) {
    const {t} = useTranslation();
    const mobile = isMobilePlatform();

    if (!mobile) {
        return (
            <Field label={label} hint={hint}>
                <UnderlineRadioGroup
                    name={`toggle-${label}`}
                    value={checked ? 'on' : 'off'}
                    onChange={(value) => onChange(value === 'on')}
                    options={[
                        {value: 'on', label: t('common.enable')},
                        {value: 'off', label: t('common.disable')},
                    ]}
                />
            </Field>
        );
    }

    return (
        <SettingRow
            label={label}
            hint={hint}
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            right={
                <span
                    className={styles.switch}
                    data-on={checked}
                    data-theme-component="toggleSwitch"
                    aria-hidden="true"
                >
                    <i className={styles.switchKnob} data-theme-part="knob"/>
                </span>
            }
        />
    );
}

export default ToggleField;
