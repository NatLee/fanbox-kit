import type { Post } from '../../core/fanbox/post.ts';
import { DEFAULT_NAMING } from '../../core/naming/default-path.ts';
import { FILE_TYPES } from '../../core/select/file-type.ts';
import type { Filter, TextCondition } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import type { Platform } from '../../shared/browser.ts';
import type { Overview } from '../../shared/jobs.ts';
import { layoutFor, usesZip, type Settings } from '../../shared/settings.ts';
import type { Actions } from './app.tsx';
import { Condition, LinesField, TextField, Toggle } from './fields.tsx';
import { previewNames, previewSample } from './preview.ts';
import { HistoryFields, SavingFields } from './saving-settings.tsx';
import { TemplateField } from './template-field.tsx';

interface SettingsSectionProps {
  settings: Settings;
  overview: Overview;
  historyResult: string;
  actions: Actions;
  platform: Platform;
  /** The post on this page, if it was read before. */
  known: Post | null;
  t: Translate;
  onChange: (settings: Settings) => void;
}

export function SettingsSection(props: SettingsSectionProps) {
  const { settings, overview, historyResult, actions, t, onChange } = props;
  return (
    <section>
      <h2>{t('settings.title')}</h2>
      <details>
        <summary>{t('settings.contents')}</summary>
        <ContentsFields {...props} />
      </details>
      <details>
        <summary>{t('settings.naming')}</summary>
        <NamingFields {...props} />
      </details>
      <details>
        <summary>{t('settings.filter')}</summary>
        <FilterFields
          filter={settings.filter}
          t={t}
          onChange={(filter) => onChange({ ...settings, filter })}
        />
      </details>
      <details>
        <summary>{t('settings.saving')}</summary>
        <SavingFields {...{ settings, overview, t, onChange }} />
      </details>
      <details>
        <summary>{t('settings.history')}</summary>
        <HistoryFields size={overview.historySize} result={historyResult} t={t} actions={actions} />
      </details>
    </section>
  );
}

function ContentsFields({ settings, t, onChange }: SettingsSectionProps) {
  const { contents } = settings;
  const change = (part: Partial<Settings['contents']>) =>
    onChange({ ...settings, contents: { ...contents, ...part } });
  return (
    <div class="group">
      <label class="field">
        <span>{t('contents.images')}</span>
        <select
          value={contents.images}
          onChange={(event) =>
            change({ images: event.currentTarget.value as Settings['contents']['images'] })
          }
        >
          {(['original', 'reduced', 'none'] as const).map((choice) => (
            <option key={choice} value={choice}>
              {t(`contents.images.${choice}`)}
            </option>
          ))}
        </select>
      </label>
      <Toggle
        label={t('contents.attachments')}
        checked={contents.attachments}
        onChange={(attachments) => change({ attachments })}
      />
      <Toggle
        label={t('contents.cover')}
        checked={contents.cover}
        onChange={(cover) => change({ cover })}
      />
      <Toggle
        label={t('contents.body')}
        checked={contents.body}
        onChange={(body) => change({ body })}
      />
      <Toggle
        label={t('contents.links')}
        checked={contents.links}
        onChange={(links) => change({ links })}
      />
      <Toggle
        label={t('contents.comments')}
        checked={contents.comments}
        onChange={(comments) => change({ comments })}
      />
      {contents.comments && <p class="note">{t('contents.commentsHint')}</p>}
      {(contents.body || contents.comments) && (
        <label class="field">
          <span>{t('contents.textFormat')}</span>
          <select
            value={contents.textFormat}
            onChange={(event) =>
              change({ textFormat: event.currentTarget.value === 'text' ? 'text' : 'html' })
            }
          >
            <option value="html">{t('contents.textFormat.html')}</option>
            <option value="text">{t('contents.textFormat.text')}</option>
          </select>
        </label>
      )}
      <Toggle
        label={t('settings.autoStart')}
        checked={settings.autoStart}
        onChange={(autoStart) => onChange({ ...settings, autoStart })}
      />
      <p class="note">{t('settings.nextJob')}</p>
    </div>
  );
}

const SHOWN_PATHS = 8;

