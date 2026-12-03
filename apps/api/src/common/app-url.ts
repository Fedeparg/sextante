import type { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';

/**
 * Public origin of the app (`APP_URL`) without trailing slashes, so `${publicAppUrl(config)}/path`
 * never builds a `//` (a magic link to `https://x//auth/verify` 404s). Every reader of `APP_URL`
 * goes through here.
 */
export function publicAppUrl(config: ConfigService<Env, true>): string {
  return config.getOrThrow('APP_URL', { infer: true }).replace(/\/+$/, '');
}
