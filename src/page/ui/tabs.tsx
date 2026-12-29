import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { tabAfter } from './focus.ts';
import { Icon } from './icon.tsx';

/** The three parts of the panel. */
export const TABS = ['here', 'jobs', 'settings'] as const;
export type Tab = (typeof TABS)[number];

interface TabsProps {
  label: string;
  current: Tab;
  names: Record<Tab, string>;
  jobCount: number;
  onChoose: (tab: Tab) => void;
}

/** One stop for the Tab key; the arrow keys move between the tabs. */
export function Tabs({ label, current, names, jobCount, onChoose }: TabsProps) {
  const row = useRef<HTMLDivElement>(null);
  return (
    <div
      class="tabs"
      role="tablist"
      aria-label={label}
      ref={row}
      onKeyDown={(event) => {
        const next = tabAfter(event.key, TABS.indexOf(current), TABS.length);
        if (next === null) return;
        event.preventDefault();
        onChoose(TABS[next]!);
        (row.current!.childNodes[next] as HTMLElement).focus();
      }}
    >
      {TABS.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          id={`tab-${tab}`}
          aria-controls={`part-${tab}`}
          aria-selected={tab === current}
          tabIndex={tab === current ? 0 : -1}
          onClick={() => onChoose(tab)}
        >
          <Icon name={tab} size={17} />
          {names[tab]}
          {tab === 'jobs' && jobCount > 0 && <span class="job-count">{jobCount}</span>}
        </button>
      ))}
    </div>
  );
}

interface PartProps {
  tab: Tab;
  current: Tab;
  children: ComponentChildren;
}

/** Stays in place while it is hidden, so that nothing typed gets lost. */
export function Part({ tab, current, children }: PartProps) {
  return (
    <div
      class="part"
      role="tabpanel"
      id={`part-${tab}`}
      aria-labelledby={`tab-${tab}`}
      hidden={tab !== current}
    >
      {children}
    </div>
  );
}
