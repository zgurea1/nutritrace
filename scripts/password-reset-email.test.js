import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
const dir = mkdtempSync(join(tmpdir(), 'nutritrace-reset-email-'));
process.env.DB_PATH = join(dir, 'test.db');
process.env.JWT_SECRET = 'isolated-reset-test-only';
process.env.PUBLIC_URL = 'https://nutrition.example.invalid';
const { default: db } = await import('../server/db.js');
const { seedSmtpFromEnv, isEmailConfigured } = await import('../server/email.js');
const put = db.prepare('INSERT OR REPLACE INTO app_config (key,value) VALUES (?,?)');
const get = key => db.prepare('SELECT value FROM app_config WHERE key=?').get(key)?.value;
const keys = ['SMTP_HOST','SMTP_PORT','SMTP_SECURE','SMTP_USER','SMTP_PASS','SMTP_FROM'];
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
after(() => { for (const key of keys) { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; } db.close(); rmSync(dir, { recursive:true,force:true }); });
test('empty Compose SMTP defaults preserve Settings credentials and unlock the form', () => {
  for (const key of keys) process.env[key] = '';
  process.env.SMTP_PORT='587'; process.env.SMTP_SECURE='false';
  put.run('smtp_host','saved.example.invalid'); put.run('smtp_pass','test-secret');
  put.run('smtp_port','465'); put.run('smtp_secure','true'); put.run('smtp_env_locked','true');
  seedSmtpFromEnv();
  assert.equal(get('smtp_host'),'saved.example.invalid'); assert.equal(get('smtp_pass'),'test-secret');
  assert.equal(get('smtp_port'),'465'); assert.equal(get('smtp_secure'),'true');
  assert.equal(get('smtp_env_locked'),'false'); assert.equal(isEmailConfigured(),true);
});
test('non-empty Coolify configuration overrides storage, including explicit false TLS', () => {
  process.env.SMTP_HOST='configured.example.invalid'; process.env.SMTP_PORT='587'; process.env.SMTP_SECURE='false';
  process.env.SMTP_USER='test-user'; process.env.SMTP_PASS='new-test-secret';
  seedSmtpFromEnv();
  assert.equal(get('smtp_host'),'configured.example.invalid'); assert.equal(get('smtp_pass'),'new-test-secret');
  assert.equal(get('smtp_secure'),'false'); assert.equal(get('smtp_env_locked'),'true');
});
test('forgot-password delivers a real reset message to an isolated SMTP catcher', async () => {
  let message='', rejectRecipient=false; const sockets=new Set();
  const smtp=createServer(socket=>{
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
    socket.setEncoding('utf8');socket.write('220 localhost test SMTP\r\n');
    let buffer='',data=false;
    socket.on('data',chunk=>{buffer+=chunk;let at;
      while((at=buffer.indexOf('\r\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+2);
        if(data){if(line==='.') {data=false;socket.write('250 queued\r\n');}else message+=line+'\r\n';}
        else if(/^EHLO|^HELO/.test(line))socket.write('250 localhost\r\n');
        else if(/^RCPT/.test(line) && rejectRecipient)socket.write('550 recipient rejected\r\n');
        else if(/^DATA/.test(line)){data=true;socket.write('354 send data\r\n');}
        else if(/^QUIT/.test(line)){socket.end('221 bye\r\n');}
        else socket.write('250 OK\r\n');
      }
    });
  });
  smtp.listen(0,'127.0.0.1');await once(smtp,'listening');
  put.run('smtp_host','127.0.0.1');put.run('smtp_port',String(smtp.address().port));put.run('smtp_secure','false');put.run('smtp_user','');put.run('smtp_pass','');put.run('smtp_from','sender@example.invalid');
  db.prepare('INSERT INTO users (username,email,password_hash,role) VALUES (?,?,?,?)').run('reset-test','recipient@example.invalid','unused','user');
  const {default:express}=await import('../server/node_modules/express/index.js');
  const {default:auth}=await import('../server/routes/auth.js');
  const app=express();app.use(express.json());app.use('/api/auth',auth);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  try {
    const url=`http://127.0.0.1:${server.address().port}/api/auth/forgot-password`;
    const request= email => fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email})});
    const response=await request(' RECIPIENT@example.invalid ');
    assert.equal(response.status,200); assert.deepEqual(await response.json(),{ok:true});
    const token=db.prepare('SELECT token FROM password_reset_tokens WHERE used=0').get()?.token;
    assert.ok(token);
    const plain=message.replace(/=\r\n/g,'').replace(/=3D/g,'=');
    const raw = /reset-password\?token=([a-f0-9]{64})/.exec(plain)?.[1];
    assert.ok(raw, 'email contains the raw single-use token');
    const { createHash } = await import('node:crypto');
    assert.equal(token, 'sha256:' + createHash('sha256').update(raw).digest('hex'));
    assert.ok(!token.includes(raw), 'database does not store the email token');
    assert.deepEqual(await (await request('unknown@example.invalid')).json(),{ok:true});
    rejectRecipient=true;
    const logged=[];const originalError=console.error;
    console.error=(...args)=>logged.push(args);
    try {
      assert.deepEqual(await (await request('recipient@example.invalid')).json(),{ok:true});
      const diagnostics=JSON.stringify(logged);
      assert.ok(diagnostics.includes('smtp.failed'));
      assert.ok(diagnostics.includes('EENVELOPE'));
      assert.ok(diagnostics.includes('password_reset.delivery_failed'));
      assert.ok(!diagnostics.includes('recipient@example.invalid'));
      assert.ok(!diagnostics.includes(token));
    }finally{console.error=originalError;}
    put.run('smtp_host','');
    assert.deepEqual(await (await request('recipient@example.invalid')).json(),{ok:true});
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));for(const socket of sockets)socket.destroy();await new Promise(resolve=>smtp.close(resolve));}
});
