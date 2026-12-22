// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultUi } from './default-ui.ts';
import { recorderChoices as choicesWith } from './recorder-choices.ts';
import { settingsBuilder } from './recorder-settings.ts';
import { createRecorder } from './recorder.ts';
import { must } from './testing.ts';
import { createFakeRrweb, createFakeTransport } from './testing/fakes.ts';
import type { PrivacyFacts, RecorderChoices, RecorderOptions, RecorderUi, RecordingChoice } from './types.ts';

type Host = Pick<RecorderOptions, 'choices' | 'privacy' | 'capture'>;
const CHOICES: RecorderChoices = {
  privacy: ['visible', 'inputs-masked', 'masked'],
  profiles: ['triage', 'design-review'],
  networkBodies: true,
  diagnostics: true,
};
const hostWith = (remember?: RecorderChoices['remember'], by?: 'customer'): Host => ({
  privacy: { sanitize: false, blockMedia: false },
  capture: { network: 'bodies', performance: true, debugging: true },
  choices: { ...CHOICES, ...(remember === undefined ? {} : { remember }), ...(by ? { by } : {}) },
});
const recorderChoices = (host: Host) => choicesWith(host, settingsBuilder(host));
const offerOf = (host: Host) => must(recorderChoices(host).offer((privacy) => privacy.facts(1, true)));
const initialOf = (host: Host) => offerOf(host).initial;
/** why: happy-dom gives a test page its own URL through a window API that its `Window` type does not declare. */
const setUrl = (url: string) => {
  const api: unknown = Reflect.get(window, 'happyDOM');
  const set: unknown = typeof api === 'object' && api !== null ? Reflect.get(api, 'setURL') : undefined;
  if (typeof set === 'function') Reflect.apply(set, api, [url]);
};
const COOKIE_NAME = 'replays-recorder-choice';
const cookie = () => document.cookie.split('; ').find((part) => part.startsWith(`${COOKIE_NAME}=`));
const cookieValue = () => JSON.parse(decodeURIComponent(must(cookie()).slice(COOKIE_NAME.length + 1))) as unknown;
const visit = (url: string) => {
  setUrl(url);
  localStorage.clear();
};
const wipeCookies = () => {
  setUrl('https://a.preview.example.com/');
  for (const part of document.cookie.split('; ')) {
    const name = part.split('=')[0] ?? '';
    for (const secure of ['', '; Secure'])
      document.cookie = `${name}=; Path=/; Domain=preview.example.com; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`;
  }
};
/** Counts reads and writes of `document.cookie` while the real jar keeps working. */
const watchCookies = () => ({
  reads: vi.spyOn(document, 'cookie', 'get'),
  writes: vi.spyOn(document, 'cookie', 'set'),
});
const SHARED = { cookieDomain: 'preview.example.com' };

const resetPage = () =>
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    wipeCookies();
    localStorage.clear();
    setUrl('https://app.example.com/');
  });

const stepOn = (host: Host) => {
  const choices = recorderChoices(host);
  const abort = new AbortController();
  const result = createDefaultUi().chooseOptions({
    trigger: { source: 'user' },
    offer: must(choices.offer((privacy: { facts: (ms: number, review: boolean) => PrivacyFacts }) => privacy.facts(1, true))),
    signal: abort.signal,
    ...(choices.onChange ? { onChange: choices.onChange } : {}),
  });
  return { result, abort };
};
const shadow = () => must(document.querySelector('[data-recorder-ui]')?.shadowRoot);
const node = (selector: string) => must(shadow().querySelector<HTMLElement>(selector), selector);
const pick = (group: string, value: string) => {
  node('[data-recorder-action=options]').click();
  node(`[data-group=${group}][data-value=${value}]`).click();
};
const openStep = async (host: Host) => {
  const step = stepOn(host);
  await vi.waitFor(() => node('[data-recorder-action=record]'));
  return step;
};

