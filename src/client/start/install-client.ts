import { editingEnabled } from '../config.ts';
import { syncViewCookie } from '../index/route-state.ts';
import type { AppRouter } from '../router.tsx';
import { setClientRouter } from '../routing/client.ts';
import { installIndexReturn } from '../routing/index-return.ts';
import { indexPage } from '../routing/index-page.ts';
import { installLinkRouting } from '../routing/navigate.ts';
import { pageOfPublicPath } from '../routing/page-key.ts';
import { preparePage } from '../routing/pages.ts';
import { installPageMotion } from '../transitions/page-motion.ts';

/** Installs the browser router's navigation and page motion. */
export async function installClient(router: AppRouter) {
  setClientRouter(router);
  // why: direct visits should fetch their player code while Start prepares hydration, before route components load.
  const { base } = router.options.context.deployment;
  // why: the visible SSR list must have its handlers when the document is marked hydrated.
  if (location.pathname === base || location.pathname === `${base}/`) await indexPage.preload();
  else {
    const page = pageOfPublicPath(router, location.pathname, base);
    if (page.kind !== 'edit' || editingEnabled()) void preparePage(page).catch(() => {});
  }
  installPageMotion(router);
  installIndexReturn(router);
  installLinkRouting();
  syncViewCookie();
  return router;
}
