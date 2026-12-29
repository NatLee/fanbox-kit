import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { formatDate, parseTemplate, VARIABLES, type Template, type Token, type Variable } from '../../core/naming/template.ts';
import type { Translate } from '../../locales/index.ts';
import { Icon } from './icon.tsx';
import { editPart, movePart, sourceOf, usualToken, type Target } from './name-parts.ts';

interface Props {
  source: string;
  template: Template;
  t: Translate;
  onChange: (value: string) => void;
}

function tokenLabel(token: Token, t: Translate): string {
  if ('literal' in token) return token.literal.trim() ? token.literal : t('naming.space');
  return token.variable === 'file.index' ? t('naming.index') : t(`variable.${token.variable}`);
}

/** Each row corresponds to one folder, followed by the file stem. */
export function VisualNaming({ source, template, t, onChange }: Props) {
  const [editing, setTarget] = useState<(Target & { source: string }) | null>(null);
  // An update from another tab can remove the row currently being edited.
  const target = editing?.source === source ? editing : null;
  const trigger = useRef<HTMLButtonElement | null>(null);
  const folderButton = useRef<HTMLButtonElement>(null);
  const last = template.parts.length - 1;
  const toggle = (button: HTMLButtonElement, part: number, index: Target['index']) => {
    trigger.current = button;
    setTarget(target?.part === part && target.index === index ? null : { part, index, source });
  };
  const close = (text?: string) => {
    setTarget(null);
    if (text !== undefined) onChange(text);
  };
  useLayoutEffect(() => {
    if (target || !trigger.current) return;
    const button = trigger.current;
    (button.isConnected ? button : folderButton.current)?.focus({ preventScroll: true });
    trigger.current = null;
  }, [target]);

  return (
    <div class="name-structure">
      {template.parts.map((tokens, part) => {
        const filename = part === last;
        const label = filename ? t('naming.file') : t('naming.folder', { number: String(part + 1) });
        const add = t('naming.add', { part: label });
        const active = target?.part === part ? target.index : null;
        return (
          <div class="name-level" role="group" data-file={filename ? 'yes' : 'no'} aria-label={label} key={part}>
            <div class="name-row">
              <span class="name-kind" title={label}><Icon name={filename ? 'post' : 'creator'} size={17} /></span>
              <div class="name-fields">
                {tokens.map((token, index) => {
                  const space = 'literal' in token && !token.literal.trim();
                  const name = tokenLabel(token, t);
                  return (
                    <button
                      type="button"
                      key={index}
                      class={space ? 'name-space' : 'literal' in token ? 'name-text' : 'name-token'}
                      aria-expanded={active === index}
                      aria-label={name}
                      title={space ? name : sourceOf(token)}
                      onClick={(event) => toggle(event.currentTarget, part, index)}
                    >
                      {space ? <Icon name="space" size={14} /> : name}
                    </button>
                  );
                })}
                <button type="button" class="name-add" title={add} aria-label={add} aria-expanded={active === 'append'}
                  onClick={(event) => toggle(event.currentTarget, part, 'append')}>
                  <Icon name="plus" size={15} />
                </button>
              </div>
            </div>
            {target && active !== null && active !== 'folder' && (
              <FieldEditor key={active} {...{ target, template, t, close }} />
            )}
          </div>
        );
      })}
      <button type="button" class="name-new-folder" ref={folderButton} aria-expanded={target?.index === 'folder'}
        onClick={(event) => toggle(event.currentTarget, last, 'folder')}>
        <Icon name="plus" size={15} />{t('naming.addFolder')}
      </button>
      {target?.index === 'folder' && <FieldEditor {...{ target, template, t, close }} />}
    </div>
  );
}

interface EditorProps {
  target: Target;
  template: Template;
  t: Translate;
  close(text?: string): void;
}

