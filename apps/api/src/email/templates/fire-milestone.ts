/**
 * FIRE goal milestone email (25/50/75/100 %), in Spanish or English. PURE template: it receives
 * the already computed data and returns subject, text and HTML, without touching Resend. That way
 * it is tested offline and the development transport can show exactly what would be sent.
 *
 * Tone: informational. It tells users where they stand against the goal THEY set; it recommends
 * nothing and passes no judgement (Sextante gives no advice, see ROADMAP).
 */

import { emailLayout, escapeHtml } from './html.js';

export type EmailLocale = 'es' | 'en';

export interface FireMilestoneEmail {
  locale: EmailLocale;
  /** Milestone reached, in % (25, 50, 75 or 100). */
  milestone: number;
  /** Portfolio value in the goal's currency. */
  currentValue: number;
  /** Target net worth. */
  target: number;
  /** Goal currency (ISO code). */
  currency: string;
  /** Link to the portfolio. */
  portfolioUrl: string;
  /** Unsubscribe page (it confirms with a button: a GET does not unsubscribe, see the controller). */
  unsubscribeUrl: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

const INTL_LOCALE: Record<EmailLocale, string> = { es: 'es-ES', en: 'en-GB' };

const COPY = {
  es: {
    subject: (m: number) =>
      m >= 100 ? 'Tu cartera ha alcanzado tu objetivo FIRE' : `Tu cartera ha llegado al ${m} % de tu objetivo FIRE`,
    heading: (m: number) => (m >= 100 ? 'Has alcanzado tu objetivo' : `Has llegado al ${m} % de tu objetivo`),
    body: (value: string, target: string) =>
      `Según la valoración de esta noche, tu cartera suma ${value}, frente a un objetivo de independencia financiera de ${target}.`,
    cta: 'Ver mi cartera',
    disclaimer:
      'Es un aviso informativo calculado con los datos que has introducido en Sextante y los precios del día. No es asesoramiento financiero.',
    why: 'Recibes este correo porque activaste los avisos de hitos en tu cuenta de Sextante.',
    unsubscribe: 'Dejar de recibir estos avisos',
  },
  en: {
    subject: (m: number) =>
      m >= 100 ? 'Your portfolio has reached your FIRE goal' : `Your portfolio has reached ${m}% of your FIRE goal`,
    heading: (m: number) => (m >= 100 ? 'You have reached your goal' : `You have reached ${m}% of your goal`),
    body: (value: string, target: string) =>
      `Based on tonight's valuation, your portfolio is worth ${value}, against a financial independence goal of ${target}.`,
    cta: 'View my portfolio',
    disclaimer:
      'This is an informational notice based on the data you entered in Sextante and today’s prices. It is not financial advice.',
    why: 'You are receiving this email because you turned on milestone notices in your Sextante account.',
    unsubscribe: 'Stop receiving these notices',
  },
} as const;

function money(amount: number, currency: string, locale: EmailLocale): string {
  try {
    return new Intl.NumberFormat(INTL_LOCALE[locale], {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    // Currency code that `Intl` does not recognize: the figure with the code beats sending nothing.
    return `${Math.round(amount)} ${currency}`;
  }
}

export function renderFireMilestoneEmail(data: FireMilestoneEmail, logoUrl: string): RenderedEmail {
  const copy = COPY[data.locale];
  const value = money(data.currentValue, data.currency, data.locale);
  const target = money(data.target, data.currency, data.locale);
  const subject = copy.subject(data.milestone);

  const text = [
    'Sextante',
    '',
    copy.heading(data.milestone),
    '',
    copy.body(value, target),
    '',
    `${copy.cta}: ${data.portfolioUrl}`,
    '',
    copy.disclaimer,
    '',
    copy.why,
    `${copy.unsubscribe}: ${data.unsubscribeUrl}`,
  ].join('\n');

  const portfolio = escapeHtml(data.portfolioUrl);
  const unsubscribe = escapeHtml(data.unsubscribeUrl);
  const html = emailLayout(
    data.locale,
    logoUrl,
    `            <tr>
              <td style="padding:8px 32px 0 32px;">
                <h1 style="margin:0 0 12px 0;font-size:18px;line-height:1.4;color:#0f172a;">${escapeHtml(copy.heading(data.milestone))}</h1>
                <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${escapeHtml(copy.body(value, target))}</p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:8px 32px 24px 32px;">
                <a href="${portfolio}" style="display:inline-block;padding:12px 28px;background-color:#0f172a;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;border-radius:8px;">${escapeHtml(copy.cta)}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 32px 32px;border-top:1px solid #e5e7eb;">
                <p style="margin:16px 0 8px 0;font-size:13px;line-height:1.6;color:#64748b;">${escapeHtml(copy.disclaimer)}</p>
                <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">${escapeHtml(copy.why)} <a href="${unsubscribe}" style="color:#2563eb;text-decoration:underline;">${escapeHtml(copy.unsubscribe)}</a></p>
              </td>
            </tr>`,
  );

  return { subject, text, html };
}
