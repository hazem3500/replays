import { useState } from 'react';

import { AnimatedIcon } from '../../../components/animated-icon.tsx';
import { type SlotName } from './defaults.ts';
import { useLayout } from './when.ts';

const STRINGS = {
  author: 'Written by an agent',
  default: 'Default from session facts',
  edited: 'Edited by a person',
  edit: (what: string) => `Edit ${what}`,
  save: 'Save',
  cancel: 'Cancel',
  saving: 'Saving',
};

export interface EditField {
  name: string;
  label: string;
  value: string;
  long?: boolean;
}

const text = (kind: 'author' | 'default' | 'edited') =>
  kind === 'edited' ? STRINGS.edited : kind === 'author' ? STRINGS.author : STRINGS.default;

/** Who wrote the page, said once at the top: the verdict's source stands for every slot that shares it. */
export function PageSource() {
  const { sources } = useLayout();
  return (
    <span className="lo-source" data-kind={sources.verdict}>
      {text(sources.verdict)}
    </span>
  );
}

/**
 * Who wrote this slot, in a word, only where it differs from the page: a default among authored slots, or a person's
 * edit. The reader still knows where every sentence came from without the same label on every block.
 */
export function SourceLabel({ slot, id }: { slot: SlotName; id?: string }) {
  const { sources, pinned } = useLayout();
  const kind = id && pinned.has(id) ? 'edited' : sources[slot];
  if (kind === sources.verdict) return null;
  return (
    <span className="lo-source" data-kind={kind}>
      {text(kind)}
    </span>
  );
}

/**
 * The one way a person changes a slot: its own text fields, saved as a patch to that block, which pins it so an agent's
 * next write keeps it. No layout, no styling, no new blocks; that rigidity is the point.
 */
export function SlotEdit({
  block,
  what,
  fields,
  base,
}: {
  block: string;
  what: string;
  fields: EditField[];
  base: Record<string, unknown>;
}) {
  const { editable, edit } = useLayout();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  if (!editable) return null;
  if (!open)
    return (
      <button type="button" className="lo-edit" aria-label={STRINGS.edit(what)} onClick={() => setOpen(true)}>
        <AnimatedIcon name="pencil" size={14} />
      </button>
    );
  const submit = async (form: HTMLFormElement) => {
    const values = Object.fromEntries(fields.map((field) => [field.name, String(new FormData(form).get(field.name) ?? '').trim()]));
    const set = Object.fromEntries(Object.entries({ ...base, ...values }).filter(([, value]) => value !== ''));
    setSaving(true);
    const problem = await edit(block, set);
    setSaving(false);
    setError(problem);
    if (!problem) setOpen(false);
  };
  return (
    <form
      className="lo-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      {fields.map((field, index) => (
        <label key={field.name}>
          <span>{field.label}</span>
          {field.long ? (
            <textarea name={field.name} defaultValue={field.value} rows={2} maxLength={240} autoFocus={index === 0} />
          ) : (
            <input name={field.name} defaultValue={field.value} maxLength={80} autoFocus={index === 0} />
          )}
        </label>
      ))}
      {error ? (
        <p className="lo-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="lo-form-actions">
        <button type="button" className="lo-button" onClick={() => setOpen(false)}>
          {STRINGS.cancel}
        </button>
        <button type="submit" className="lo-button" data-primary disabled={saving}>
          {saving ? STRINGS.saving : STRINGS.save}
        </button>
      </div>
    </form>
  );
}
