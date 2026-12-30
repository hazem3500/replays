import { describe, expect, it } from 'vitest';

import { browserEndpoint, pickExecutable } from '../src/capture/drivers/playwright.ts';
import {
  findFfmpeg,
  findHeadlessShell,
  findSystemBrowser,
  hasPlaywrightBrowser,
  type ToolHost,
} from '../src/capture/drivers/system-tools.ts';
import { commandHelp } from '../src/command-help.ts';

const host = (platform: NodeJS.Platform, files: string[] = [], dirs: Record<string, string[]> = {}): ToolHost => ({
  platform,
  home: '/home/u',
  executable: (file) => files.includes(file),
  list: (directory) => dirs[directory] ?? [],
});

describe('system browser and ffmpeg detection', () => {
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

  it('finds Chrome on macOS, Linux PATH and Windows', () => {
    expect(findSystemBrowser({}, host('darwin', [mac]))).toBe(mac);
    expect(findSystemBrowser({ PATH: '/a:/usr/bin' }, host('linux', ['/usr/bin/chromium']))).toBe('/usr/bin/chromium');
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    expect(findSystemBrowser({ 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' }, host('win32', [edge]))).toBe(edge);
    expect(findSystemBrowser({ PATH: '/a' }, host('linux'))).toBeUndefined();
  });

  it('finds ffmpeg on PATH, then in Homebrew folders', () => {
    expect(findFfmpeg({ PATH: '/x' }, host('linux', ['/x/ffmpeg']))).toBe('/x/ffmpeg');
    expect(findFfmpeg({ PATH: '/x' }, host('darwin', ['/opt/homebrew/bin/ffmpeg']))).toBe('/opt/homebrew/bin/ffmpeg');
    expect(findFfmpeg({ PATH: '/x' }, host('linux'))).toBeUndefined();
  });

  it("knows whether Playwright's Chromium is downloaded", () => {
    const cache = '/home/u/.cache/ms-playwright';
    expect(hasPlaywrightBrowser({}, host('linux', [], { [cache]: ['chromium-1200'] }))).toBe(true);
    expect(hasPlaywrightBrowser({}, host('linux'))).toBe(false);
  });
});

describe('which browser a capture uses', () => {
  const cache = '/home/u/.cache/ms-playwright';
  const shell = (rev: number) => `${cache}/chromium_headless_shell-${rev}/chrome-headless-shell-linux64/chrome-headless-shell`;

  it('finds the newest installed headless shell', () => {
    const dirs = { [cache]: ['chromium-1200', 'chromium_headless_shell-1187', 'chromium_headless_shell-1259', 'ffmpeg-1011'] };
    expect(findHeadlessShell({}, host('linux', [shell(1187), shell(1259)], dirs))).toBe(shell(1259));
    expect(findHeadlessShell({}, host('linux', [shell(1187)], dirs))).toBe(shell(1187));
    expect(findHeadlessShell({}, host('linux'))).toBeUndefined();
  });

  it('prefers a configured binary, then the headless shell when headless, then system Chrome', () => {
    const find = { headlessShell: () => '/shell', system: () => '/chrome' };
    expect(pickExecutable({}, { CHROME_PATH: '/mine' }, find)).toBe('/mine');
    expect(pickExecutable({}, {}, find)).toBe('/shell');
    expect(pickExecutable({ headless: false }, {}, find)).toBe('/chrome');
    expect(pickExecutable({}, { REPLAYS_FULL_CHROME: '1' }, find)).toBe('/chrome');
    expect(pickExecutable({}, {}, { headlessShell: () => undefined, system: () => '/chrome' })).toBe('/chrome');
  });

  it('records in a warm browser only when asked and the capture needs no browser of its own', () => {
    const env = { REPLAYS_BROWSER_ENDPOINT: 'ws://127.0.0.1:9333/abc' };
    expect(browserEndpoint(env, {})).toBe('ws://127.0.0.1:9333/abc');
    expect(browserEndpoint({ REPLAYS_BROWSER_ENDPOINT: 'http://127.0.0.1:9222' }, {})).toBe('http://127.0.0.1:9222');
    expect(browserEndpoint(env, { videoPath: '/v.mp4' })).toBeUndefined();
    expect(browserEndpoint(env, { window: true })).toBeUndefined();
    expect(browserEndpoint({}, {})).toBeUndefined();
    expect(() => browserEndpoint({ REPLAYS_BROWSER_ENDPOINT: '127.0.0.1:9' }, {})).toThrow(/ws:\/\/ or http/);
  });
});

describe('per-command help', () => {
  it('returns usage for commands without their own help and never for plain runs', () => {
    for (const command of ['import', 'upload', 'login', 'status', 'logout', 'serve', 'browser'])
      expect(commandHelp(command, ['--help'])).toContain(`replays ${command}`);
    expect(commandHelp('serve', ['-h'])).toContain('replays serve');
    expect(commandHelp('serve', [])).toBeUndefined();
    expect(commandHelp('capture', ['--help'])).toBeUndefined();
    expect(commandHelp('constructor', ['--help'])).toBeUndefined();
  });
});
