/**
 * Envío de correos con dos proveedores:
 *  - Brevo (API HTTP): se usa si existe BREVO_API_KEY.
 *  - Gmail (SMTP con contraseña de aplicación): si existen GMAIL_USER + GMAIL_APP_PASSWORD.
 * Cambiar de uno a otro es solo agregar o quitar esas variables en Cloudflare.
 */
export interface MailEnv {
  MAIL_FROM?: string;
  BREVO_API_KEY?: string;
  GMAIL_USER?: string;
  GMAIL_APP_PASSWORD?: string;
}

export type Mail = {
  to: { email: string; name?: string };
  reply?: { email: string; name?: string };
  subject: string;
  html: string;
  text: string;
  /** adjuntos con contenido en base64 */
  attachments?: { filename: string; content: string; mimeType: string }[];
};

export type Sender = { name: string; email: string };

export function mailProvider(env: MailEnv): 'brevo' | 'gmail' | null {
  if (env.BREVO_API_KEY) return 'brevo';
  if (env.GMAIL_USER && env.GMAIL_APP_PASSWORD) return 'gmail';
  return null;
}

/** Manda varios correos; regresa el resultado de cada uno sin cortar en el primero que falle. */
export async function sendMails(env: MailEnv, from: Sender, mails: Mail[]): Promise<boolean[]> {
  const provider = mailProvider(env);
  if (provider === 'brevo') return Promise.all(mails.map((m) => sendBrevo(env.BREVO_API_KEY!, from, m)));
  if (provider === 'gmail') return sendGmail(env, from, mails);
  throw new Error('No hay proveedor de correo configurado');
}

async function sendBrevo(apiKey: string, from: Sender, m: Mail) {
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      sender: from,
      to: [m.to],
      ...(m.reply ? { replyTo: m.reply } : {}),
      subject: m.subject,
      htmlContent: m.html,
      textContent: m.text,
      ...(m.attachments?.length ? { attachment: m.attachments.map((a) => ({ name: a.filename, content: a.content })) } : {}),
    }),
  });
  if (!res.ok) console.error('brevo send failed', res.status, await res.text().catch(() => ''));
  return res.ok;
}

async function sendGmail(env: MailEnv, from: Sender, mails: Mail[]) {
  const { WorkerMailer } = await import('worker-mailer');
  const mailer = await WorkerMailer.connect({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    credentials: { username: env.GMAIL_USER!, password: env.GMAIL_APP_PASSWORD! },
    authType: 'plain',
  });
  const results: boolean[] = [];
  for (const m of mails) {
    try {
      await mailer.send({ from, to: m.to, reply: m.reply, subject: m.subject, html: m.html, text: m.text, attachments: m.attachments });
      results.push(true);
    } catch (e) {
      console.error('gmail send failed', e);
      results.push(false);
    }
  }
  await mailer.close().catch(() => {});
  return results;
}
