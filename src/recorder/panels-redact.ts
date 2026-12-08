import type { PanelScalar, ReplayPanels } from '../shared/panels.ts';
import { redactText } from './redact.ts';

// why: mirrors SECRET_KEY in src/shared/panels.ts (the recorder bundle may not import shared source; a test keeps them equal).
export const SECRET_KEY =
  /^(auth|authorization|cookie|jwt|password|passwd|secret|session|signature|token)$|(token|secret|password|passwd|signature|api[-_.]?key|credential|cookie|jwt|session[-_.]?id|authorization)/i;

// why: mirrors stripUrlQuery and isEmailValue in src/shared/panels.ts; a test keeps both copies equal.
const WHOLE_EMAIL = /^\s*[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+\s*$/;
const ABSOLUTE_URL = /\b((?:https?|wss?):\/\/[^\s"'`()<>\\?#]*)[?#][^\s"'`()<>\\]*/gi;
const RELATIVE_URL = /(^|\s)(\/[^\s"'`()<>\\?#]*)[?#][^\s"'`()<>\\]*/g;
export const stripUrlQuery = (value: string) => value.replace(ABSOLUTE_URL, '$1').replace(RELATIVE_URL, '$1$2');
export const isEmailValue = (value: unknown) => typeof value === 'string' && WHOLE_EMAIL.test(value);

const clean = (value: string, max: number) => redactText(stripUrlQuery(value), max).replace(/…$/, '');
function scalar(value: PanelScalar): PanelScalar {
  if (typeof value !== 'string') return value;
  return isEmailValue(value) ? null : clean(value, 200);
}

/** Masks credentials, e-mail addresses and URL secrets in every string, and drops secret-like event data keys. */
export function redactPanels(panels: ReplayPanels): ReplayPanels {
  return {
    version: 1,
    items: panels.items.map((panel) => ({
      ...panel,
      title: clean(panel.title, 60),
      ...(panel.summary
        ? {
            summary: {
              ...panel.summary,
              columns: panel.summary.columns.map((column) => clean(column, 200)),
              rows: panel.summary.rows.map((row) => row.map(scalar)),
            },
          }
        : {}),
      ...(panel.chips ? { chips: panel.chips.map((chip) => ({ ...chip, label: clean(chip.label, 160) })) } : {}),
      ...(panel.events
        ? {
            events: panel.events.map((event) => ({
              ...event,
              label: clean(event.label, 160),
              ...(event.kind ? { kind: clean(event.kind, 40) } : {}),
              ...(event.data
                ? {
                    data: Object.fromEntries(
                      Object.entries(event.data)
                        .filter(([key, item]) => !SECRET_KEY.test(key) && !isEmailValue(item))
                        .map(([key, item]) => [key, scalar(item)]),
                    ),
                  }
                : {}),
            })),
          }
        : {}),
    })),
  };
}
