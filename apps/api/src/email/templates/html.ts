/** Escapes text for insertion into an email's HTML (content or quoted attribute). */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Shared shell of the HTML emails: centred 480px card with the logo header, inline styles (mail
 * clients don't apply external CSS). `rows` are the card's `<tr>` rows after the header, indented
 * to sit inside it.
 */
export function emailLayout(locale: string, logoUrl: string, rows: string): string {
  return `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;padding:0;background-color:#f4f5f7;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f5f7;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background-color:#ffffff;border-radius:12px;border:1px solid #e5e7eb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
            <tr>
              <td style="padding:32px 32px 8px 32px;">
                <p style="margin:0;font-size:20px;font-weight:700;color:#0f172a;">
                  <img src="${escapeHtml(logoUrl)}" width="42" height="40" alt="" style="vertical-align:middle;margin-right:10px;border:0;" />Sextante
                </p>
              </td>
            </tr>
${rows}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
