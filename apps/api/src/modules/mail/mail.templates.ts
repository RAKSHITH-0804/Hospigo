/**
 * Plain text + minimal HTML. Link only — never a password.
 */

export function activationEmail(link: string): { subject: string; text: string; html: string } {
  const subject = 'Activate your Hospigo account';
  const text = `Activate your Hospigo account by opening this link:\n\n${link}\n\nIf you did not expect this email, you can ignore it.`;
  const html = `<p>Activate your Hospigo account by opening this link:</p><p><a href="${escapeAttr(link)}">${escapeHtml(link)}</a></p><p>If you did not expect this email, you can ignore it.</p>`;
  return { subject, text, html };
}

export function passwordResetEmail(link: string): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = 'Reset your Hospigo password';
  const text = `Reset your Hospigo password by opening this link:\n\n${link}\n\nIf you did not request a reset, you can ignore this email.`;
  const html = `<p>Reset your Hospigo password by opening this link:</p><p><a href="${escapeAttr(link)}">${escapeHtml(link)}</a></p><p>If you did not request a reset, you can ignore this email.</p>`;
  return { subject, text, html };
}

/** To the OLD address when an account's address was changed. It names nobody and no new address. */
export function emailChangedNotice(): { subject: string; text: string; html: string } {
  const subject = 'Your Hospigo email address was changed';
  const body =
    'The email address of your Hospigo account was changed, so this address is no longer used to sign in. If you did not expect this, tell your Super Admin at once.';
  return { subject, text: body, html: `<p>${escapeHtml(body)}</p>` };
}

/** The one-time code of a signed-in person (password or email change). The code is the only secret. */
export function otpEmail(
  code: string,
  minutes: number,
  what: string,
): { subject: string; text: string; html: string } {
  const subject = `Your Hospigo code: ${code}`;
  const text = `Your Hospigo code to ${what} is ${code}.\n\nIt works once and expires in ${minutes} minutes. If you did not ask for it, ignore this email and tell your administrator.`;
  const html = `<p>Your Hospigo code to ${escapeHtml(what)} is:</p><p style="font-size:24px;letter-spacing:4px"><strong>${escapeHtml(code)}</strong></p><p>It works once and expires in ${minutes} minutes. If you did not ask for it, ignore this email and tell your administrator.</p>`;
  return { subject, text, html };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/'/g, '&#39;');
}
