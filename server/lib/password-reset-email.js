// Transactional email: table layout and inline styles work without CSS/media queries.
const escape = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const messages = {
  ro: { subject:'Resetează parola contului tău', title:'Resetează parola', intro:'Am primit o solicitare de resetare a parolei pentru contul tău Meal Time.', action:'Alege o parolă nouă', expiry:'Linkul este valabil o oră și poate fi folosit o singură dată.', ignore:'Dacă nu ai solicitat resetarea, poți ignora acest mesaj. Parola ta rămâne neschimbată.', fallback:'Butonul nu funcționează? Copiază linkul de mai jos în browser:', footer:'Mesaj automat pentru securitatea contului tău.' },
  en: { subject:'Reset your Meal Time password', title:'Reset your password', intro:'We received a request to reset the password for your Meal Time account.', action:'Choose a new password', expiry:'This link is valid for one hour and can only be used once.', ignore:'If you did not request this, you can ignore this message. Your password remains unchanged.', fallback:'Button not working? Copy the link below into your browser:', footer:'An automatic message to keep your account secure.' },
  ru: { subject:'Сброс пароля Meal Time', title:'Сброс пароля', intro:'Мы получили запрос на сброс пароля вашей учётной записи Meal Time.', action:'Выбрать новый пароль', expiry:'Ссылка действительна один час и может быть использована только один раз.', ignore:'Если вы не запрашивали сброс, просто проигнорируйте это письмо. Ваш пароль останется прежним.', fallback:'Кнопка не работает? Скопируйте ссылку ниже в браузер:', footer:'Автоматическое сообщение для защиты вашей учётной записи.' },
};
export function passwordResetEmail(resetUrl, language='en') {
  const locale = String(language).split(/[-_]/)[0];
  const knownLocale = Object.hasOwn(messages, locale);
  const copy = knownLocale ? messages[locale] : messages.en;
  const url = new URL(resetUrl);
  if (!['https:', 'http:'].includes(url.protocol)) throw Error('Invalid reset URL');
  const href = escape(url.href);
  const font = 'Arial,Helvetica,sans-serif';
  const html = `<!doctype html><html lang="${knownLocale ? locale : 'en'}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${copy.subject}</title></head>
<body style="margin:0;padding:0;background:#f3f7f5;font-family:${font};color:#123d2b">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${copy.subject}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#fff;border:1px solid #dfeae4;border-radius:16px">
<tr><td align="center" style="padding:30px 24px 22px"><img src="cid:mealtime-reset-logo" alt="Meal Time" width="180" style="display:block;width:180px;max-width:100%;height:auto;border:0"></td></tr>
<tr><td style="padding:0 24px 28px"><h1 style="margin:0 0 14px;font-size:24px;line-height:1.3;text-align:center;color:#123d2b">${copy.title}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#42594e">${copy.intro}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" bgcolor="#087b55" style="border-radius:10px;background:#087b55"><a href="${href}" style="display:block;padding:15px 18px;color:#fff;text-decoration:none;font-family:${font};font-weight:bold;font-size:16px;line-height:1.4">${copy.action}</a></td></tr></table>
<p style="margin:14px 0 22px;font-size:12px;line-height:1.6;color:#62766c;text-align:center">${copy.expiry}</p>
<p style="margin:0;padding-top:18px;border-top:1px solid #e9efeb;font-size:13px;line-height:1.6;color:#62766c">${copy.ignore}</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject:copy.subject, html, text:`${copy.intro}\n\n${copy.action}:\n${url.href}\n\n${copy.expiry}\n${copy.ignore}` };
}