describe('remembering the options step', () => {
  resetPage();
  it('keeps a privacy pick when the step is closed without recording', async () => {
    const host = hostWith();
    const { result } = await openStep(host);
    pick('privacy', 'visible');
    node('[data-recorder-action=options-cancel]').click();
    expect(await result).toBeUndefined();
    expect(initialOf(host)).toMatchObject({ privacy: 'visible' });
  });

  it('keeps profile and network content picks when the step is closed with Escape', async () => {
    const host = hostWith();
    const { result } = await openStep(host);
    pick('profile', 'design-review');
    pick('network', 'bodies');
    node('.pill').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await result).toBeUndefined();
    expect(initialOf(host)).toMatchObject({ profile: 'design-review', networkBodies: true });
  });

  it('keeps the pick for a recorder created after a reload', () => {
    recorderChoices(hostWith()).onChange?.({ privacy: 'inputs-masked' });
    expect(initialOf(hostWith())).toMatchObject({ privacy: 'inputs-masked' });
  });

  it('does not remember Performance, Debugging or a fresh page load until Record is pressed', async () => {
    const host = hostWith();
    const { result } = await openStep(host);
    pick('diagnostics', 'performance');
    pick('diagnostics', 'debugging');
    pick('privacy', 'visible');
    node('[data-recorder-action=options-cancel]').click();
    await result;
    expect(initialOf(host)).toMatchObject({ privacy: 'visible', performance: false, debugging: false });
  });

  it('remembers diagnostics once Record is pressed', async () => {
    const host = hostWith();
    const { result } = await openStep(host);
    pick('diagnostics', 'performance');
    pick('diagnostics', 'debugging');
    node('[data-recorder-action=record]').click();
    const chosen = must(await result);
    recorderChoices(host).accept(chosen);
    expect(initialOf(host)).toMatchObject({ performance: true, debugging: true });
  });

  it('leaves the stored diagnostics alone when a later change saves only the shared fields', () => {
    const host = hostWith();
    recorderChoices(host).accept({ privacy: 'visible', performance: true, debugging: true });
    recorderChoices(host).onChange?.({ privacy: 'masked', performance: false, debugging: false });
    expect(initialOf(host)).toMatchObject({ privacy: 'masked', performance: true, debugging: true });
  });

  it('prefers a remembered choice to the host defaults', () => {
    const host = hostWith();
    const withDefaults: Host = { ...host, choices: { ...CHOICES, defaults: { privacy: 'inputs-masked', profile: 'design-review' } } };
    recorderChoices(withDefaults).onChange?.({ privacy: 'visible' });
    expect(initialOf(withDefaults)).toMatchObject({ privacy: 'visible', profile: 'design-review' });
  });

  it('reduces a remembered mode the host no longer offers to the default', () => {
    localStorage.setItem(`replays-recorder-choice:${location.origin}`, JSON.stringify({ privacy: 'text-masked', profile: 'gone' }));
    expect(initialOf(hostWith())).toMatchObject({ privacy: 'masked', profile: 'triage' });
  });
});

describe('when nothing can be remembered', () => {
  resetPage();
  it('writes nothing anywhere with remember: false', () => {
    const host = hostWith(false);
    const choices = recorderChoices(host);
    choices.accept({ privacy: 'visible' });
    expect(choices.onChange).toBeUndefined();
    expect(localStorage.length).toBe(0);
    expect(document.cookie).toBe('');
  });

  it('survives blocked storage and cookies', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
      setItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    const choices = recorderChoices(hostWith(SHARED));
    expect(() => choices.onChange?.({ privacy: 'visible' })).not.toThrow();
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'masked' });
  });
});

