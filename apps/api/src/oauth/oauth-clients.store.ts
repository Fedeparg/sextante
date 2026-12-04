import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js';

import { DRIZZLE, type Database } from '../db/database.module.js';
import { oauthClients } from '../db/schema.js';

/**
 * Bounds on what an anonymous Dynamic Client Registration may store. Registration is open (MCP
 * requires it) and the SDK only caps the request at express.json's 100 KB, so without these a
 * client could park large blobs in `oauth_clients.data` (jsonb) or a screen-filling name on the
 * consent page. Real clients send a few hundred bytes, one or two redirect URIs and a short name.
 */
export const MAX_CLIENT_METADATA_BYTES = 8 * 1024;
export const MAX_CLIENT_NAME_LENGTH = 100;
export const MAX_REDIRECT_URIS = 10;

/**
 * Query parameters the authorization server itself appends to a redirect. A registered URI that
 * already carries one could make a redirect look like something else (an error redirect with a
 * `code` in it, a `state` the client never sent), so such URIs are refused at registration.
 */
const RESERVED_REDIRECT_PARAMS = ['code', 'error', 'state'] as const;

function hasReservedParam(uri: string): boolean {
  try {
    const { searchParams } = new URL(uri);
    return RESERVED_REDIRECT_PARAMS.some((param) => searchParams.has(param));
  } catch {
    return false; // The SDK's schema has already rejected malformed URIs.
  }
}

/** OAuth clients in Postgres for the MCP SDK; supports Dynamic Client Registration (RFC 7591) via `registerClient`. */
@Injectable()
export class OAuthClientsStore implements OAuthRegisteredClientsStore {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    const [row] = await this.db
      .select({ data: oauthClients.data })
      .from(oauthClients)
      .where(eq(oauthClients.clientId, clientId))
      .limit(1);
    return row?.data;
  }

  /**
   * Stores a dynamically registered client. Oversized metadata is refused with
   * `invalid_client_metadata`, which the SDK turns into a 400.
   *
   * The DCR `client_secret` (confidential clients only) is stored as the SDK hands it over, in
   * plain text: the SDK's `/token` authentication compares it verbatim and has no hook to compare
   * a hash. It is a random 256-bit value that expires after 30 days, and the clients MCP sees in
   * practice are public (`token_endpoint_auth_method: none`, PKCE, no secret).
   */
  async registerClient(client: OAuthClientInformationFull): Promise<OAuthClientInformationFull> {
    if ((client.client_name?.length ?? 0) > MAX_CLIENT_NAME_LENGTH) {
      throw new InvalidClientMetadataError(`client_name longer than ${MAX_CLIENT_NAME_LENGTH} characters`);
    }
    if (client.redirect_uris.length > MAX_REDIRECT_URIS) {
      throw new InvalidClientMetadataError(`more than ${MAX_REDIRECT_URIS} redirect_uris`);
    }
    if (client.redirect_uris.some(hasReservedParam)) {
      throw new InvalidClientMetadataError(
        `redirect_uris must not carry ${RESERVED_REDIRECT_PARAMS.join(', ')} query parameters`,
      );
    }
    if (Buffer.byteLength(JSON.stringify(client)) > MAX_CLIENT_METADATA_BYTES) {
      throw new InvalidClientMetadataError(`client metadata larger than ${MAX_CLIENT_METADATA_BYTES} bytes`);
    }
    await this.db
      .insert(oauthClients)
      .values({ clientId: client.client_id, data: client })
      .onConflictDoUpdate({ target: oauthClients.clientId, set: { data: client } });
    return client;
  }

  /**
   * Marks the client as alive. Called when a token is redeemed, not in `getClient` (which also
   * runs on an `/authorize` that ends in a login): that way the `jobs/data-retention.ts` pruning
   * tells an abandoned DCR registration from an active one.
   */
  async touch(clientId: string): Promise<void> {
    await this.db.update(oauthClients).set({ lastUsedAt: new Date() }).where(eq(oauthClients.clientId, clientId));
  }
}
