import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { type ReplayVideoTrack, videoTrackFile } from '../shared/video-tracks.ts';
import { findFfmpeg, NO_FFMPEG_MESSAGE } from './drivers/system-tools.ts';
import { assertCaptureUrl } from './capture-steps.ts';
import type { CaptureDriver } from './drivers/types.ts';

const execFileAsync = promisify(execFile);

export interface DesktopSize {
  width: number;
  height: number;
}

export const DEFAULT_DESKTOP_SIZE: DesktopSize = { width: 1600, height: 900 };
/** The browser's own tab strip and toolbar above the page in a tiled window. */
const BROWSER_CHROME_HEIGHT = 87;
/** Chrome would otherwise warn about missing API keys in a bar across the top of every window. */
const QUIET_CHROME_ENV = { GOOGLE_API_KEY: 'no', GOOGLE_DEFAULT_CLIENT_ID: 'no', GOOGLE_DEFAULT_CLIENT_SECRET: 'no' };
const DISPLAYS = [90, 91, 92, 93, 94, 95, 96, 97, 98];
const TOOLS: Array<{ command: string; argv: string[]; apt: string }> = [
  { command: 'Xvfb', argv: ['-help'], apt: 'xvfb' },
  { command: 'openbox', argv: ['--version'], apt: 'openbox' },
  { command: 'xdotool', argv: ['version'], apt: 'xdotool' },
];

/** `--desktop-size`: the virtual screen, `WxH`; default 1600x900. */
export function parseDesktopSize(value: string | undefined): DesktopSize {
  if (value === undefined) return DEFAULT_DESKTOP_SIZE;
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(value);
  const size = match ? { width: Number(match[1]), height: Number(match[2]) } : undefined;
  if (!size || size.width < 640 || size.height < 480 || size.width % 2 || size.height % 2)
    throw new Error('--desktop-size must look like 1600x900: even numbers, at least 640x480');
  return size;
}

/** `--desktop`, `--desktop-size` and `--window`; undefined for a tab-only capture. */
export function parseDesktopFlags(flags: {
  values: Record<string, string>;
  lists: Record<string, string[]>;
  booleans: Set<string>;
}): DesktopOptions | undefined {
  const { values, lists, booleans } = flags;
  const windows = lists.window ?? [];
  if (!booleans.has('desktop')) {
    if (windows.length || values['desktop-size'] !== undefined) throw new Error('--window and --desktop-size require --desktop');
    return undefined;
  }
  if (values.driver !== undefined && values.driver !== 'playwright') throw new Error('--desktop needs the playwright driver');
  if (booleans.has('compress-waits')) throw new Error('--compress-waits cannot be combined with --desktop; the video keeps real time');
  if (windows.length > 3) throw new Error('--desktop tiles at most 4 windows: the recorded page and 3 --window pages');
  for (const url of windows) assertCaptureUrl(url, '--window');
  return { size: parseDesktopSize(values['desktop-size']), windows };
}

/** The page size of one of `windows` side-by-side columns, for a capture that names no `--viewport`. */
export function tiledViewport(size: DesktopSize, windows: number): DesktopSize {
  return { width: Math.floor(size.width / windows), height: size.height - BROWSER_CHROME_HEIGHT };
}

/** The desktop video as a replay track: `startedAt` is when its first frame was grabbed, `origin` the replay clock's zero. */
export function desktopTrack(recording: { startedAt: number; duration: number }, origin: number, size: DesktopSize): ReplayVideoTrack {
  return {
    id: 'desktop',
    label: 'Desktop',
    kind: 'desktop',
    offset: Math.round(recording.startedAt - origin),
    duration: Math.max(1, Math.round(recording.duration)),
    width: size.width,
    height: size.height,
  };
}

const runs = (command: string, argv: string[]) =>
  execFileAsync(command, argv, { timeout: 10_000 }).then(
    () => true,
    (error: unknown) => !(error instanceof Error && 'code' in error && error.code === 'ENOENT'),
  );

