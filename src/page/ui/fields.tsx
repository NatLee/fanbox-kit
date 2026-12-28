import type { ComponentChildren } from 'preact';
import { useEffect, useId, useState } from 'preact/hooks';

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

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'date';
  digitsOnly?: boolean;
}

export function TextField({ label, value, onChange, type, digitsOnly }: TextFieldProps) {
  const onInput = (event: { currentTarget: HTMLInputElement }) => {
    const input = event.currentTarget;
    if (digitsOnly) input.value = input.value.replace(/\D/g, '');
    onChange(input.value);
  };
  return (
    <label class="field">
      <span>{label}</span>
      {type === 'date' ? (
        <input type="date" value={value} onInput={onInput} />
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
