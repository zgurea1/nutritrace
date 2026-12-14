import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {once} from 'node:events';
const tmp=mkdtempSync(join(tmpdir(),'mealtime-security-'));process.env.DB_PATH=join(tmp,'db.sqlite');process.env.UPLOADS_PATH=join(tmp,'uploads');process.env.JWT_SECRET='isolated-security-secret-at-least-32-characters';process.env.NODE_ENV='test';
const {default:db}=await import('../server/db.js');
const {signToken,authenticate,requireAdmin,revokeSession,invalidateAllSessions,sessionMaxAge,signImageTicket,imageTicketUser}=await import('../server/middleware/auth.js');
const {csrfProtect}=await import('../server/middleware/csrf.js');const {allowedOrigin,corsProtection,securityHeaders}=await import('../server/middleware/security.js');
const {registerUpload,canReadUpload,migrateUploadOwners}=await import('../server/lib/upload-access.js');
const {escapeHtmlValues}=await import('../src/lib/escape-html.js');
function add(name,role='user'){const id=Number(db.prepare('INSERT INTO users(username,password_hash,role)VALUES(?,?,?)').run(name,'initial-'+name,role).lastInsertRowid);return{id,username:name,role}}
function who(token,cookie){const req={headers:token?{authorization:'Bearer '+token}:{},cookies:cookie?{nt_token:cookie}:{}};authenticate(req,{},()=>{});return req.user}
function response(){return{code:200,headers:{},status(code){this.code=code;return this},json(body){this.body=body;return this},set(k,v){if(typeof k==='object')Object.assign(this.headers,k);else this.headers[k]=v;return this},vary(){},sendStatus(code){this.code=code;return this}}}
after(()=>{db.close();rmSync(tmp,{recursive:true,force:true})});
test('password changes, demotion and deleted accounts invalidate existing sessions',()=>{
 const user=add('revocation','admin');let token=signToken(user);assert.equal(who(token).role,'admin');
 db.prepare('UPDATE users SET password_hash=? WHERE id=?').run('changed',user.id);assert.equal(who(token),null);
 token=signToken(user);db.prepare("UPDATE users SET role='user' WHERE id=?").run(user.id);assert.equal(who(token),null);
 token=signToken(user);assert.equal(who(token).role,'user');db.prepare('DELETE FROM users WHERE id=?').run(user.id);assert.equal(who(token),null);
});
test('logout revokes bearer/cookie and its image ticket, not another user session',()=>{
 const a=add('logout-a'),b=add('logout-b');const ta=signToken(a),tb=signToken(b);const ticket=signImageTicket(who(ta));assert.equal(imageTicketUser(ticket).id,a.id);assert.equal(who(ticket),null,'image ticket cannot authenticate to other APIs');
 revokeSession(ta);assert.equal(who(ta),null);assert.equal(who(null,ta),null);assert.equal(who(ta,tb),null,'revoked bearer never falls back to foreign cookie');assert.equal(imageTicketUser(ticket),null);assert.equal(who(tb).id,b.id);
});
test('session settings never produce unbounded tokens',()=>{
 for(const value of ['0','-1','not-a-number','999999']){db.prepare("INSERT OR REPLACE INTO app_config(key,value)VALUES('session_hours',?)").run(value);assert.ok(sessionMaxAge()>0 && sessionMaxAge()<=720*3600000)}
});
test('CORS accepts only exact configured or native origins and rejects lookalikes',()=>{
 process.env.PUBLIC_URL='https://nutrition.example.invalid';const req={protocol:'http',headers:{host:'backend:3001'}};
 assert.equal(allowedOrigin('https://nutrition.example.invalid',req),true);assert.equal(allowedOrigin('https://app.nutritrace.local',req),true);
 for(const origin of ['https://nutrition.example.invalid.attacker.invalid','https://attacker.invalid/nutrition.example.invalid','null','http://nutrition.example.invalid'])assert.equal(allowedOrigin(origin,req),false);
 const res=response();corsProtection({...req,method:'POST',path:'/api/auth/profile',headers:{...req.headers,origin:'https://attacker.invalid'}},res,()=>assert.fail('must reject'));assert.equal(res.code,403);delete process.env.PUBLIC_URL;
});
test('all authenticated auth mutations require CSRF; explicit public endpoints and bearer work',()=>{
 const user=who(signToken(add('csrf')));
 for(const path of ['/api/auth/profile','/api/auth/password','/api/auth/users/2/role','/api/auth/invite','/api/auth/logout','/api/auth/oidc/logout','/api/auth/register']){
  let next=false;const req={method:'PUT',path,user,authVia:'cookie',headers:{}};const res=response();csrfProtect(req,res,()=>next=true);assert.equal(res.code,403,path);assert.equal(next,false);
  csrfProtect({...req,headers:{'x-csrf-token':user.csrf}},response(),()=>next=true);assert.equal(next,true,path);
 }
 let next=false;csrfProtect({method:'POST',path:'/api/auth/forgot-password',headers:{}},response(),()=>next=true);assert.equal(next,true);
});
test('file ownership cannot be laundered through a copied URL and follows explicit sharing',()=>{
 const a=add('photo-a'),b=add('photo-b');registerUpload('/uploads/private.png',a.id);assert.equal(canReadUpload('private.png',a.id),true);assert.equal(canReadUpload('private.png',b.id),false);assert.equal(canReadUpload('private.png',null),false);
 db.prepare("INSERT INTO foods(user_id,name,img_url,visibility)VALUES(?,?,?,'private')").run(b.id,'copied url','/uploads/private.png');assert.equal(canReadUpload('private.png',b.id),false);
 const id=db.prepare("INSERT INTO foods(user_id,name,img_url,visibility)VALUES(?,?,?,'specific')").run(a.id,'shared photo','/uploads/private.png').lastInsertRowid;
 db.prepare('INSERT INTO food_shares(food_id,user_id)VALUES(?,?)').run(id,b.id);assert.equal(canReadUpload('private.png',b.id),true);db.prepare('DELETE FROM food_shares WHERE food_id=?').run(id);assert.equal(canReadUpload('private.png',b.id),false);
});
test('historical image ownership migration is idempotent and does not grant future copied references',()=>{
 const a=add('legacy-a'),b=add('legacy-b');db.prepare('INSERT INTO meals(user_id,name,img_url)VALUES(?,?,?)').run(a.id,'legacy','/uploads/legacy.jpg');migrateUploadOwners();assert.equal(canReadUpload('legacy.jpg',a.id),true);
 db.prepare('INSERT INTO meals(user_id,name,img_url)VALUES(?,?,?)').run(b.id,'copy','/uploads/legacy.jpg');migrateUploadOwners();assert.equal(canReadUpload('legacy.jpg',b.id),false);
});
test('HTML translations escape script-bearing values while preserving numeric ICU values',()=>{
 const values=escapeHtmlValues({username:'<img src=x onerror="attack()">',count:3});assert.ok(!values.username.includes('<'));assert.ok(values.username.includes('&lt;'));assert.equal(values.count,3);
});
test('security headers add enforced frame/object/base restrictions without unsafe HSTS subdomain changes',()=>{
 process.env.PUBLIC_URL='https://nutrition.example.invalid';const res=response();securityHeaders({},res,()=>{});assert.equal(res.headers['X-Frame-Options'],'DENY');assert.equal(res.headers['X-Content-Type-Options'],'nosniff');assert.match(res.headers['Content-Security-Policy'],/frame-ancestors 'none'/);assert.equal(res.headers['Strict-Transport-Security'],'max-age=31536000');delete process.env.PUBLIC_URL;
});
test('HTTP reset consumes a hash once and invalidates the pre-reset session',async()=>{
 const {default:express}=await import('../server/node_modules/express/index.js');const {default:auth}=await import('../server/routes/auth.js');const {createHash}=await import('node:crypto');const user=add('reset-http');const old=signToken(user);const raw='ab'.repeat(32);const digest='sha256:'+createHash('sha256').update(raw).digest('hex');db.prepare('INSERT INTO password_reset_tokens(token,user_id,expires_at)VALUES(?,?,?)').run(digest,user.id,new Date(Date.now()+60000).toISOString());
 const app=express();app.use(express.json());app.use(authenticate);app.use(csrfProtect);app.use('/api/auth',auth);const server=app.listen(0,'127.0.0.1');await once(server,'listening');
 try{const reset=()=>fetch(`http://127.0.0.1:${server.address().port}/api/auth/reset-password`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:raw,password:'Strong-Test123!password'})});assert.equal((await reset()).status,200);assert.equal(who(old),null);assert.equal((await reset()).status,400);}finally{await new Promise(r=>server.close(r))}
});

