import { createContext, type ReactNode, use, useRef } from 'react';

import { AnimatedIcon } from '@/components/animated-icon.tsx';
import { useWindowKeydown } from '../hooks/use-window-keydown.ts';

export const ComparisonColumn = createContext(false);

export function ResultCount({ shown, total, unit }: { shown: number; total: number; unit: string }) {
  if (!use(ComparisonColumn)) return null;
  return (
    <p className="compare-result-count" aria-live="polite">
      {shown} of {total} {unit}
    </p>
  );
}

export function InspectorSearch({
  text,
  onText,
  label,
  placeholder,
}: {
  text: string;
  onText: (text: string) => void;
  label: string;
  placeholder: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  useWindowKeydown((event) => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'f' || event.altKey) return;
    if (!input.current?.getClientRects().length || document.querySelector('[role="dialog"]')) return;
    event.preventDefault();
    input.current.focus();
    input.current.select();
  });
  return (
    <label className="np-search compare-search">
      <AnimatedIcon name="search" />
      <span className="visually-hidden">{label}</span>
      <input
        ref={input}
        type="search"
        aria-label={label}
        autoCapitalize="none"
        autoCorrect="off"
        placeholder={placeholder}
        value={text}
        aria-keyshortcuts="Control+f Meta+f"
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') onText('');
        }}
      />
      {text ? (
        <button
          type="button"
          className="np-icon"
          aria-label="Clear search"
          onClick={() => {
            onText('');
            input.current?.focus();
          }}
        >
          <AnimatedIcon name="x" />
        </button>
      ) : null}
    </label>
  );
}

export function ComparisonControls({ children }: { children: ReactNode }) {
  return <div className="comparison-controls">{children}</div>;
}
