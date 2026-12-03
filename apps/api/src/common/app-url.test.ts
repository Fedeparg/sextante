import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../auth/auth.service.js';
import type { Database } from '../db/database.module.js';
import type { EmailService } from '../email/email.service.js';
import { OAuthUrls } from '../oauth/oauth-urls.js';
import { fakeConfig } from '../../test/config.js';
import { createTestDb, resetDb } from '../../test/db.js';
import { publicAppUrl } from './app-url.js';

/** `https://` plus a path that never repeats a slash. */
const NO_DOUBLE_SLASH = /^https:\/\/[^/]+(\/[^/]+)*\/?(\?.*)?$/;

describe('publicAppUrl', () => {
  it.each(['https://sextante.test', 'https://sextante.test/', 'https://sextante.test///'])(
    'drops the trailing slashes of %s',
    (appUrl) => {
      expect(publicAppUrl(fakeConfig({ APP_URL: appUrl }))).toBe('https://sextante.test');
    },
  );

  it('keeps the OAuth issuer and resource identical with or without a trailing slash', () => {
    const plain = new OAuthUrls(fakeConfig({ APP_URL: 'https://sextante.test' }));
    const slashed = new OAuthUrls(fakeConfig({ APP_URL: 'https://sextante.test//' }));

    expect(slashed.issuer.href).toBe(plain.issuer.href);
    expect(slashed.audience).toBe(plain.audience);
  });
});

describe('magic link with a trailing slash in APP_URL (Postgres integration)', () => {
  let db: Database;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ db, close } = createTestDb());
  });

  afterEach(async () => {
    await resetDb(db);
  });

  afterAll(async () => {
    await close();
  });

  it.each(['es', 'en'] as const)('builds the %s link without a double slash', async (locale) => {
    const sendMagicLink = vi.fn<EmailService['sendMagicLink']>().mockResolvedValue(undefined);
    const email = { sendMagicLink } as unknown as EmailService;
    const auth = new AuthService(db, email, fakeConfig({ APP_URL: 'https://sextante.test/' }));

    await auth.requestLink('person@example.com', locale);

    const link = sendMagicLink.mock.calls[0]?.[1] ?? '';
    const prefix = locale === 'en' ? '/en' : '';
    expect(link.startsWith(`https://sextante.test${prefix}/auth/verify?token=`)).toBe(true);
    expect(link).toMatch(NO_DOUBLE_SLASH);
  });
});
