import { createContext } from 'react';

/** The Network search's words (request-label.ts searchWords): request labels keep and mark what matched. Empty outside a search. */
export const LabelSearch = createContext<readonly string[]>([]);

/** False on a panel that lists one-line rows (phones, narrow comparison columns): the host stays in the request's detail, so a row keeps no room for it. */
export const HostBesidePath = createContext(true);
