import type { ConnectedApp } from '@sextante/core/contracts';

import type { GrantWithClient } from '../oauth/oauth-grants.service.js';

/** Grant row → API shape (ISO dates). Shared by "Connected apps" and the GDPR export. */
export function toConnectedApp(grant: GrantWithClient): ConnectedApp {
  return {
    clientId: grant.clientId,
    clientName: grant.clientName,
    clientUri: grant.clientUri,
    scopes: grant.scopes,
    createdAt: grant.createdAt.toISOString(),
    lastUsedAt: grant.lastUsedAt ? grant.lastUsedAt.toISOString() : null,
  };
}
