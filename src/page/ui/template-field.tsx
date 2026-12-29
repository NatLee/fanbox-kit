import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { parseTemplate, VARIABLES, type Variable } from '../../core/naming/template.ts';
import type { Translate } from '../../locales/index.ts';
import { Icon } from './icon.tsx';
import { sourceOf, usualToken } from './name-parts.ts';
import { VisualNaming } from './visual-naming.tsx';

interface TemplateFieldProps {
  kind: 'images' | 'others';
  value: string;
  example: string | undefined;
  t: Translate;
  /** Only called with templates that work. */
  onChange: (value: string) => void;
}

export function TemplateField({ kind, value, example, t, onChange }: TemplateFieldProps) {
  const [draft, setDraft] = useState(value);
  const [raw, setRaw] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const problemId = useId();
  const label = t(`naming.${kind}`);
  const parsed = parseTemplate(draft);

  // Keep unfinished text when other settings change.
  useEffect(() => setDraft(value), [value]);

  const edit = (text: string) => {
    const line = text.replace(/[\r\n]+/g, '');
    setDraft(line);
    if (parseTemplate(line).ok) onChange(line);
  };
  const insert = (variable: Variable) => {
    const area = input.current;
    if (!area) return;
    area.setRangeText(sourceOf(usualToken(variable)), area.selectionStart, area.selectionEnd, 'end');
    edit(area.value);
    area.focus();
  };
  const mode = t(raw ? 'naming.visual' : 'naming.raw');

  return (
    <div class="naming-card" role="group" data-kind={kind} aria-label={label}>
      <div class="naming-head">
        <span><Icon name={kind === 'images' ? 'cover' : 'file'} size={19} /></span>
        <h3>{label}</h3>
        <button type="button" class="name-mode" disabled={!parsed.ok}
          aria-label={`${label} · ${mode}`} title={mode} onClick={() => setRaw(!raw)}>
          <Icon name={raw ? 'queue' : 'code'} size={16} />{mode}
        </button>
      </div>
      {raw || !parsed.ok ? (
        <div class="name-source">
          <label class="field">
            <span>{label} · {t('naming.raw')}</span>
            <textarea ref={input} class="template" rows={4} spellcheck={false} autocapitalize="off"
              value={draft} aria-invalid={!parsed.ok} aria-describedby={problemId}
              onInput={(event) => edit(event.currentTarget.value)} />
          </label>
          <select aria-label={`${label} · ${t('naming.insert')}`} value=""
            onChange={(event) => {
              const { value: variable } = event.currentTarget;
              event.currentTarget.value = '';
              if (variable) insert(variable as Variable);
            }}>
            <option value="">{t('naming.insert')}</option>
            {(Object.keys(VARIABLES) as Variable[]).map((variable) => (
              <option key={variable} value={variable}>
                {`${t(`variable.${variable}`)}  <${variable}>`}
              </option>
            ))}
          </select>
          <div id={problemId} role="status">
            {!parsed.ok && (
              <>
                {parsed.problems.map(({ kind, at, excerpt }) => (
                  <p class="warning" key={`${kind}${at}`}>
                    {t(`template.${kind}`, { position: String(at + 1), excerpt })}
                  </p>
                ))}
                <p class="warning">{t('naming.notStored')}</p>
                <button type="button" onClick={() => setDraft(value)}>{t('naming.discard')}</button>
              </>
            )}
          </div>
          <p class="note">{t('naming.help')}</p>
        </div>
      ) : (
        <VisualNaming source={draft} template={parsed.template} t={t} onChange={edit} />
      )}
      <div class="name-sample">
        <span>{t('naming.example')}</span>
        <bdi>{example ?? t('naming.none')}</bdi>
      </div>
    </div>
  );
}
