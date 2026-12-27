import { BROWSER_USAGE } from './browser-usage.ts';
import { launchServerOptions } from './drivers/playwright.ts';

export async function runBrowserCli(args: string[], env: NodeJS.ProcessEnv) {
  const [sub, ...rest] = args;
  if (sub !== 'serve') {
    process.stderr.write(`${BROWSER_USAGE}\n`);
    process.exit(2);
  }
  const value = (flag: string) => {
    const at = rest.indexOf(flag);
    return at >= 0 ? rest[at + 1] : undefined;
  };
  const port = value('--port') ? Number(value('--port')) : undefined;
  if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new Error('--port must be a port number');
  const { chromium } = await import('playwright-core');
  const server = await chromium.launchServer({
    ...launchServerOptions(env),
    host: value('--host') ?? '127.0.0.1',
    ...(port ? { port } : {}),
  });
  process.stdout.write(`${server.wsEndpoint()}\n`);
  const stop = () => {
    void server.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await new Promise<void>((resolve) => server.process().once('exit', () => resolve()));
}