describe('sharing the choice under a parent domain', () => {
  resetPage();
  beforeEach(() => visit('https://a.preview.example.com/'));

  it('gives a sibling origin the choice made on another', () => {
    recorderChoices(hostWith(SHARED)).onChange?.({ privacy: 'visible', profile: 'design-review', networkBodies: true });
    visit('https://b.preview.example.com/');
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'visible', profile: 'design-review', networkBodies: true });
  });

  it('puts only privacy, profile and network content in the cookie', () => {
    recorderChoices(hostWith(SHARED)).accept({
      privacy: 'visible',
      profile: 'design-review',
      networkBodies: true,
      performance: true,
      debugging: true,
    });
    expect(cookieValue()).toEqual({ privacy: 'visible', profile: 'design-review', networkBodies: true });
  });

  it('lets the cookie win over this origin stored fields but keeps its own diagnostics', () => {
    recorderChoices(hostWith(SHARED)).accept({ privacy: 'visible', performance: true });
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent('{"privacy":"inputs-masked"}')}; Path=/; Domain=preview.example.com; Secure`;
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'inputs-masked', performance: true });
  });

  it('accepts a leading dot and capitals in the domain', () => {
    recorderChoices(hostWith({ cookieDomain: '.Preview.Example.com' })).onChange?.({ privacy: 'visible' });
    expect(cookieValue()).toMatchObject({ privacy: 'visible' });
  });

  it('reduces a shared mode the host does not offer to the default', () => {
    document.cookie = `${COOKIE_NAME}=${encodeURIComponent('{"privacy":"text-masked","profile":"nope"}')}; Path=/; Domain=preview.example.com; Secure`;
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'masked', profile: 'triage' });
  });

  it('falls back silently when the cookie is malformed', () => {
    document.cookie = `${COOKIE_NAME}=%7Bnot-json; Path=/; Domain=preview.example.com; Secure`;
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'masked' });
  });

  it('neither reads nor writes the cookie outside the domain', () => {
    visit('https://other.example.net/');
    const { reads, writes } = watchCookies();
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'masked' });
    recorderChoices(hostWith(SHARED)).onChange?.({ privacy: 'inputs-masked' });
    expect([reads, writes].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
    expect(initialOf(hostWith(SHARED))).toMatchObject({ privacy: 'inputs-masked' });
  });

  it('treats a host that merely ends with the domain text as outside it', () => {
    visit('https://notpreview.example.com/');
    const { writes } = watchCookies();
    recorderChoices(hostWith(SHARED)).onChange?.({ privacy: 'visible' });
    expect(writes).not.toHaveBeenCalled();
  });

  it.each([
    'example',
    'preview.example.com:8080',
    'a.preview.example.com/x',
    '127.0.0.1',
    'préview.example.com',
    '',
    'preview..example.com',
  ])('ignores the invalid domain "%s" and keeps only this origin', (cookieDomain) => {
    const { reads, writes } = watchCookies();
    recorderChoices(hostWith({ cookieDomain })).onChange?.({ privacy: 'visible' });
    expect(initialOf(hostWith({ cookieDomain }))).toMatchObject({ privacy: 'visible' });
    expect([reads, writes].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });

  it('ignores an IP address even when the page is served from it', () => {
    visit('http://127.0.0.1:3000/');
    const { writes } = watchCookies();
    recorderChoices(hostWith({ cookieDomain: '127.0.0.1' })).onChange?.({ privacy: 'visible' });
    expect(writes).not.toHaveBeenCalled();
  });
});

describe('customers', () => {
  resetPage();
  it.each([true, SHARED])('read and write nothing with remember %j', (remember) => {
    visit('https://a.preview.example.com/');
    const { reads, writes } = watchCookies();
    const host = hostWith(remember, 'customer');
    const choices = recorderChoices(host);
    choices.accept({ privacy: 'visible', networkBodies: true });
    expect(choices.onChange).toBeUndefined();
    expect(initialOf(host)).toMatchObject({ privacy: 'interface-visible' });
    expect(localStorage.length).toBe(0);
    expect([reads, writes].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });
});

const recordWith = async (host: Host) => {
  // oxlint-disable-next-line unicorn/no-useless-undefined -- why: a closed step resolves undefined, and a bare resolve() types as void.
  const chooseOptions = vi.fn<NonNullable<RecorderUi['chooseOptions']>>(() => Promise.resolve(undefined));
  const ui: RecorderUi = { ...createDefaultUi(), chooseOptions };
  const recorder = createRecorder({
    upload: createFakeTransport().upload,
    loadRrweb: createFakeRrweb().load,
    activation: () => true,
    ui,
    ...host,
  });
  await recorder.request();
  return must(chooseOptions.mock.calls[0])[0];
};

describe('the recorder', () => {
  resetPage();
  it('passes onChange to the options step for staff', async () => {
    expect(typeof (await recordWith(hostWith())).onChange).toBe('function');
  });

  it('passes no onChange for staff who remember nothing', async () => {
    expect(await recordWith(hostWith(false))).not.toHaveProperty('onChange');
  });

  it('passes no onChange for customers', async () => {
    expect(await recordWith(hostWith(SHARED, 'customer'))).not.toHaveProperty('onChange');
  });

  it('keeps a choice made through the passed onChange', async () => {
    const host = hostWith();
    const context = await recordWith(host);
    context.onChange?.({ privacy: 'visible' } satisfies RecordingChoice);
    expect(initialOf(host)).toMatchObject({ privacy: 'visible' });
  });
});
