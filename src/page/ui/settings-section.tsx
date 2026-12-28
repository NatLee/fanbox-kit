import { useState } from 'preact/hooks';
import type { Post } from '../../core/fanbox/post.ts';
import { DEFAULT_NAMING } from '../../core/naming/default-path.ts';
import { FILE_TYPES } from '../../core/select/file-type.ts';
import type { Filter, TextCondition } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import type { Overview } from '../../shared/jobs.ts';
import type { Abilities } from '../../shared/messages.ts';
import { isLoosened, layoutFor, usesZip, type Settings } from '../../shared/settings.ts';
import type { Actions } from './app.tsx';
import { Choice, Condition, LinesField, TextField, Toggle } from './fields.tsx';
import { AppearanceFields, DataFields, Shortcuts } from './general-settings.tsx';
import { previewNames, previewSample } from './preview.ts';
import { ProtectionFields, SavingFields } from './saving-settings.tsx';
import { TemplateField } from './template-field.tsx';

/** What every group of settings gets. */
export interface GroupProps {
  settings: Settings;
  overview: Overview;
  /** Null until the background has told. */
  abilities: Abilities | null;
  /** The post on this page, if it was read before. */
  known: Post | null;
  /** Rises when all settings were replaced, so that drafts are given up. */
  round: number;
  /** What the last export, import or reset led to. */
  results: { settings: string; history: string };
  actions: Actions;
  t: Translate;
  onChange: (settings: Settings) => void;
}

export function SettingsSection(props: GroupProps) {
  const { settings, overview, abilities, t, onChange } = props;
  return (
    <section>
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
        <SavingFields {...props} />
      </details>
      <details>
        <summary>
          {t('settings.protection')}
          {isLoosened(settings) && <span class="warning"> ({t('settings.loosened')})</span>}
        </summary>
        <ProtectionFields {...props} />
      </details>
      <details>
        <summary>{t('settings.appearance')}</summary>
        <AppearanceFields {...props} />
      </details>
      {abilities?.shortcuts && (
        <details>
          <summary>{t('shortcuts.title')}</summary>
          <Shortcuts shortcuts={abilities.shortcuts} platform={overview.platform} t={t} />
        </details>
      )}
      <details>
        <summary>{t('settings.data')}</summary>
        <DataFields {...props} />
      </details>
    </section>
  );
}

function ContentsFields({ settings, t, onChange }: GroupProps) {
  const { contents } = settings;
  const change = (part: Partial<Settings['contents']>) =>
    onChange({ ...settings, contents: { ...contents, ...part } });
  return (
    <div class="group">
      <Choice
        label={t('contents.images')}
        value={contents.images}
        options={(['original', 'reduced', 'none'] as const).map(
          (choice) => [choice, t(`contents.images.${choice}`)] as const,
        )}
        onChange={(images) => change({ images })}
      />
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
        <Choice
          label={t('contents.textFormat')}
          value={contents.textFormat}
          options={(['html', 'text'] as const).map(
            (choice) => [choice, t(`contents.textFormat.${choice}`)] as const,
          )}
          onChange={(textFormat) => change({ textFormat })}
        />
      )}
      <p class="note">{t('settings.nextJob')}</p>
    </div>
  );
}

const SHOWN_PATHS = 8;

function NamingFields({ settings, overview, known, round, t, onChange }: GroupProps) {
  const { naming } = settings;
  const { platform } = overview;
  // A draft with a mistake is not stored, so resetting has to clear it as well.
  const [resets, setResets] = useState(0);
  const drafts = `${round}/${resets}`;
  const change = (part: Partial<Settings['naming']>) =>
    onChange({ ...settings, naming: { ...naming, ...part } });
  const now = Date.now();
  const { paths, clash } = known
    ? previewNames(known, settings, platform, now, t)
    : previewSample(settings, platform, now, t);

  return (
    <div class="group">
      <TemplateField
        key={`images ${drafts}`}
        label={t('naming.images')}
        value={naming.images}
        t={t}
        onChange={(images) => change({ images })}
      />
      <TemplateField
        key={`others ${drafts}`}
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
        <button
          type="button"
          onClick={() => {
            setResets(resets + 1);
            change(DEFAULT_NAMING);
          }}
        >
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
