import type { ComponentChildren } from 'preact';
import { useEffect, useId, useState } from 'preact/hooks';
import { validPublishedRange, type Filter } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import { useBorrowedFocus } from './focus.ts';

interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Toggle({ label, checked, onChange }: ToggleProps) {
  return (
    <label class="toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

/** A condition with a switch, whose details only show while it is on. */
export function Condition({ children, ...toggle }: ToggleProps & { children: ComponentChildren }) {
  return (
    <div class="condition" role="group" aria-label={toggle.label}>
      <Toggle {...toggle} />
      {toggle.checked && <div class="details">{children}</div>}
    </div>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  /** Values with their names, in the order in which they are offered. */
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}

export function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <label class="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value as T)}>
        {options.map(([option, name]) => (
          <option key={option} value={option} selected={option === value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'date';
  digitsOnly?: boolean;
  problemId?: string | undefined;
}

export function TextField({ label, value, onChange, type, digitsOnly, problemId }: TextFieldProps) {
  const onInput = (event: { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    // Browsers also report an empty value while a date is only partly entered.
    if (type === 'date' && input.validity?.badInput) return;
    if (digitsOnly) input.value = input.value.replace(/\D/g, '');
    onChange(input.value);
  };
  return (
    <label class="field">
      <span>{label}</span>
      {type === 'date' ? (
        <input
          type="date"
          value={value}
          onInput={onInput}
          aria-invalid={problemId ? true : undefined}
          aria-describedby={problemId}
        />
      ) : (
        <input
          type="text"
          inputMode={digitsOnly ? 'numeric' : 'text'}
          value={value}
          onInput={onInput}
        />
      )}
    </label>
  );
}

/** Inclusive local dates. A blank end means there is no bound on that side. */
export function PublicationDates(props: {
  value: Filter['published'];
  t: Translate;
  onChange: (value: Filter['published']) => void;
}) {
  const { value, t, onChange } = props;
  const id = useId();
  const problemId = validPublishedRange(value) ? undefined : id;
  return (
    <>
      <div class="pair">
        <TextField
          label={t('range.from')}
          type="date"
          problemId={problemId}
          value={value.from}
          onChange={(from) => onChange({ ...value, from })}
        />
        <TextField
          label={t('range.until')}
          type="date"
          problemId={problemId}
          value={value.until}
          onChange={(until) => onChange({ ...value, until })}
        />
      </div>
      {problemId && (
        <p class="warning" id={problemId} role="alert">
          {t('range.invalid')}
        </p>
      )}
    </>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  least: number;
  most: number;
  t: Translate;
  onChange: (value: number) => void;
}

/** Stores nothing while the number is outside the allowed range. */
export function NumberField({ label, value, least, most, t, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const problemId = useId();
  const fits = (text: string) =>
    text.trim() !== '' && Number(text) >= least && Number(text) <= most;
  useEffect(() => {
    if (Number(draft) !== value) setDraft(String(value));
  }, [value]);
  return (
    <div class="field">
      <label class="field">
        <span>{label}</span>
        <input
          type="number"
          inputMode="decimal"
          min={least}
          max={most}
          step="any"
          value={draft}
          aria-invalid={!fits(draft)}
          aria-describedby={problemId}
          onInput={(event) => {
            const text = event.currentTarget.value;
            setDraft(text);
            if (fits(text)) onChange(Number(text));
          }}
          onBlur={() => setDraft(String(value))}
        />
      </label>
      <p class="warning" id={problemId} role="status">
        {!fits(draft) && t('number.range', { least: String(least), most: String(most) })}
      </p>
    </div>
  );
}

interface LinesFieldProps {
  label: string;
  hint: string;
  values: string[];
  onChange: (values: string[]) => void;
}

/** One text per line. Unfinished lines stay in the field but are not stored. */
export function LinesField({ label, hint, values, onChange }: LinesFieldProps) {
  const [draft, setDraft] = useState(values.join('\n'));
  const stored = values.join('\n');
  const hintId = useId();
  useEffect(() => {
    if (toLines(draft).join('\n') !== stored) setDraft(stored);
  }, [stored]);
  return (
    <label class="field">
      <span>{label}</span>
      <textarea
        rows={2}
        value={draft}
        aria-describedby={hintId}
        onInput={(event) => {
          setDraft(event.currentTarget.value);
          onChange(toLines(event.currentTarget.value));
        }}
      />
      <span class="note" id={hintId}>
        {hint}
      </span>
    </label>
  );
}

export function toLines(text: string): string[] {
  return text.split('\n').filter((line) => line.trim() !== '');
}

export function JsonFileField(props: { label: string; onChoose: (file: File) => void }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      <input
        type="file"
        accept=".json,application/json"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // Choosing the same file again should work, too.
          event.currentTarget.value = '';
          if (file) props.onChoose(file);
        }}
      />
    </label>
  );
}

interface ConfirmedButtonProps {
  label: string;
  question: string;
  disabled?: boolean;
  t: Translate;
  onConfirm: () => void;
}

/** A button for what cannot be undone. It asks first, right where it is. */
export function ConfirmedButton(props: ConfirmedButtonProps) {
  const { label, question, disabled = false, t, onConfirm } = props;
  const [asking, setAsking] = useState(false);
  return (
    <>
      <div class="buttons">
        <button type="button" disabled={disabled} onClick={() => setAsking(true)}>
          {label}
        </button>
      </div>
      {asking && (
        <Question text={question} onCancel={() => setAsking(false)}>
          <button
            type="button"
            onClick={() => {
              setAsking(false);
              onConfirm();
            }}
          >
            {label}
          </button>
          <button type="button" onClick={() => setAsking(false)}>
            {t('question.cancel')}
          </button>
        </Question>
      )}
    </>
  );
}

interface QuestionProps {
  text: string;
  /** The Escape key, which then does not close the whole panel. */
  onCancel: () => void;
  /** The buttons with the answers. */
  children: ComponentChildren;
}

/** Takes the focus while it is shown, so that it cannot be missed. */
export function Question({ text, onCancel, children }: QuestionProps) {
  const box = useBorrowedFocus<HTMLDivElement>();
  return (
    <div
      class="question"
      role="alertdialog"
      aria-label={text}
      tabIndex={-1}
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.isComposing) return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <p>{text}</p>
      <div class="buttons">{children}</div>
    </div>
  );
}
