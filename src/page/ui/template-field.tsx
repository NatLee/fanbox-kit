import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { parseTemplate, VARIABLES, type Variable } from '../../core/naming/template.ts';
import type { Translate } from '../../locales/index.ts';

interface TemplateFieldProps {
  label: string;
  value: string;
  t: Translate;
  /** Only called with templates that work. */
  onChange: (value: string) => void;
}

const USUAL_FORMAT: Partial<Record<Variable, string>> = {
  'post.date': 'YYYY-MM-DD',
  'grab.date': 'YYYY-MM-DD',
  'file.index': '000',
};

export function TemplateField({ label, value, t, onChange }: TemplateFieldProps) {
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLTextAreaElement>(null);
  const problemId = useId();
  const parsed = parseTemplate(draft);

  // Changed elsewhere, for instance reset. An unfinished draft must survive.
  useEffect(() => setDraft(value), [value]);

  const edit = (text: string) => {
    // A path has no lines; pasted text might.
    const line = text.replace(/[\r\n]+/g, '');
    setDraft(line);
    if (parseTemplate(line).ok) onChange(line);
  };

  const insert = (variable: Variable) => {
    const format = USUAL_FORMAT[variable];
    const token = `<${variable}${format ? `:${format}` : ''}>`;
    const from = input.current?.selectionStart ?? draft.length;
    const to = input.current?.selectionEnd ?? from;
    edit(draft.slice(0, from) + token + draft.slice(to));
    input.current?.focus();
  };

  return (
    <div class="field">
      <label class="field">
        <span>{label}</span>
        <textarea
          ref={input}
          class="template"
          rows={3}
          spellcheck={false}
          autocapitalize="off"
          value={draft}
          aria-invalid={!parsed.ok}
          aria-describedby={problemId}
          onInput={(event) => edit(event.currentTarget.value)}
        />
      </label>
      <select
        aria-label={t('naming.insert')}
        value=""
        onChange={(event) => {
          const { value: variable } = event.currentTarget;
          event.currentTarget.value = '';
          if (variable) insert(variable as Variable);
        }}
      >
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
          </>
        )}
      </div>
    </div>
  );
}