async function ensureTools(env: NodeJS.ProcessEnv) {
  const missing: string[] = [];
  for (const tool of TOOLS) if (!(await runs(tool.command, tool.argv))) missing.push(tool.apt);
  if (!missing.length) return;
  // why: a throwaway Linux box can add the tools without a prompt; anywhere else the person installs them.
  await execFileAsync('sudo', ['-n', 'apt-get', 'install', '-y', '-qq', ...missing], {
    env: { ...env, DEBIAN_FRONTEND: 'noninteractive' },
    timeout: 300_000,
  }).catch(() => {
    throw new Error(`--desktop needs ${missing.join(', ')} (Linux only): install them, for example apt-get install ${missing.join(' ')}`);
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until<T>(what: string, timeoutMs: number, check: () => Promise<T | undefined> | T | undefined): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`--desktop: ${what}`);
    await sleep(100);
  }
}

function quiet(command: string, argv: string[], env?: NodeJS.ProcessEnv) {
  return spawn(command, argv, { stdio: 'ignore', ...(env ? { env } : {}) });
}

function stopProcess(child: ChildProcess | undefined) {
  if (child?.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
}

/** ffmpeg grabbing the whole display into an MP4 that browsers can seek before it has fully downloaded. */
function grabArgs(display: string, size: DesktopSize, file: string) {
  const input = ['-f', 'x11grab', '-framerate', '15', '-video_size', `${size.width}x${size.height}`, '-draw_mouse', '1', '-i', display];
  // why: 15 fps at crf 28 keeps a mostly still desktop small and costs one core at most.
  const encode = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  // why: the info level prints the grab's first-frame wall clock, which places the video on the replay clock.
  return ['-hide_banner', '-nostats', '-loglevel', 'info', '-y', ...input, ...encode, file];
}

/** Epoch ms of the first grabbed frame from ffmpeg's log (`Input #0, x11grab … start: <epoch s>`), when it printed one. */
export function firstFrameAt(log: string): number | undefined {
  const start = /Input #0, x11grab[\s\S]*?start: (\d+(?:\.\d+)?)/.exec(log)?.[1];
  return start === undefined ? undefined : Math.round(Number(start) * 1000);
}

export interface DesktopRecording {
  /** Ends the video cleanly: when its first frame was grabbed (epoch ms) and how long it ran. */
  stop(): Promise<{ startedAt: number; duration: number }>;
}

/**
 * A private X display (Xvfb plus the openbox window manager) that headed browser windows open on, tiled side by side and
 * grabbed whole by ffmpeg. Linux only; `env` points a browser launched afterwards at it.
 */
export interface Desktop {
  size: DesktopSize;
  env: Record<string, string>;
  /** Lays out the `count` visible windows in columns, oldest leftmost; waits for them to appear. */
  tile(count: number): Promise<void>;
  record(file: string): DesktopRecording;
  close(): Promise<void>;
}

/** `hostEnv` is the environment the CLI runs in: it finds ffmpeg and passes through to the display's programs. */
export async function startDesktop(size: DesktopSize, hostEnv: NodeJS.ProcessEnv): Promise<Desktop> {
  if (process.platform !== 'linux') throw new Error('--desktop records a virtual Linux display; it runs on Linux only');
  const ffmpeg = hostEnv.FFMPEG_PATH ?? findFfmpeg(hostEnv);
  if (!ffmpeg) throw new Error(NO_FFMPEG_MESSAGE);
  await ensureTools(hostEnv);
  const number = DISPLAYS.find((n) => !existsSync(`/tmp/.X11-unix/X${n}`) && !existsSync(`/tmp/.X${n}-lock`));
  if (number === undefined) throw new Error('--desktop: no free display between :90 and :98');
  const display = `:${number}`;
  const env = { DISPLAY: display, ...QUIET_CHROME_ENV };
  const childEnv = { ...hostEnv, ...env };
  const children: ChildProcess[] = [];
  const close = () => {
    for (const child of children.toReversed()) stopProcess(child);
    return Promise.resolve();
  };
  try {
    children.push(quiet('Xvfb', [display, '-screen', '0', `${size.width}x${size.height}x24`, '-nolisten', 'tcp']));
    await until('the virtual display did not start', 10_000, () => (existsSync(`/tmp/.X11-unix/X${number}`) ? true : undefined));
    children.push(quiet('openbox', [], childEnv));
    const xdotool = (argv: string[]) => execFileAsync('xdotool', argv, { env: childEnv, timeout: 10_000 });
    return {
      size,
      env,
      async tile(count) {
        const ids = await until(`expected ${count} browser windows`, 15_000, async () => {
          const { stdout } = await xdotool(['search', '--onlyvisible', '--name', '.']).catch(() => ({ stdout: '' }));
          const found = stdout
            .split(/\s+/)
            .filter(Boolean)
            .map(Number)
            .sort((a, b) => a - b);
          return found.length >= count ? found.slice(0, count) : undefined;
        });
        const width = Math.floor(size.width / count);
        for (const [column, id] of ids.entries())
          await xdotool([
            'windowsize',
            String(id),
            String(width),
            String(size.height),
            'windowmove',
            String(id),
            String(column * width),
            '0',
          ]);
      },
      record(file) {
        const spawnedAt = Date.now();
        const grab = spawn(ffmpeg, grabArgs(display, size, file), { stdio: ['pipe', 'ignore', 'pipe'] });
        children.push(grab);
        let log = '';
        grab.stderr?.on('data', (chunk: Buffer) => (log += chunk.toString()));
        const exited = new Promise<number | null>((resolve) => grab.once('exit', resolve));
        return {
          async stop() {
            const stoppedAt = Date.now();
            // why: `q` lets ffmpeg write the moov atom; a killed ffmpeg leaves an unplayable file.
            grab.stdin?.end('q');
            const code = await Promise.race([exited, sleep(15_000).then(() => 'timeout' as const)]);
            if (code !== 0) {
              stopProcess(grab);
              const last = log.trim().split('\n').at(-1);
              throw new Error(`--desktop: the screen recording failed${last ? `: ${last}` : ''}`);
            }
            // why: ffmpeg takes a second or two to start grabbing, so the spawn time alone would put the video early.
            const startedAt = firstFrameAt(log) ?? spawnedAt;
            return { startedAt, duration: stoppedAt - startedAt };
          },
        };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export interface DesktopOptions {
  size: DesktopSize;
  /** Pages opened in their own windows beside the recorded one (`--window`, repeatable); seen only in the desktop video. */
  windows: string[];
}

/** The `--desktop` part of a capture: the display before launch, the windows and video once the recorder runs, the track at the end. */
export async function desktopCapture(options: DesktopOptions, scratch: string, hostEnv: NodeJS.ProcessEnv) {
  const desktop = await startDesktop(options.size, hostEnv);
  const file = join(scratch, videoTrackFile('desktop'));
  let recording: DesktopRecording | undefined;
  let track: ReplayVideoTrack | undefined;
  return {
    env: desktop.env,
    // why: the windows open and tile before the video starts, while the recorded page is still blank, so it never shows them moving.
    async begin(driver: CaptureDriver) {
      for (const url of options.windows) {
        if (!driver.openWindow) throw new Error(`--window needs a driver that opens windows; ${driver.name} does not`);
        await driver.openWindow(url);
      }
      await desktop.tile(options.windows.length + 1);
      recording = desktop.record(file);
    },
    // invariant: `origin` is the replay clock's zero, the same one the tab recording's events count from.
    async stop(origin: number) {
      if (!recording) throw new Error('--desktop: the screen recording never started');
      track = desktopTrack(await recording.stop(), origin, options.size);
      return track;
    },
    async save(output: string) {
      if (track) await copyFile(file, join(output, videoTrackFile(track.id)), constants.COPYFILE_EXCL);
    },
    close: () => desktop.close(),
  };
}