function NamingFields({ settings, platform, known, t, onChange }: SettingsSectionProps) {
  const { naming } = settings;
  const change = (part: Partial<Settings['naming']>) =>
    onChange({ ...settings, naming: { ...naming, ...part } });
  const now = Date.now();
  const { paths, clash } = known
    ? previewNames(known, settings, platform, now, t)
    : previewSample(settings, platform, now, t);

  return (
    <div class="group">
      <TemplateField
        label={t('naming.images')}
        value={naming.images}
        t={t}
        onChange={(images) => change({ images })}
      />
      <TemplateField
        label={t('naming.others')}
        value={naming.others}
        t={t}
        onChange={(others) => change({ others })}
      />
      <p class="note">{t('naming.help')}</p>
      <h3>{t(known ? 'naming.previewKnown' : 'naming.previewSample')}</h3>
      {paths.length === 0 && <p class="note">{t('naming.previewEmpty')}</p>}
      <ul class="paths">
        {paths.slice(0, SHOWN_PATHS).map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
      {paths.length > SHOWN_PATHS && (
        <p class="note">{t('naming.more', { count: String(paths.length - SHOWN_PATHS) })}</p>
      )}
      {clash && (
        <p class="warning" role="status">
          {t('naming.clash')}
        </p>
      )}
      {layoutFor(settings, platform) === 'flat' && <p class="note">{t('naming.flat')}</p>}
      {usesZip(settings, platform) && <p class="note">{t('naming.inZip')}</p>}
      <div class="buttons">
        <button type="button" onClick={() => change(DEFAULT_NAMING)}>
          {t('naming.reset')}
        </button>
      </div>
    </div>
  );
}

interface FilterFieldsProps {
  filter: Filter;
  t: Translate;
  onChange: (filter: Filter) => void;
}

function FilterFields({ filter, t, onChange }: FilterFieldsProps) {
  const { fileType, fee, published, postId } = filter;
  const change = <K extends keyof Filter>(key: K, part: Partial<Filter[K]>) =>
    onChange({ ...filter, [key]: { ...filter[key], ...part } });

  return (
    <div class="group">
      <p class="note">{t('filter.help')}</p>

      <Condition
        label={t('filter.fileType')}
        checked={fileType.on}
        onChange={(on) => change('fileType', { on })}
      >
        {FILE_TYPES.map((type) => (
          <Toggle
            key={type}
            label={t(`fileType.${type}`)}
            checked={fileType.allowed.includes(type)}
            onChange={(allow) =>
              change('fileType', {
                allowed: FILE_TYPES.filter((other) =>
                  other === type ? allow : fileType.allowed.includes(other),
                ),
              })
            }
          />
        ))}
      </Condition>

      <Condition
        label={t('filter.fee')}
        checked={fee.on}
        onChange={(on) => change('fee', { on })}
      >
        <Toggle
          label={t('fee.free')}
          checked={fee.free}
          onChange={(free) => change('fee', { free })}
        />
        <Toggle
          label={t('fee.paid')}
          checked={fee.paid}
          onChange={(paid) => change('fee', { paid })}
        />
        {fee.paid && (
          <div class="pair">
            <TextField
              label={t('fee.min')}
              digitsOnly
              value={fee.min === null ? '' : String(fee.min)}
              onChange={(text) => change('fee', { min: text === '' ? null : Number(text) })}
            />
            <TextField
              label={t('fee.max')}
              digitsOnly
              value={fee.max === null ? '' : String(fee.max)}
              onChange={(text) => change('fee', { max: text === '' ? null : Number(text) })}
            />
          </div>
        )}
      </Condition>

      <Condition
        label={t('filter.published')}
        checked={published.on}
        onChange={(on) => change('published', { on })}
      >
        <div class="pair">
          <TextField
            label={t('range.from')}
            type="date"
            value={published.from}
            onChange={(from) => change('published', { from })}
          />
          <TextField
            label={t('range.until')}
            type="date"
            value={published.until}
            onChange={(until) => change('published', { until })}
          />
        </div>
      </Condition>

      <Condition
        label={t('filter.postId')}
        checked={postId.on}
        onChange={(on) => change('postId', { on })}
      >
        <div class="pair">
          <TextField
            label={t('range.from')}
            digitsOnly
            value={postId.from}
            onChange={(from) => change('postId', { from })}
          />
          <TextField
            label={t('range.until')}
            digitsOnly
            value={postId.until}
            onChange={(until) => change('postId', { until })}
          />
        </div>
      </Condition>

      <TextConditionFields
        label={t('filter.title')}
        condition={filter.title}
        t={t}
        onChange={(part) => change('title', part)}
      />
      <TextConditionFields
        label={t('filter.attachmentName')}
        condition={filter.attachmentName}
        t={t}
        onChange={(part) => change('attachmentName', part)}
      />
      <p class="note">{t('settings.nextJob')}</p>
    </div>
  );
}

function TextConditionFields(props: {
  label: string;
  condition: TextCondition;
  t: Translate;
  onChange: (part: Partial<TextCondition>) => void;
}) {
  const { label, condition, t, onChange } = props;
  return (
    <Condition label={label} checked={condition.on} onChange={(on) => onChange({ on })}>
      <LinesField
        label={t('text.include')}
        hint={t('text.includeHint')}
        values={condition.include}
        onChange={(include) => onChange({ include })}
      />
      <LinesField
        label={t('text.exclude')}
        hint={t('text.excludeHint')}
        values={condition.exclude}
        onChange={(exclude) => onChange({ exclude })}
      />
    </Condition>
  );
}
