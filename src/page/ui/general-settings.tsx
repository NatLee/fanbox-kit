import type { Translate } from '../../locales/index.ts';
import type { Platform } from '../../shared/browser.ts';
import type { Abilities } from '../../shared/messages.ts';
import type { Settings } from '../../shared/settings.ts';
import { Choice, ConfirmedButton, JsonFileField } from './fields.tsx';
import type { GroupProps } from './settings-section.tsx';

export function AppearanceFields({ settings, t, onChange }: GroupProps) {
  const { appearance } = settings;
  const change = (part: Partial<Settings['appearance']>) =>
    onChange({ ...settings, appearance: { ...appearance, ...part } });
  return (
    <div class="group">
      <Choice
        label={t('appearance.language')}
        value={appearance.language}
        options={(['auto', 'en', 'zh-TW'] as const).map(
          (choice) => [choice, t(`language.${choice}`)] as const,
        )}
        onChange={(language) => change({ language })}
      />
      <Choice
        label={t('appearance.theme')}
        value={appearance.theme}
        options={(['auto', 'light', 'dark'] as const).map(
          (choice) => [choice, t(`theme.${choice}`)] as const,
        )}
        onChange={(theme) => change({ theme })}
      />
    </div>
  );
}

interface ShortcutsProps {
  shortcuts: NonNullable<Abilities['shortcuts']>;
  platform: Platform;
  t: Translate;
}

/** Shows the keys in use. Only the browser itself can change them. */
export function Shortcuts({ shortcuts, platform, t }: ShortcutsProps) {
  return (
    <div class="group">
      <dl>
        {(['panel', 'post'] as const).map((name) => (
          <div key={name}>
            <dt>{t(`shortcuts.${name}`)}</dt>
            <dd>{shortcuts[name] || t('shortcuts.none')}</dd>
          </div>
        ))}
      </dl>
      <p class="note">{t(platform === 'chrome' ? 'shortcuts.chrome' : 'shortcuts.firefox')}</p>
    </div>
  );
}

export function DataFields(props: GroupProps) {
  const { overview, results, actions, t } = props;
  const { historySize } = overview;
  return (
    <div class="group">
      <h3>{t('settingsFile.title')}</h3>
      <div class="buttons">
        <button type="button" onClick={actions.exportSettings}>
          {t('settingsFile.export')}
        </button>
      </div>
      <JsonFileField label={t('settingsFile.import')} onChoose={actions.importSettings} />
      <ConfirmedButton
        label={t('settingsFile.reset')}
        question={t('settingsFile.resetQuestion')}
        t={t}
        onConfirm={actions.resetSettings}
      />
      <p class="note" role="status">
        {results.settings}
      </p>

      <h3>{t('history.title')}</h3>
      <p>{t('history.size', { count: String(historySize) })}</p>
      <p class="note">{t('history.help')}</p>
      <div class="buttons">
        <button type="button" disabled={historySize === 0} onClick={actions.exportHistory}>
          {t('history.export')}
        </button>
      </div>
      <JsonFileField label={t('history.import')} onChoose={actions.importHistory} />
      <ConfirmedButton
        label={t('history.clear')}
        question={t('history.clearQuestion')}
        disabled={historySize === 0}
        t={t}
        onConfirm={actions.clearHistory}
      />
      <p class="note" role="status">
        {results.history}
      </p>
    </div>
  );
}
