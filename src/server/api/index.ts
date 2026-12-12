import { bulkTrashRoutes } from './bulk-trash.ts';
import { dataStorageRoutes } from './data-storage.ts';
import type { RouteDefinition } from '../http/route.ts';
import { expiredRoutes } from './expired.ts';
import { replayContextRoutes } from './replay-context.ts';
import { replayMetaRoutes } from './replay-meta.ts';
import { replayOverviewRoutes } from './replay-overview.ts';
import { replayRoutes } from './replays.ts';
import type { ApiServices } from './services.ts';
import { sessionRoutes } from './session.ts';
import { suiteRoutes } from './suites.ts';
import { uploadHandoffRoutes } from './upload-handoff.ts';
import { uploadRoutes } from './uploads.ts';

export type { ApiServices } from './services.ts';

/** The core API's routes, behind authentication (app.ts runs the auth and hook phases first). */
export function coreRoutes(services: ApiServices): RouteDefinition[] {
  return [
    ...sessionRoutes(services),
    ...dataStorageRoutes(services),
    ...bulkTrashRoutes(services),
    ...replayRoutes(services),
    ...expiredRoutes(services),
    ...replayMetaRoutes(services),
    ...replayOverviewRoutes(services),
    ...replayContextRoutes(services),
    ...uploadRoutes(services),
    ...uploadHandoffRoutes(services),
    ...suiteRoutes(services),
  ];
}
