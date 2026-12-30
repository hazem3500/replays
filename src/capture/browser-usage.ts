import { PRODUCT_SLUG } from '../shared/brand.ts';

export const BROWSER_USAGE = `usage: ${PRODUCT_SLUG} browser serve [--port <n>] [--host <host>]

Starts one warm headless browser (Playwright's headless shell when installed) and prints its endpoint on the first
line of stdout. Captures that run with REPLAYS_BROWSER_ENDPOINT=<that endpoint> each get their own context in it
instead of starting a browser, so parallel captures on one machine share one browser process. It runs until
SIGINT/SIGTERM. Captures with --video or --desktop still start their own browser.
  --port <n>     port to listen on, default a free one
  --host <host>  address to listen on, default 127.0.0.1`;
