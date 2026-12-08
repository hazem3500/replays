type Column = { overview?: unknown; summary?: unknown };

const present = (value: unknown) => value !== undefined && value !== null;

/** Whether the run, the suite or any compared column carries an overview or a summary to show. */
export function hasOverviewContent(parts: readonly unknown[], columns: readonly Column[] | undefined): boolean {
  return parts.some(present) || (columns ?? []).some((column) => present(column.overview) || present(column.summary));
}
