import {
  API_SECONDS,
  DOWNLOAD_SECONDS,
  LEAST_ZIP_GIB,
  loosened,
  MOST_ZIP_GIB,
  USUAL_DAILY_GIB,
  usesZip,
  type Settings,
} from '../../shared/settings.ts';
import { Choice, Condition, NumberField, Toggle } from './fields.tsx';
import type { GroupProps } from './settings-section.tsx';

export function SavingFields({ settings, overview, abilities, t, onChange }: GroupProps) {
  const { saving } = settings;
  const { platform } = overview;
  const zip = usesZip(settings, platform);
  const fewerPrompts = zip && saving.singleZip && saving.conflict === 'rename';
  const change = (part: Partial<Settings['saving']>) =>
    onChange({ ...settings, saving: { ...saving, ...part } });

  return (
    <div class="group">
      <Toggle
        label={t('settings.autoStart')}
        checked={settings.autoStart}
        onChange={(autoStart) => onChange({ ...settings, autoStart })}
      />
      <Toggle
        label={t('saving.skipSaved')}
        checked={saving.skipSaved}
        onChange={(skipSaved) => change({ skipSaved })}
      />
      <Condition
        label={t('saving.zip')}
        checked={zip}
        onChange={(zip) => change({ zip })}
      >
        <Choice
          label={t('saving.zipMode')}
          value={saving.singleZip ? 'single' : 'split'}
          options={[['single', t('saving.singleZip')], ['split', t('saving.splitZip')]]}
          onChange={(mode) => change({ singleZip: mode === 'single' })}
        />
        {saving.singleZip ? (
          <p class="note">{t('saving.singleHelp')}</p>
        ) : (
          <NumberField
            label={t('saving.zipGibibytes')}
            value={saving.zipGibibytes}
            least={LEAST_ZIP_GIB}
            most={MOST_ZIP_GIB}
            t={t}
            onChange={(zipGibibytes) => change({ zipGibibytes })}
          />
        )}
        {!saving.singleZip && <p class="note">{t('saving.zipHelp')}</p>}
      </Condition>
      {platform !== 'firefox-android' && (
        <Choice
          label={t('saving.conflict')}
          value={saving.conflict}
          options={(['rename', 'overwrite', 'ask'] as const).map(
            (choice) => [choice, t(`conflict.${choice}`)] as const,
          )}
          onChange={(conflict) => change({ conflict })}
        />
      )}
      {saving.conflict === 'ask' && platform === 'firefox' && (
        <p class="note">{t('conflict.askFirefox')}</p>
      )}
      {platform !== 'firefox-android' && (
        <div class="save-shortcut">
          <p class="note">{t(fewerPrompts ? 'saving.promptsReady' : 'saving.fewerPromptsHelp')}</p>
          {!fewerPrompts && (
            <button
              type="button"
              class="action"
              onClick={() => change({ zip: true, singleZip: true, conflict: 'rename' })}
            >
              {t('saving.fewerPrompts')}
            </button>
          )}
        </div>
      )}
      {abilities?.notifications && (
        <Toggle
          label={t('saving.notify')}
          checked={settings.notify}
          onChange={(notify) => onChange({ ...settings, notify })}
        />
      )}
      {abilities?.notifications && settings.notify && (
        <p class="note">{t('saving.notifyHelp')}</p>
      )}
    </div>
  );
}

/** Every value that is less safe than usual is met with its risk. */
export function ProtectionFields({ settings, t, onChange }: GroupProps) {
  const { saving, protection } = settings;
  const { dailyLimit } = saving;
  const loose = loosened(settings);
  const changeWaits = (part: Partial<Settings['protection']>) =>
    onChange({ ...settings, protection: { ...protection, ...part } });
  const changeLimit = (part: Partial<Settings['saving']['dailyLimit']>) =>
    onChange({ ...settings, saving: { ...saving, dailyLimit: { ...dailyLimit, ...part } } });
  const range = ({ least, most }: { least: number; most: number }) => ({
    least: String(least),
    most: String(most),
  });

  return (
    <div class="group">
      <p class="note">{t('protection.help')}</p>
      <NumberField
        label={t('protection.api', range(API_SECONDS))}
        value={protection.apiSeconds}
        least={API_SECONDS.least}
        most={API_SECONDS.most}
        t={t}
        onChange={(apiSeconds) => changeWaits({ apiSeconds })}
      />
      {loose.api && <Risk text={t('protection.apiRisk', { usual: String(API_SECONDS.usual) })} />}
      <NumberField
        label={t('protection.download', range(DOWNLOAD_SECONDS))}
        value={protection.downloadSeconds}
        least={DOWNLOAD_SECONDS.least}
        most={DOWNLOAD_SECONDS.most}
        t={t}
        onChange={(downloadSeconds) => changeWaits({ downloadSeconds })}
      />
      {loose.download && (
        <Risk text={t('protection.downloadRisk', { usual: String(DOWNLOAD_SECONDS.usual) })} />
      )}
      <Condition
        label={t('saving.dailyLimit')}
        checked={dailyLimit.on}
        onChange={(on) => changeLimit({ on })}
      >
        <NumberField
          label={t('saving.gibibytes')}
          value={dailyLimit.gibibytes}
          least={0.1}
          most={10_000}
          t={t}
          onChange={(gibibytes) => changeLimit({ gibibytes })}
        />
      </Condition>
      {loose.daily && <Risk text={t('saving.risk', { usual: String(USUAL_DAILY_GIB) })} />}
      <p class="note">{t('protection.fixed')}</p>
    </div>
  );
}

function Risk({ text }: { text: string }) {
  return (
    <p class="warning" role="alert">
      {text}
    </p>
  );
}
