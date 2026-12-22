import type { RecorderChoices, RecordingChoice } from './types.ts';

type Loose = Partial<Record<keyof RecordingChoice, unknown>>;

const STORAGE_PREFIX = 'replays-recorder-choice:';
const COOKIE = 'replays-recorder-choice';
const COOKIE_MAX_AGE = 15_552_000;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const NUMERIC_HOST = /^[0-9.]+$/;
const SHARED = ['privacy', 'profile', 'networkBodies'] as const;
const OWN = ['performance', 'debugging', 'fromLoad'] as const;

/** What the options step remembers between recordings. Everything it reads is page-writable, so the caller settles it. */
export type ChoiceMemory = {
  read(): Loose;
  /** The whole choice: this origin's storage, and the shared fields in the cookie when one is used. */
  save(choice: RecordingChoice): void;
  /** Only the shared fields (`privacy`, `profile`, `networkBodies`); the stored diagnostics stay as they were. */
  saveShared(choice: RecordingChoice): void;
};

/**
 * The cookie domain `option` names, or undefined when it is unusable here. invariant: only a parent domain of this
 * page's own host, written with letters, digits, `-` and at least one dot and never an IP address, is accepted, so a
 * host cannot share a choice with unrelated sites by mistake.
 */
export function usableCookieDomain(option: unknown, hostname: string): string | undefined {
  if (typeof option !== 'string') return;
  const domain = option.trim().toLowerCase().replace(/^\./, '');
  if (!DOMAIN.test(domain) || NUMERIC_HOST.test(domain)) return;
  return hostname === domain || hostname.endsWith(`.${domain}`) ? domain : undefined;
}

function parseObject(text: string | null | undefined): Loose {
  if (!text) return {};
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries([...SHARED, ...OWN].map((key) => [key, Reflect.get(value, key)]));
}

const sharedOnly = (choice: Loose): Loose =>
  Object.fromEntries(SHARED.filter((key) => choice[key] !== undefined).map((key) => [key, choice[key]]));

function readCookie(): Loose {
  const entry = document.cookie.split('; ').find((part) => part.startsWith(`${COOKIE}=`));
  return entry ? sharedOnly(parseObject(decodeURIComponent(entry.slice(COOKIE.length + 1)))) : {};
}

function writeCookie(domain: string, choice: Loose): void {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  const value = encodeURIComponent(JSON.stringify(sharedOnly(choice)));
  document.cookie = `${COOKIE}=${value}; Path=/; Domain=${domain}; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

/** why: storage and cookies can be blocked or full; a missing memory only means the defaults are shown. */
function attempt(action: () => Loose): Loose {
  try {
    return action();
  } catch {
    return {};
  }
}

function quietly(action: () => void): void {
  try {
    action();
  } catch {
    // why: a blocked store keeps the choice for this recording only.
  }
}

/**
 * Where the options step keeps a staff choice. `remember: false` keeps nothing; `true` keeps it in this origin's
 * `localStorage`; `{ cookieDomain }` also keeps `privacy`, `profile` and `networkBodies` in a cookie for that parent
 * domain when this page is under it, and is plain `true` otherwise. invariant: the cookie is never older than storage,
 * because every write goes to both, so it wins for the fields it holds.
 */
export function choiceMemory(remember: RecorderChoices['remember']): ChoiceMemory | undefined {
  if (remember === false) return;
  const key = STORAGE_PREFIX + location.origin;
  const domain = typeof remember === 'object' ? usableCookieDomain(remember.cookieDomain, location.hostname) : undefined;
  const stored = () => parseObject(localStorage.getItem(key));
  const share = (choice: Loose) => {
    if (domain) quietly(() => writeCookie(domain, choice));
  };
  return {
    read: () => ({ ...attempt(stored), ...(domain ? attempt(readCookie) : {}) }),
    save(choice) {
      quietly(() => localStorage.setItem(key, JSON.stringify(choice)));
      share(choice);
    },
    saveShared(choice) {
      const shared = sharedOnly(choice);
      quietly(() => {
        const kept = attempt(stored);
        const rest = Object.fromEntries(OWN.map((own): [string, unknown] => [own, kept[own]]).filter(([, value]) => value !== undefined));
        localStorage.setItem(key, JSON.stringify({ ...rest, ...shared }));
      });
      share(shared);
    },
  };
}
