/**
 * Whether the Overview tab shows. invariant: always, because with no spec or summary the editable blocks fall back to a
 * default built from the session's facts. The arguments stay so callers keep one call site.
 */
export function hasOverviewContent(_parts: readonly unknown[], _columns: readonly unknown[] | undefined): boolean {
  return true;
}
