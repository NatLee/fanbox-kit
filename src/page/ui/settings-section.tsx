import { Fragment, type ComponentChildren, type Ref } from 'preact';
import { useState } from 'preact/hooks';
import type { Post } from '../../core/fanbox/post.ts';
import { DEFAULT_NAMING } from '../../core/naming/default-path.ts';
import { FILE_TYPES } from '../../core/select/file-type.ts';
import type { Filter, TextCondition } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import type { Overview } from '../../shared/jobs.ts';
import type { Abilities } from '../../shared/messages.ts';
import { isLoosened, layoutFor, usesZip, type Settings } from '../../shared/settings.ts';
import type { SettingsActions } from '../settings-editor.ts';
import { Choice, Condition, LinesField, PublicationDates, TextField, Toggle } from './fields.tsx';
import { AppearanceFields, DataFields, Shortcuts } from './general-settings.tsx';
import { Icon, type SymbolName } from './icon.tsx';
import { previewNames, previewSample } from './preview.ts';
import { ProtectionFields, SavingFields } from './saving-settings.tsx';
import { TemplateField } from './template-field.tsx';
import { NamePreview } from './name-preview.tsx';
import { fileTypeNotice, selectedParts } from './wording.ts';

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
  actions: SettingsActions;
  t: Translate;
  onChange: (settings: Settings) => void;
}

interface Section {
  icon: SymbolName;
  label: string;
  summary?: string;
  warning?: boolean;
  fields: ComponentChildren;
}

/** The panel and the full settings tab expose the same groups and controls. */
export function settingsGroups(props: GroupProps) {
  const { settings, overview, abilities, t, onChange } = props;
  const { filter, contents, appearance, saving } = settings;
  const enabled = Object.values(filter).filter((rule) => rule.on).length;
  const loose = isLoosened(settings);
  const workflow: Section[] = [
    {
      icon: 'creator',
      label: t('settings.contents'),
      summary: t('settings.active', { count: String(selectedParts(contents).length) }),
      fields: <ContentsFields {...props} />,
    },
    { icon: 'naming', label: t('settings.naming'), fields: <NamingFields {...props} /> },
    {
      icon: 'filter',
      label: t('settings.filter'),
      summary: t('settings.active', { count: String(enabled) }),
      fields: (
        <FilterFields
          filter={filter}
          t={t}
          onChange={(filter) => onChange({ ...settings, filter })}
        />
      ),
    },
    {
      icon: 'jobs',
      label: t('settings.saving'),
      summary: t(!usesZip(settings, overview.platform)
        ? 'saving.individual'
        : saving.singleZip ? 'saving.singleZip' : 'saving.splitZip'),
      fields: <SavingFields {...props} />,
    },
    {
      icon: 'shield',
      label: t('settings.protection'),
      warning: loose,
      summary: loose
        ? t('settings.loosened')
        : t('settings.daily', { limit: String(saving.dailyLimit.gibibytes) }),
      fields: <ProtectionFields {...props} />,
    },
  ];
  const preferences: Section[] = [
    {
      icon: 'theme',
      label: t('settings.appearance'),
      summary: t(`theme.${appearance.theme}`),
      fields: <AppearanceFields {...props} />,
    },
  ];
  if (abilities?.shortcuts) {
    preferences.push({
      icon: 'keyboard',
      label: t('shortcuts.title'),
      fields: <Shortcuts shortcuts={abilities.shortcuts} platform={overview.platform} t={t} />,
    });
  }
  preferences.push({ icon: 'history', label: t('settings.data'), fields: <DataFields {...props} /> });
  return [
    { label: t('settings.workflow'), sections: workflow },
    { label: t('settings.preferences'), sections: preferences },
  ];
}

export function SettingsSection(props: GroupProps & { savingRef: Ref<HTMLDetailsElement> }) {
  return (
    <section class="settings-list">
      {settingsGroups(props).map(({ label, sections }, index) => (
        <Fragment key={index}>
          <h2>{label}</h2>
          <div class="settings-group">
            {sections.map(({ icon, label, summary, warning, fields }) => (
              <details key={icon} ref={icon === 'jobs' ? props.savingRef : null}>
                <summary>
                  <Icon name={icon} />
                  {label}
                  {summary && (
                    <span class={warning ? 'setting-value warning' : 'setting-value'}>{summary}</span>
                  )}
                </summary>
                {fields}
              </details>
            ))}
          </div>
        </Fragment>
      ))}
    </section>
  );
}

function ContentsFields({ settings, t, onChange }: GroupProps) {
  const { contents } = settings;
  const notice = fileTypeNotice(settings, t);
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
      <p class="note attachment-help">{t('contents.attachmentsHint')}</p>
      {notice && <p class="warning" role="status">{notice}</p>}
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
  const { paths, clash, examples } = known
    ? previewNames(known, settings, platform, now, t)
    : previewSample(settings, platform, now, t);

  return (
    <div class="group naming">
      <p class="note">{t('naming.guide')}</p>
      <div class="naming-cards">
        {(['images', 'others'] as const).map((kind) => (
          <TemplateField
            key={`${kind} ${drafts}`}
            kind={kind}
            value={naming[kind]}
            example={examples[kind]}
            t={t}
            onChange={(next) => change({ [kind]: next })}
          />
        ))}
      </div>
      <div class="between naming-preview-title">
        <h3>{t(known ? 'naming.previewKnown' : 'naming.previewSample')}</h3>
        <button
          type="button"
          onClick={() => {
            setResets(resets + 1);
            change(DEFAULT_NAMING);
          }}
        >
          <Icon name="retry" size={14} />{t('naming.reset')}
        </button>
      </div>
      {paths.length === 0 && <p class="note">{t('naming.previewEmpty')}</p>}
      <NamePreview paths={paths.slice(0, SHOWN_PATHS)} />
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

      <Condition label={t('filter.fee')} checked={fee.on} onChange={(on) => change('fee', { on })}>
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
        <PublicationDates
          value={published}
          t={t}
          onChange={(dates) => change('published', dates)}
        />
        <p class="note">{t('range.help')}</p>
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
