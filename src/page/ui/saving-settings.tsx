import { useEffect, useState } from 'preact/hooks';
import type { Translate } from '../../locales/index.ts';
import type { Overview } from '../../shared/jobs.ts';
import { USUAL_DAILY_GIB, type Settings } from '../../shared/settings.ts';
import type { Actions } from './app.tsx';
import { Condition, Toggle } from './fields.tsx';

interface SavingFieldsProps {
  settings: Settings;
  overview: Overview;
  t: Translate;
  onChange: (settings: Settings) => void;
}

export function SavingFields({ settings, overview, t, onChange }: SavingFieldsProps) {
  const { saving } = settings;
  const { dailyLimit } = saving;
  const change = (part: Partial<Settings['saving']>) =>
    onChange({ ...settings, saving: { ...saving, ...part } });
  const loose = !dailyLimit.on || dailyLimit.gibibytes > USUAL_DAILY_GIB;

  return (
    <div class="group">
      <Toggle
        label={t('saving.skipSaved')}
        checked={saving.skipSaved}
        onChange={(skipSaved) => change({ skipSaved })}
      />
      {overview.platform !== 'firefox-android' && (
        <label class="field">
          <span>{t('saving.conflict')}</span>
          <select
            value={saving.conflict}
            onChange={(event) =>
              change({ conflict: event.currentTarget.value as Settings['saving']['conflict'] })
            }
          >
            {(['rename', 'overwrite', 'ask'] as const).map((choice) => (
              <option key={choice} value={choice}>
                {t(`conflict.${choice}`)}
              </option>
            ))}
          </select>
          {saving.conflict === 'ask' && overview.platform === 'firefox' && (
            <span class="note">{t('conflict.askFirefox')}</span>
          )}
        </label>
      )}
      <Condition
        label={t('saving.dailyLimit')}
        checked={dailyLimit.on}
        onChange={(on) => change({ dailyLimit: { ...dailyLimit, on } })}
      >
        <NumberField
          label={t('saving.gibibytes')}
          value={dailyLimit.gibibytes}
          onChange={(gibibytes) => change({ dailyLimit: { ...dailyLimit, gibibytes } })}
        />
      </Condition>
      {loose && (
        <p class="warning" role="status">
          {t('saving.risk', { usual: String(USUAL_DAILY_GIB) })}
        </p>
      )}
    </div>
  );
}

/** Stores nothing while the field is empty or zero. */
function NumberField(props: { label: string; value: number; onChange: (value: number) => void }) {
  const { label, value, onChange } = props;
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    if (Number(draft) !== value) setDraft(String(value));
  }, [value]);
  return (
    <label class="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min="0.1"
        step="any"
        value={draft}
        onInput={(event) => {
          setDraft(event.currentTarget.value);
          const number = Number(event.currentTarget.value);
          if (number >= 0.1) onChange(number);
        }}
        onBlur={() => setDraft(String(value))}
      />
    </label>
  );
}

interface HistoryFieldsProps {
  size: number;
  /** What the last import or export led to. */
  result: string;
  t: Translate;
  actions: Actions;
}

export function HistoryFields({ size, result, t, actions }: HistoryFieldsProps) {
  const [clearing, setClearing] = useState(false);
  return (
    <div class="group">
      <p>{t('history.size', { count: String(size) })}</p>
      <p class="note">{t('history.help')}</p>
      <div class="buttons">
        <button type="button" disabled={size === 0} onClick={actions.exportHistory}>
          {t('history.export')}
        </button>
        <button type="button" disabled={size === 0} onClick={() => setClearing(true)}>
          {t('history.clear')}
        </button>
      </div>
      <label class="field">
        <span>{t('history.import')}</span>
        <input
          type="file"
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            // Choosing the same file again should work, too.
            event.currentTarget.value = '';
            if (file) actions.importHistory(file);
          }}
        />
      </label>
      {clearing && (
        <div class="question" role="alertdialog" aria-label={t('history.clearQuestion')}>
          <p>{t('history.clearQuestion')}</p>
          <div class="buttons">
            <button
              type="button"
              onClick={() => {
                setClearing(false);
                actions.clearHistory();
              }}
            >
              {t('history.clear')}
            </button>
            <button type="button" onClick={() => setClearing(false)}>
              {t('question.cancel')}
            </button>
          </div>
        </div>
      )}
      <p class="note" role="status">
        {result}
      </p>
    </div>
  );
}