/** Selecting a field never changes a user's saved template before they apply it. */
function FieldEditor({ target, template, t, close }: EditorProps) {
  const { part, index } = target;
  const tokens = template.parts[part]!;
  const existing = typeof index === 'number' ? tokens[index] : undefined;
  const [token, setToken] = useState<Token>(existing ?? usualToken(index === 'folder' ? 'post.title' : 'post.id'));
  const chooser = useRef<HTMLSelectElement>(null);
  useEffect(() => chooser.current?.focus(), []);
  const variable = 'variable' in token ? token.variable : null;
  const format = 'variable' in token ? token.format : token.literal;
  const rule = variable ? VARIABLES[variable] : 'literal';
  const result = editPart(template, target, token);
  const parsed = parseTemplate(result);
  const invalid = (rule === 'literal' && !format) || /[<>/]/.test(format ?? '');
  const issue = parsed.ok ? null : parsed.problems[0];
  const removal = existing ? editPart(template, target, null) : '';
  const removed = parseTemplate(removal);
  const changed = existing && sourceOf(existing) !== sourceOf(token);
  const left = typeof index === 'number' ? movePart(template, part, index, -1) : null;
  const right = typeof index === 'number' ? movePart(template, part, index, 1) : null;
  const inputLabel = rule === 'literal' ? 'naming.literal' : rule === 'separator' ? 'naming.separator' : 'naming.format';
  const presets = rule === 'date' ? ['YYYY-MM-DD', 'YYYYMMDD', 'YYYY-MM', 'YYYY']
    : rule === 'digits' ? ['0', '00', '000', '0000'] : [];
  const error = invalid ? t('naming.badLiteral') : issue
    ? t(`template.${issue.kind}`, { position: String(issue.at + 1), excerpt: issue.excerpt }) : '';
  return (
    <div class="name-editor" onKeyDown={(event) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopPropagation();
        close();
      }
    }}>
      <label class="field">
        <span>{t(index === 'folder' ? 'naming.newFolder' : 'naming.field')}</span>
        <select ref={chooser} value={variable ?? 'literal'} onChange={(event) => {
          const choice = event.currentTarget.value;
          setToken(choice === 'literal' ? { literal: '' } : usualToken(choice as Variable));
        }}>
          {(Object.keys(VARIABLES) as Variable[]).map((key) => (
            <option key={key} value={key}>{t(`variable.${key}`)}</option>
          ))}
          <option value="literal">{t('naming.literal')}</option>
        </select>
      </label>
      {rule !== 'none' && (
        <label class="field">
          <span>{t(inputLabel)}</span>
          <input type="text" value={format ?? ''} spellcheck={false} aria-invalid={!!error}
            placeholder={rule === 'literal' || format === '' ? '' : t('naming.formatDefault')}
            onInput={(event) => {
              const text = event.currentTarget.value;
              setToken(variable ? { variable, format: text || (rule === 'separator' ? '' : null) } : { literal: text });
            }} />
          {(rule === 'date' || rule === 'digits') && (
            <span class="note">{t(rule === 'date' ? 'naming.dateTip' : 'naming.indexTip')}</span>
          )}
        </label>
      )}
      {error && <p class="warning" role="status">{error}</p>}
      {variable && presets.length > 0 && (
        <div class="buttons name-presets" role="group" aria-label={t('naming.format')}>
          {presets.map((pattern) => (
            <button type="button" key={pattern} title={pattern} aria-pressed={pattern === format}
              onClick={() => setToken({ variable, format: pattern })}>
              {rule === 'date' ? formatDate(new Date(), pattern) : '1'.padStart(pattern.length, '0')}
            </button>
          ))}
        </div>
      )}
      {existing && !changed && (
        <div class="buttons name-reorder">
          {(left || right) && ([left, right] as const).map((next, i) => {
            const label = t(i === 0 ? 'naming.moveLeft' : 'naming.moveRight');
            return <button type="button" key={label} aria-label={label} title={label} disabled={!next || !parseTemplate(next).ok}
              onClick={() => next && close(next)}><Icon name={i === 0 ? 'previous' : 'next'} size={15} /></button>;
          })}
          <button type="button" disabled={!removed.ok}
            title={!removed.ok ? t('naming.validName') : undefined}
            onClick={() => close(removal)}>
            {t(removed.ok && removed.template.parts.length < template.parts.length
              ? 'naming.removeFolder' : 'naming.removeField')}
          </button>
        </div>
      )}
      <div class="buttons">
        <button type="button" onClick={() => close()}>{t('question.cancel')}</button>
        <button type="button" class="primary" disabled={!!error} onClick={() => close(result)}>
          <Icon name="check" size={16} />{t('naming.apply')}
        </button>
      </div>
    </div>
  );
}
