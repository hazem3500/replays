import type { OverviewResult } from '../../../shared/overview.ts';
import { type Block, leadLabel, parseResult, summaryBlocks } from '../summary-markdown.ts';

export interface SummaryVerdict {
  result: OverviewResult;
  label: string;
  title: string;
  detail?: string;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
/** Markdown marks read as noise in a one-line header. */
const plain = (text: string) =>
  text
    .replaceAll(/[*_`]/g, '')
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim();

/**
 * A verdict header from a markdown review summary's "Result:" line, for runs that carry a summary but no verdict block:
 * the result's own words as the title, what was checked as the detail. Undefined when the summary states no result.
 */
const linesOf = (blocks: readonly Block[]) =>
  blocks.flatMap((block) => {
    if (block.kind === 'p') return [block.text];
    return block.kind === 'list' ? block.items.map((item) => item.text) : [];
  });

export function summaryVerdict(summary: string | undefined): SummaryVerdict | undefined {
  if (!summary) return undefined;
  const lines = linesOf(summaryBlocks(summary));
  const result = lines.map(parseResult).find(Boolean);
  if (!result) return undefined;
  const checked = lines.map(leadLabel).find((lead) => lead?.label === 'Checked')?.rest;
  const rest = plain(result.rest);
  const lead = checked ? plain(checked) : '';
  const title = rest || lead || result.status;
  const detail = rest && lead ? lead : undefined;
  return { result: result.tone, label: result.status, title: clip(title, 100), ...(detail ? { detail: clip(detail, 160) } : {}) };
}
