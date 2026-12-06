import { buttonVariants } from '@/components/ui/button.tsx';
import { Kbd } from '@/components/ui/kbd.tsx';
import { cn } from '@/lib/utils.ts';

import { useHasKeyboard } from '../hooks/use-has-keyboard.ts';
import { shortcutLabel } from '../shortcuts.ts';
import { useViewer } from './context.ts';

const STRINGS = { label: 'Shortcuts' };

/** Opens the keyboard shortcut sheet from the top bar, so the "?" key is something people can find, not only know. */
export function ShortcutsButton() {
  const { openShortcuts } = useViewer();
  // why: a touch screen without a keyboard has no keys to press, so the sheet would only list what it cannot do.
  if (!useHasKeyboard()) return null;
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'shortcuts-button bg-transparent text-[var(--text-secondary)]')}
      onClick={openShortcuts}
      aria-keyshortcuts="Shift+?"
      data-testid="shortcuts-button"
    >
      {STRINGS.label}
      <Kbd aria-hidden="true">{shortcutLabel('shortcuts')}</Kbd>
    </button>
  );
}
