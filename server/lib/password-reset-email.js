// Transactional email: table layout and inline styles work without CSS/media queries.
const escape = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const messages = {
  ro: { subject:'Resetează parola contului tău', title:'O parolă nouă, în câțiva pași', intro:'Am primit o solicitare de resetare a parolei pentru contul tău NutriTrace.', action:'Alege o parolă nouă', expiry:'Linkul este valabil o oră și poate fi folosit o singură dată.', ignore:'Dacă nu ai solicitat resetarea, poți ignora acest mesaj. Parola ta rămâne neschimbată.', fallback:'Butonul nu funcționează? Copiază linkul de mai jos în browser:', footer:'Mesaj automat pentru securitatea contului tău.' },
  en: { subject:'Reset your NutriTrace password', title:'A fresh password, in a few steps', intro:'We received a request to reset the password for your NutriTrace account.', action:'Choose a new password', expiry:'This link is valid for one hour and can only be used once.', ignore:'If you did not request this, you can ignore this message. Your password remains unchanged.', fallback:'Button not working? Copy the link below into your browser:', footer:'An automatic message to keep your account secure.' },
  ru: { subject:'Сброс пароля NutriTrace', title:'Новый пароль за несколько шагов', intro:'Мы получили запрос на сброс пароля вашей учётной записи NutriTrace.', action:'Выбрать новый пароль', expiry:'Ссылка действительна один час и может быть использована только один раз.', ignore:'Если вы не запрашивали сброс, просто проигнорируйте это письмо. Ваш пароль останется прежним.', fallback:'Кнопка не работает? Скопируйте ссылку ниже в браузер:', footer:'Автоматическое сообщение для защиты вашей учётной записи.' },
};
export function passwordResetEmail(resetUrl, language='en') {
  const locale = String(language).split(/[-_]/)[0];
  const copy = messages[locale] || messages.en;
  const url = new URL(resetUrl);
  if (!['https:', 'http:'].includes(url.protocol)) throw Error('Invalid reset URL');
  const href = escape(url.href), host = escape(url.host);
  const font = 'Arial,Helvetica,sans-serif';
  const html = `<!doctype html><html lang="${messages[locale] ? locale : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f7f5;color:#183d30;font-family:${font}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${copy.subject}. ${copy.expiry}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f7f5"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #dfeae4;border-radius:20px">
<tr><td style="padding:28px 28px 20px;border-bottom:1px solid #e9efeb"><table role="presentation" cellspacing="0" cellpadding="0"><tr>
<td width="48"><img src="cid:nutritrace-reset-logo" alt="" width="40" height="40" style="display:block;border:0;border-radius:10px"></td>
<td style="font-size:22px;font-weight:bold;color:#123d2b">NutriTrace<div style="font-size:12px;font-weight:normal;color:#62766c;padding-top:4px">${host}</div></td></tr></table></td></tr>
<tr><td style="padding:28px"><h1 style="margin:0 0 16px;font-size:26px;line-height:1.3;color:#123d2b">${copy.title}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.65;color:#42594e">${copy.intro}</p>
<table role="presentation" cellspacing="0" cellpadding="0" width="100%"><tr><td align="center" bgcolor="#087b55" style="border-radius:12px;background:#087b55"><a href="${href}" style="display:block;padding:17px 20px;color:#ffffff;text-decoration:none;font-family:${font};font-weight:bold;font-size:16px;line-height:1.4">${copy.action}</a></td></tr></table>
<p style="margin:16px 0 24px;font-size:13px;line-height:1.6;color:#62766c">${copy.expiry}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td bgcolor="#eef7f2" style="padding:16px;background:#eef7f2;border-radius:12px;font-size:14px;line-height:1.65;color:#42594e">${copy.ignore}</td></tr></table>
<p style="margin:24px 0 8px;font-size:12px;line-height:1.6;color:#62766c">${copy.fallback}</p>
<a href="${href}" style="font-size:12px;line-height:1.6;color:#087b55;word-break:break-all;overflow-wrap:anywhere">${href}</a>
</td></tr></table><p style="max-width:520px;margin:20px 0 0;font-size:12px;line-height:1.6;color:#62766c;text-align:center">NutriTrace · ${copy.footer}</p>
</td></tr></table></body></html>`;
  return { subject:copy.subject, html, text:`${copy.intro}\n\n${copy.action}:\n${url.href}\n\n${copy.expiry}\n${copy.ignore}` };
}
