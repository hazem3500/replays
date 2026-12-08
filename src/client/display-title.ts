import type { ReplaySourceLink } from '../shared/replay.ts';

const KINDS = ['Design review', 'Walkthrough', 'Triage', 'Review', 'Bug report', 'Demo'];
const REF = /^([^\s/#]+)\/([^\s/#]+)#(\d+)$/;
const COMMIT_PREFIX = /^[a-z]+(\([^)]*\))?!?:\s+/i;

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "acme/acme_web_app#123" -> "web_app#123" (the owner's name as a repo prefix is dropped); undefined unless the source is a GitHub PR or issue. */
export function sourceShortLabel(link: Pick<ReplaySourceLink, 'provider' | 'label'>) {
  const match = link.provider === 'github' ? REF.exec(link.label) : null;
  if (!match) return undefined;
  const [, owner = '', repo = '', number] = match;
  return `${repo.startsWith(`${owner}_`) ? repo.slice(owner.length + 1) : repo}#${number}`;
}

/** The title's text after its kind and matching source reference, when it has both. */
function afterKindAndRef(title: string, labels: Set<string>) {
  const [kind = '', ref = '', ...rest] = title.split(' · ');
  return KINDS.includes(kind) && labels.has(ref) ? rest.join(' · ') : '';
}

/** A row's title without the kind and `owner/repo#N` its chips and source link already say, and without a commit prefix. */
export function displayTitle(meta: { title: string; sources?: Pick<ReplaySourceLink, 'label'>[] | undefined }) {
  const text = afterKindAndRef(meta.title, new Set(meta.sources?.map((source) => source.label))).replace(COMMIT_PREFIX, '');
  return text ? capitalize(text) : meta.title;
}
