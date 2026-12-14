import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordResetEmail } from '../server/lib/password-reset-email.js';
test('Romanian reset email preserves its trusted URL and uses an embedded logo', () => {
  const url='https://nutrition.example.invalid/#/reset-password?token=test-token';
  const mail=passwordResetEmail(url,'ro-RO');
  assert.equal(mail.subject,'Resetează parola contului tău');
  assert.match(mail.html,/<html lang="ro">/);
  assert.ok(mail.html.includes('href="'+url+'"'));
  assert.ok(mail.text.includes(url));
  assert.match(mail.html,/src="cid:nutritrace-reset-logo"/);
  assert.doesNotMatch(mail.html,/<img[^>]+src="https?:/);
});
test('Reset template escapes link attributes, rejects non-web URLs and falls back safely', () => {
  assert.match(passwordResetEmail('https://example.invalid/?a=1&b=2','unknown').html,/a=1&amp;b=2/);
  assert.match(passwordResetEmail('https://example.invalid/','ru').html,/Выбрать новый пароль/);
  assert.throws(()=>passwordResetEmail('javascript:alert(1)'));
});