test('weak production signing keys upgrade persistently without changing integration encryption',async()=>{
 const {sessionSigningKey,legacyEncryptionSeed}=await import('../server/lib/session-signing-key.js');
 const env={NODE_ENV:'production',JWT_SECRET:'short-old-secret',DB_PATH:join(tmp,'db.sqlite')};
 const first=sessionSigningKey(env);assert.equal(first.length,128);assert.notEqual(first,env.JWT_SECRET);assert.equal(sessionSigningKey(env),first);assert.equal(legacyEncryptionSeed(env),'short-old-secret');
 const {statSync}=await import('node:fs');assert.equal(statSync(join(tmp,'session-signing.key')).mode&0o777,0o600);
});
test('real server protects upload reads, permits image-only tickets and rejects cookie writes without CSRF',async()=>{
 const {spawn}=await import('node:child_process');const {createServer}=await import('node:net');const {writeFileSync,mkdirSync}=await import('node:fs');
 const listener=createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening');const port=listener.address().port;await new Promise(r=>listener.close(r));
 const a=add('http-photo-a','admin'),b=add('http-photo-b');const ta=signToken(a),tb=signToken(b);
 mkdirSync(process.env.UPLOADS_PATH,{recursive:true});writeFileSync(join(process.env.UPLOADS_PATH,'http-private.png'),'isolated-test-file');registerUpload('/uploads/http-private.png',a.id);
 const child=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port),NODE_ENV:'test'},stdio:['ignore','ignore','pipe']});let errors='';child.stderr.on('data',d=>errors+=d);const base=`http://127.0.0.1:${port}`;
 try{
  let ready=false;for(let i=0;i<80;i++){if(await fetch(base+'/api/auth/status').then(r=>r.ok).catch(()=>false)){ready=true;break}await new Promise(r=>setTimeout(r,50))}assert.ok(ready,errors);
  const read=(path,token,extra={})=>fetch(base+path,{headers:{...(token?{authorization:'Bearer '+token}:{}),...extra}});
  assert.equal((await read('/uploads/http-private.png')).status,401);
  assert.equal((await read('/uploads/http-private.png',tb)).status,404);
  const image=await read('/uploads/http-private.png',ta);assert.equal(image.status,200);assert.equal(image.headers.get('cache-control'),'private, no-store');
  const ticket=signImageTicket(who(ta));assert.equal((await read('/uploads/http-private.png?image_ticket='+ticket)).status,200);
  assert.equal((await read('/api/app-config?image_ticket='+ticket)).status,401);
  assert.equal((await read('/api/auth/status',null,{Origin:base+'.attacker.invalid'})).status,403);
  const write=(headers)=>fetch(base+'/api/auth/profile',{method:'PUT',headers:{'content-type':'application/json',Cookie:'nt_token='+ta,...headers},body:JSON.stringify({full_name:'safe fixture'})});
  assert.equal((await write({})).status,403);assert.equal((await write({'X-CSRF-Token':who(ta).csrf})).status,200);
  const logout=await fetch(base+'/api/auth/logout',{method:'POST',headers:{authorization:'Bearer '+ta}});assert.equal(logout.status,200);assert.equal((await read('/uploads/http-private.png?image_ticket='+ticket)).status,401);
  const restoredSession=signToken(a);
  const created=await fetch(base+'/api/full-backup',{method:'POST',headers:{authorization:'Bearer '+restoredSession}});assert.equal(created.status,200);const archive=await created.json();
  const restored=await fetch(base+'/api/full-backup/'+encodeURIComponent(archive.filename)+'/restore',{method:'POST',headers:{authorization:'Bearer '+restoredSession}});assert.equal(restored.status,200,await restored.text());
  assert.equal((await read('/uploads/http-private.png',restoredSession)).status,401,'restore invalidates pre-restore credentials');
  assert.equal((await read('/uploads/http-private.png',signToken(a))).status,200,'owner image permissions survive restore');
 }finally{const closed=once(child,'exit');child.kill();await closed}
});
test('upgrade backup is verified once and never overwrites the original database',async()=>{
 const {spawnSync}=await import('node:child_process');const {readdirSync,readFileSync,statSync}=await import('node:fs');
 const script='server/scripts/security-backup.js';let run=spawnSync(process.execPath,[script],{env:process.env,encoding:'utf8'});assert.equal(run.status,0,run.stderr);
 const files=readdirSync(join(tmp,'security-upgrade-backups')).filter(name=>name.endsWith('.db'));assert.equal(files.length,1);assert.equal(statSync(join(tmp,'security-upgrade-backups',files[0])).mode&0o777,0o600);
 run=spawnSync(process.execPath,[script],{env:process.env,encoding:'utf8'});assert.equal(run.status,0,run.stderr);assert.equal(readdirSync(join(tmp,'security-upgrade-backups')).length,1);assert.ok(db.prepare('SELECT count(*) AS n FROM users').get().n>0);
});

test('restoring an older account state cannot revive pre-restore sessions',()=>{
 const user=add('restore-epoch','admin');const old=signToken(user);assert.ok(who(old));invalidateAllSessions();assert.equal(who(old),null);assert.ok(who(signToken(user)));
});
