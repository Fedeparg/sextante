import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Env } from '../config/env.js';
import { ResendEmailService } from './resend-email.service.js';

const RECIPIENT = 'person@example.com';

function service(): ResendEmailService {
  const values: Partial<Record<keyof Env, string>> = {
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'Sextante <no-reply@example.test>',
    APP_URL: 'https://sextante.example.test',
  };
  const config = { getOrThrow: (key: keyof Env) => values[key] } as unknown as ConfigService<Env, true>;
  const email = new ResendEmailService(config);
  // The Resend SDK answers API failures as `{ error }` rather than throwing.
  const resend = (email as unknown as { resend: { emails: { send: unknown } } }).resend;
  // A validation error whose free-text message echoes the recipient, as Resend's can.
  resend.emails.send = vi.fn().mockResolvedValue({
    data: null,
    error: { name: 'validation_error', statusCode: 422, message: `Invalid \`to\` field: ${RECIPIENT}` },
  });
  return email;
}

describe('ResendEmailService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the recipient address out of the error log', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const email = service();

    await expect(email.sendMagicLink(RECIPIENT, 'https://x.test/auth/verify?token=t', 'es')).rejects.toThrow();
    await expect(
      email.sendFireMilestone(
        RECIPIENT,
        {
          locale: 'es',
          milestone: 50,
          currentValue: 250_000,
          target: 500_000,
          currency: 'EUR',
          portfolioUrl: 'https://x.test/portfolio',
          unsubscribeUrl: 'https://x.test/alertas/baja?token=t',
        },
        'https://x.test/unsubscribe',
      ),
    ).rejects.toThrow();

    expect(logged).toHaveBeenCalledTimes(2);
    for (const [message] of logged.mock.calls) {
      expect(String(message)).toContain('validation_error (422)');
      expect(String(message)).not.toContain(RECIPIENT);
    }
  });
});
