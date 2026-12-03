import { LOGIN_LINK_TTL_MINUTES } from '../../auth/session.constants.js';
import type { EmailLocale, RenderedEmail } from './fire-milestone.js';
import { emailLayout, escapeHtml } from './html.js';

/**
 * Sign-in magic link email, in Spanish or English (the language of the site it was requested
 * from). PURE template, like `fire-milestone.ts`: it returns subject, text and HTML without
 * touching Resend, so it can be tested offline and the development transport shows the same.
 */

const COPY = {
  es: {
    subject: 'Tu enlace de acceso a Sextante',
    intro: 'Has solicitado iniciar sesión en Sextante. Abre este enlace para entrar:',
    introHtml: 'Has solicitado iniciar sesión en Sextante. Pulsa el botón para entrar:',
    cta: 'Entrar en Sextante',
    fallback: 'Si el botón no funciona, copia y pega esta dirección en tu navegador:',
    expiry: `El enlace caduca en ${LOGIN_LINK_TTL_MINUTES} minutos y solo puede usarse una vez.`,
    ignore:
      'Si no has solicitado este acceso, ignora este correo: nadie podrá entrar en tu cuenta sin abrir el enlace.',
  },
  en: {
    subject: 'Your Sextante sign-in link',
    intro: 'You asked to sign in to Sextante. Open this link to sign in:',
    introHtml: 'You asked to sign in to Sextante. Press the button to sign in:',
    cta: 'Sign in to Sextante',
    fallback: 'If the button does not work, copy and paste this address into your browser:',
    expiry: `The link expires in ${LOGIN_LINK_TTL_MINUTES} minutes and can only be used once.`,
    ignore:
      'If you did not ask to sign in, ignore this email: nobody can get into your account without opening the link.',
  },
} as const satisfies Record<EmailLocale, Record<string, string>>;

export function renderMagicLinkEmail(locale: EmailLocale, link: string, logoUrl: string): RenderedEmail {
  const copy = COPY[locale];
  const safeLink = escapeHtml(link);

  // Plain-text version (fallback for clients without HTML).
  const text = ['Sextante', '', copy.intro, '', link, '', copy.expiry, '', copy.ignore].join('\n');

  // HTML with inline styles: mail clients don't apply external CSS.
  const html = emailLayout(
    locale,
    logoUrl,
    `            <tr>
              <td style="padding:8px 32px 0 32px;">
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(copy.introHtml)}</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:8px 32px 24px 32px;">
                <a href="${safeLink}" style="display:inline-block;padding:12px 28px;background-color:#0f172a;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;border-radius:8px;">${escapeHtml(copy.cta)}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 8px 32px;">
                <p style="margin:0 0 8px 0;font-size:13px;line-height:1.6;color:#64748b;">${escapeHtml(copy.fallback)}</p>
                <p style="margin:0 0 16px 0;font-size:13px;line-height:1.6;word-break:break-all;">
                  <a href="${safeLink}" style="color:#2563eb;text-decoration:underline;">${safeLink}</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 32px 32px;border-top:1px solid #e5e7eb;">
                <p style="margin:16px 0 0 0;font-size:13px;line-height:1.6;color:#64748b;">${escapeHtml(copy.expiry)} ${escapeHtml(copy.ignore)}</p>
              </td>
            </tr>`,
  );

  return { subject: copy.subject, text, html };
}
