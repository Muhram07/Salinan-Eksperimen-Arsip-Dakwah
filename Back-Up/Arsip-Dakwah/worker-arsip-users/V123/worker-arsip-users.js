/* worker-arsip-users.js v1.2.3 - Arsip Dakwah: akun sidik-perangkat, like, komentar, masukan, chat, pertemanan, laporan, grup, edit berjejak, langganan.
   D1 binding: DB | secret: ADMIN_KEY | opsional (variabel biasa): ADMINS="ARS-XXXXXX,ARS-YYYYYY" (urutan HARUS sama dengan ADMIN_LIST di Arsip_v*.html)
   v1.2.3: daftar anti-ganda (kunci idempoten rk + tolak akun ganda perangkat/WA sama), pemulihan lintas browser (ID Perangkat + tgl lahir), admin: cek & hapus duplikat (konfirmasi ya/tidak),
           hadiah VIP memakai ID Perangkat (/api/devlookup), masukan & laporan anti-ganda (cm), indeks D1 tambahan, pembatas laju per akun, respons 503/Retry-After saat padat. Semua bersifat menambah; data lama tidak diubah.
   v1.2.2: foto profil + bio (/api/profile, 2 minggu sekali), unlimited owner/admin, owner anti-banned. */
const OWNER='ARS-DWPBMN',PIN='pengumuman-global';
const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type,x-fp,x-tk,x-admin','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Expose-Headers':'retry-after'};
const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{...CORS,'content-type':'application/json',...(s===429||s===503?{'retry-after':'3'}:{})}});
const RL=new Map();
const SCHEMA=[
'CREATE TABLE IF NOT EXISTS users(uid TEXT PRIMARY KEY,auth TEXT UNIQUE,fp TEXT,nama TEXT,tgl TEXT,gender TEXT,hobi TEXT,manhaj TEXT,langganan INTEGER DEFAULT 0,banned INTEGER DEFAULT 0,created INTEGER,seen INTEGER)',
'CREATE TABLE IF NOT EXISTS likes(cid TEXT,uid TEXT,ts INTEGER,PRIMARY KEY(cid,uid))',
'CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY AUTOINCREMENT,cid TEXT,uid TEXT,txt TEXT,ts INTEGER,hidden INTEGER DEFAULT 0)',
'CREATE INDEX IF NOT EXISTS ic ON comments(cid,ts)',
'CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT,jenis TEXT,txt TEXT,info TEXT,ts INTEGER)',
'CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT,uid TEXT,txt TEXT,ts INTEGER)',
'CREATE INDEX IF NOT EXISTS ir ON chat(room,id)'];
const ALTERS=[['users','kota','TEXT'],['users','wa','TEXT'],['users','dev','TEXT'],['users','lstart','INTEGER DEFAULT 0'],['users','ldays','INTEGER DEFAULT 0'],['users','inv','INTEGER DEFAULT 1'],
['comments','cm','TEXT'],['comments','ed','INTEGER DEFAULT 0'],['comments','edts','INTEGER DEFAULT 0'],['chat','cm','TEXT'],['chat','ed','INTEGER DEFAULT 0'],['chat','edts','INTEGER DEFAULT 0'],
['users','exp','INTEGER DEFAULT 0'],['users','giftd','REAL DEFAULT 0'],['users','giftn','INTEGER DEFAULT 0'],['users','lvrw','INTEGER DEFAULT 0'],
['users','kurma','INTEGER DEFAULT 0'],['users','kstreak','INTEGER DEFAULT 0'],['users','kday','INTEGER DEFAULT 0'],['users','ktot','INTEGER DEFAULT 0'],['feedback','cm','TEXT']];
const SCHEMA2=[
'CREATE UNIQUE INDEX IF NOT EXISTS ucm ON comments(uid,cm) WHERE cm IS NOT NULL',
'CREATE UNIQUE INDEX IF NOT EXISTS uchm ON chat(uid,cm) WHERE cm IS NOT NULL',
'CREATE INDEX IF NOT EXISTS ied ON chat(room,edts)',
'CREATE TABLE IF NOT EXISTS edits(id INTEGER PRIMARY KEY AUTOINCREMENT,k TEXT,ref INTEGER,uid TEXT,old TEXT,ts INTEGER)',
'CREATE INDEX IF NOT EXISTS ied2 ON edits(k,ref)',
'CREATE TABLE IF NOT EXISTS rel(a TEXT,b TEXT,k TEXT,ts INTEGER,PRIMARY KEY(a,b,k))',
'CREATE INDEX IF NOT EXISTS irl ON rel(b,k)',
'CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY AUTOINCREMENT,rep TEXT,tgt TEXT,why TEXT,ctx TEXT,ts INTEGER,st INTEGER DEFAULT 0)',
'CREATE TABLE IF NOT EXISTS grp(gid TEXT PRIMARY KEY,nama TEXT,owner TEXT,ts INTEGER)',
'CREATE TABLE IF NOT EXISTS gm(gid TEXT,uid TEXT,st TEXT,ts INTEGER,PRIMARY KEY(gid,uid))',
'CREATE INDEX IF NOT EXISTS igm ON gm(uid,st)',
'CREATE TABLE IF NOT EXISTS vlog(id INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT,ts INTEGER,d REAL,src TEXT,note TEXT)',
'CREATE INDEX IF NOT EXISTS ivl ON vlog(uid,id)',
'CREATE TABLE IF NOT EXISTS gift(id INTEGER PRIMARY KEY AUTOINCREMENT,fr TEXT,too TEXT,cm TEXT,d REAL,fee REAL,ts INTEGER)',
'CREATE UNIQUE INDEX IF NOT EXISTS ugf ON gift(fr,cm) WHERE cm IS NOT NULL',
'CREATE TABLE IF NOT EXISTS kd(day INTEGER,fp TEXT,uid TEXT,PRIMARY KEY(day,fp))',
'CREATE TABLE IF NOT EXISTS kx(uid TEXT,cm TEXT,PRIMARY KEY(uid,cm))',
'CREATE INDEX IF NOT EXISTS ichu ON chat(uid,id)'];
const SCHEMA3=[
'CREATE TABLE IF NOT EXISTS regk(rk TEXT PRIMARY KEY,uid TEXT,ts INTEGER)',
'CREATE UNIQUE INDEX IF NOT EXISTS ufb ON feedback(uid,cm) WHERE cm IS NOT NULL',
'CREATE UNIQUE INDEX IF NOT EXISTS urp ON reports(rep,cm) WHERE cm IS NOT NULL',
'CREATE INDEX IF NOT EXISTS idv ON users(dev)','CREATE INDEX IF NOT EXISTS ifp ON users(fp)','CREATE INDEX IF NOT EXISTS isn ON users(seen)',
'CREATE INDEX IF NOT EXISTS icu ON comments(uid,ts)','CREATE INDEX IF NOT EXISTS ic2 ON comments(cid,id)',
'CREATE INDEX IF NOT EXISTS ifu ON feedback(uid,ts)','CREATE INDEX IF NOT EXISTS irp ON reports(rep,ts)'];
let ready=false;
const DAY=864e5,WIB=252e5,TIER=[[30,1],[100,4],[365,20]];
const cum=l=>5*l*(l+1),lvOf=e=>{let l=0;while(l<100&&cum(l+1)<=e)l++;return l};
const vexp=(l,s,d,now)=>l?(s?(s+d*DAY>now?Math.round(s+d*DAY):0):9e15):0;
const sha=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const rnd=(pre)=>{const a='ABCDEFGHJKMNPQRSTUVWXYZ23456789',r=crypto.getRandomValues(new Uint8Array(6));return pre+[...r].map(x=>a[x%a.length]).join('')};
const cut=(s,n)=>String(s||'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').trim().slice(0,n);
const okDev=s=>/^[A-Za-z0-9_-]{4,60}$/.test(s)?s:'';
const BASE={async fetch(req,env){
 if(req.method==='OPTIONS')return new Response(null,{headers:CORS});
 if(!ready){await env.DB.batch(SCHEMA.map(s=>env.DB.prepare(s)));for(const [t,c,d] of ALTERS)try{await env.DB.prepare('ALTER TABLE '+t+' ADD COLUMN '+c+' '+d).run()}catch{}await env.DB.batch(SCHEMA2.map(s=>env.DB.prepare(s)));try{await env.DB.prepare('ALTER TABLE reports ADD COLUMN cm TEXT').run()}catch{}await env.DB.batch(SCHEMA3.map(s=>env.DB.prepare(s)));ready=true}
 const u=new URL(req.url),p=u.pathname,now=Date.now(),q=(s,...a)=>env.DB.prepare(s).bind(...a);
 const ADM=[OWNER,...String(env.ADMINS||'').toUpperCase().split(',').map(s=>s.trim()).filter(Boolean)],adm=x=>ADM.includes(x);
 const nmap=async l=>{l=[...new Set(l)].slice(0,400);const o={};for(let i=0;i<l.length;i+=80){const c=l.slice(i,i+80);(await q('SELECT uid,nama FROM users WHERE uid IN('+c.map(()=>'?').join(',')+')',...c).all()).results.forEach(r=>o[r.uid]=r.nama)}return o};
 /* v1.2.1: masa VIP (ms, 0 = bukan VIP) untuk lencana centang biru */
 const vm=async l=>{l=[...new Set(l)].slice(0,90);const o={};if(!l.length)return o;(await q('SELECT uid,langganan,lstart,ldays FROM users WHERE uid IN('+l.map(()=>'?').join(',')+')',...l).all()).results.forEach(r=>o[r.uid]=vexp(r.langganan,r.lstart,r.ldays,now));return o};
 const vr=rows=>{rows.forEach(r=>{r.v=vexp(r.vl,r.vs,r.vd,now);delete r.vl;delete r.vs;delete r.vd});return rows};
 const addVip=async(uid,d,src,note,force)=>{const r=await q('SELECT langganan,lstart,ldays FROM users WHERE uid=?',uid).first();if(!r||!(d>0))return false;
  if(r.langganan&&!r.lstart&&!force)return false;
  if(r.langganan&&r.lstart&&now<r.lstart+r.ldays*DAY)await q('UPDATE users SET ldays=ldays+? WHERE uid=?',d,uid).run();
  else await q('UPDATE users SET langganan=1,lstart=?,ldays=? WHERE uid=?',now,d,uid).run();
  await q('INSERT INTO vlog(uid,ts,d,src,note) VALUES(?,?,?,?,?)',uid,now,d,src,cut(note,80)).run();return true};
 const vipInfo=async uid=>{const r=await q('SELECT * FROM users WHERE uid=?',uid).first();if(!r)return{};
  const log=(await q('SELECT ts,d,src,note FROM vlog WHERE uid=? ORDER BY id DESC LIMIT 8',uid).all()).results;
  const e=r.exp||0,lv=lvOf(e),end=r.langganan&&r.lstart?r.lstart+r.ldays*DAY:0,today=Math.floor((now+WIB)/DAY);
  return{now,owner:uid===OWNER?1:0,adm:adm(uid)?1:0,on:r.langganan?1:0,manual:r.langganan&&!r.lstart?1:0,lstart:r.lstart||0,ldays:r.ldays||0,end,active:vexp(r.langganan,r.lstart,r.ldays,now)>0?1:0,log,
   exp:e,lv,base:cum(lv),next:cum(Math.min(lv+1,100)),lvrw:r.lvrw||0,bonusAt:Math.min((Math.floor(lv/10)+1)*10,100),giftd:r.giftd||0,giftn:r.giftn||0,
   kurma:r.kurma||0,kstreak:r.kstreak||0,kclaim:r.kday===today?1:0,ktot:r.ktot||0,tiers:TIER}};
 if(p==='/admin')return new Response(ADMIN,{headers:{'content-type':'text/html;charset=utf-8'}});
 if(p==='/api/usercount')return J({n:(await q('SELECT COUNT(*) n FROM users').first()).n});
 let b={};if(req.method==='POST'){try{b=await req.json()}catch{}}
 if(p==='/api/admin'){
  if(!env.ADMIN_KEY||req.headers.get('x-admin')!==env.ADMIN_KEY)return J({e:'no'},403);
  /* ---- pantau obrolan pengguna (khusus ADMIN_KEY) ---- */
  if(b.act==='watchfind'){const k=cut(b.wq,40),lk='%'+k+'%';
   return J({now,cand:(await q('SELECT uid,nama,tgl,gender,kota,wa,banned,seen FROM users WHERE uid=?1 OR uid LIKE ?2 OR nama LIKE ?2 ORDER BY seen DESC LIMIT 12',k.toUpperCase(),lk).all()).results});}
  if(b.act==='watch'){const t=cut(b.uid,12).toUpperCase();
   const tu=await q('SELECT uid,nama,tgl,gender,kota,wa,dev,banned,langganan,lstart,ldays,created,seen FROM users WHERE uid=?',t).first();if(!tu)return J({e:'404'},404);
   const pr=(await q("SELECT room,MAX(id) m,COUNT(*) n FROM chat WHERE room!='g' AND (room LIKE ?1 OR room LIKE ?2) GROUP BY room ORDER BY m DESC LIMIT 25",t+'|%','%|'+t).all()).results;
   const gs=(await q("SELECT g.gid,g.nama,g.owner,m.st FROM gm m JOIN grp g ON g.gid=m.gid WHERE m.uid=? ORDER BY g.ts DESC LIMIT 20",t).all()).results;
   const qs=pr.map(r=>q('SELECT id,uid,txt,ts,ed FROM chat WHERE room=? ORDER BY id DESC LIMIT 150',r.room)).concat(gs.map(g=>q('SELECT id,uid,txt,ts,ed FROM chat WHERE room=? ORDER BY id DESC LIMIT 150',g.gid)));
   const res=qs.length?await env.DB.batch(qs):[];
   const mem=gs.length?(await q('SELECT gid,uid,st FROM gm WHERE gid IN('+gs.map(()=>'?').join(',')+') ORDER BY ts LIMIT 400',...gs.map(g=>g.gid)).all()).results:[];
   const glob=(await q("SELECT id,txt,ts,ed FROM chat WHERE room='g' AND uid=? ORDER BY id DESC LIMIT 60",t).all()).results.reverse();
   const cms=(await q('SELECT cid,txt,ts,hidden FROM comments WHERE uid=? ORDER BY id DESC LIMIT 60',t).all()).results;
   const ids=[t];pr.forEach(r=>r.room.split('|').forEach(z=>ids.push(z)));gs.forEach(g=>ids.push(g.owner));mem.forEach(m=>ids.push(m.uid));res.forEach(x=>x.results.forEach(m=>ids.push(m.uid)));
   const nn=await nmap(ids),bn={};
   const others=[...new Set(pr.map(r=>r.room.split('|').find(z=>z!==t)).filter(Boolean))];
   if(others.length)(await q('SELECT uid,banned FROM users WHERE uid IN('+others.map(()=>'?').join(',')+')',...others).all()).results.forEach(r=>bn[r.uid]=r.banned);
   const fx=a=>a.slice().reverse().map(m=>({id:m.id,uid:m.uid,nama:nn[m.uid]||m.uid,txt:m.txt,ts:m.ts,ed:m.ed||0}));
   return J({now,user:tu,
    personal:pr.map((r,i)=>{const o=r.room.split('|').find(z=>z!==t)||'';return{room:r.room,n:r.n,other:{uid:o,nama:nn[o]||o,banned:bn[o]||0},msgs:fx(res[i].results)}}),
    groups:gs.map((g,i)=>({gid:g.gid,nama:g.nama,owner:g.owner,ownerNama:nn[g.owner]||g.owner,mine:g.owner===t?1:0,st:g.st,members:mem.filter(m=>m.gid===g.gid).map(m=>({uid:m.uid,nama:nn[m.uid]||m.uid,st:m.st})),msgs:fx(res[pr.length+i].results)})),
    global:glob,comments:cms});}
  /* ---- v1.2.3: akun ganda (perangkat/browser sama DAN WA sama, atau nama+tgl lahir sama). Yang tertua dipertahankan. ---- */
  if(b.act==='dupscan'||b.act==='dupclean'){
   const all=(await q('SELECT uid,nama,tgl,wa,dev,fp,langganan,created,seen FROM users ORDER BY created,uid LIMIT 6000').all()).results;
   const par={},f=x=>par[x]===x?x:(par[x]=f(par[x])),idx={};all.forEach((u,i)=>{par[u.uid]=u.uid;idx[u.uid]=i});
   const bk={};all.forEach(u=>{if(u.dev)(bk['d:'+u.dev]=bk['d:'+u.dev]||[]).push(u);if(u.fp)(bk['f:'+u.fp]=bk['f:'+u.fp]||[]).push(u)});
   const nm=z=>String(z||'').trim().toLowerCase();
   Object.values(bk).forEach(l=>{for(let i=0;i<l.length&&i<60;i++)for(let k=i+1;k<l.length&&k<60;k++){const a=l[i],c=l[k];
    if((a.wa&&a.wa===c.wa)||(a.tgl&&a.tgl===c.tgl&&nm(a.nama)===nm(c.nama))){const ra=f(a.uid),rc=f(c.uid);if(ra!==rc)par[idx[ra]>idx[rc]?ra:rc]=idx[ra]>idx[rc]?rc:ra}}});
   const gm={};all.forEach(u=>{const r=f(u.uid);(gm[r]=gm[r]||[]).push(u)});
   const groups=Object.values(gm).filter(l=>l.length>1).map(l=>({keep:l[0],dups:l.slice(1).filter(u=>!adm(u.uid)).map(u=>({uid:u.uid,nama:u.nama,wa:u.wa,dev:u.dev,created:u.created,vip:u.langganan?1:0}))})).filter(g=>g.dups.length);
   if(b.act==='dupscan')return J({now,groups:groups.map(g=>({keep:{uid:g.keep.uid,nama:g.keep.nama,created:g.keep.created},dups:g.dups}))});
   const ok=new Set();groups.forEach(g=>g.dups.forEach(u=>{if(!u.vip)ok.add(u.uid)}));
   const want=(Array.isArray(b.uids)?b.uids:[]).map(z=>cut(z,12).toUpperCase()).filter(z=>ok.has(z)).slice(0,200);let del=0;
   for(const t of want){const gs=(await q('SELECT gid FROM grp WHERE owner=?',t).all()).results.map(r=>r.gid);
    const st=['DELETE FROM likes WHERE uid=?1','DELETE FROM comments WHERE uid=?1','DELETE FROM chat WHERE uid=?1','DELETE FROM feedback WHERE uid=?1','DELETE FROM reports WHERE rep=?1 OR tgt=?1','DELETE FROM edits WHERE uid=?1',
     'DELETE FROM rel WHERE a=?1 OR b=?1','DELETE FROM gm WHERE uid=?1','DELETE FROM prof WHERE uid=?1','DELETE FROM vlog WHERE uid=?1','DELETE FROM gift WHERE fr=?1 OR too=?1','DELETE FROM kd WHERE uid=?1','DELETE FROM kx WHERE uid=?1','DELETE FROM regk WHERE uid=?1'].map(x=>q(x,t));
    st.push(env.DB.prepare("DELETE FROM chat WHERE room LIKE ?1 OR room LIKE ?2").bind(t+'|%','%|'+t));
    gs.forEach(g=>{st.push(q('DELETE FROM chat WHERE room=?',g),q('DELETE FROM gm WHERE gid=?',g),q('DELETE FROM grp WHERE gid=?',g))});
    st.push(q('DELETE FROM users WHERE uid=?',t));await env.DB.batch(st);del++}
   return J({ok:1,del,skip:(Array.isArray(b.uids)?b.uids.length:0)-del})}
  if(b.act==='hide')await q('UPDATE comments SET hidden=1 WHERE id=?',b.id).run();
  if(b.act==='ban')await q('UPDATE users SET banned=? WHERE uid=?',b.v?1:0,b.uid).run();
  if(b.act==='lcab')await q('UPDATE users SET langganan=0 WHERE uid=?',b.uid).run();
  if(b.act==='rdone')await q('UPDATE reports SET st=? WHERE id=?',b.v?1:0,b.id).run();
  if(b.act==='lang'){
   if(b.days!=null){const d=Math.max(0,Math.min(3650,parseInt(b.days)||0));
    if(d>0){const r=await q('SELECT langganan,lstart,ldays FROM users WHERE uid=?',b.uid).first();
     if(r){if(r.langganan&&r.lstart&&now<r.lstart+r.ldays*864e5)await q('UPDATE users SET ldays=ldays+? WHERE uid=?',d,b.uid).run();
      else await q('UPDATE users SET langganan=1,lstart=?,ldays=? WHERE uid=?',now,d,b.uid).run();
      await q('INSERT INTO vlog(uid,ts,d,src,note) VALUES(?,?,?,?,?)',b.uid,now,d,'admin','Diaktifkan/ditambah admin').run()}}}
   else await q('UPDATE users SET langganan=? WHERE uid=?',b.v?1:0,b.uid).run();}
  if(b.quiet)return J({ok:1,now});
  const n=async s=>(await q(s).first()).n,w=now-6048e5,kw=cut(b.q,40),like=kw?'%'+kw+'%':'';
  const st={total:await n('SELECT COUNT(*) n FROM users'),aktif5m:await q('SELECT COUNT(*) n FROM users WHERE seen>?',now-3e5).first().then(r=>r.n),aktif7h:await q('SELECT COUNT(*) n FROM users WHERE seen>?',w).first().then(r=>r.n),langganan:await n('SELECT COUNT(*) n FROM users WHERE langganan=1'),banned:await n('SELECT COUNT(*) n FROM users WHERE banned=1'),like:await n('SELECT COUNT(*) n FROM likes'),komentar:await n('SELECT COUNT(*) n FROM comments WHERE hidden=0'),masukan:await n('SELECT COUNT(*) n FROM feedback'),laporan_baru:await n('SELECT COUNT(*) n FROM reports WHERE st=0'),grup:await n('SELECT COUNT(*) n FROM grp')};
  st.nonaktif=st.total-st.aktif7h;
  const cols='uid,nama,tgl,gender,hobi,kota,wa,dev,manhaj,langganan,lstart,ldays,banned,created,seen';
  const users=(like?await q('SELECT '+cols+' FROM users WHERE uid LIKE ?1 OR nama LIKE ?1 OR wa LIKE ?1 OR dev LIKE ?1 OR kota LIKE ?1 ORDER BY seen DESC LIMIT 800',like).all():await q('SELECT '+cols+' FROM users ORDER BY seen DESC LIMIT 800').all()).results;
  return J({now,st,users,
   reports:(await q('SELECT r.id,r.rep,ur.nama rn,r.tgt,ut.nama tn,ut.banned tb,r.why,r.ctx,r.ts,r.st FROM reports r LEFT JOIN users ur ON ur.uid=r.rep LEFT JOIN users ut ON ut.uid=r.tgt ORDER BY r.id DESC LIMIT 100').all()).results,
   edits:(await q("SELECT e.id,e.k,e.ref,e.uid,u.nama,e.old,e.ts,CASE e.k WHEN 'c' THEN (SELECT txt FROM comments WHERE id=e.ref) ELSE (SELECT txt FROM chat WHERE id=e.ref) END AS now FROM edits e LEFT JOIN users u ON u.uid=e.uid ORDER BY e.id DESC LIMIT 100").all()).results,
   comments:(await q('SELECT c.id,c.cid,c.uid,u.nama,c.txt,c.ts,c.hidden FROM comments c LEFT JOIN users u ON u.uid=c.uid ORDER BY c.id DESC LIMIT 100').all()).results,
   feedback:(await q('SELECT f.id,f.uid,u.nama,f.jenis,f.txt,f.info,f.ts FROM feedback f LEFT JOIN users u ON u.uid=f.uid ORDER BY f.id DESC LIMIT 100').all()).results});
 }
 const fp=req.headers.get('x-fp')||'',tk=req.headers.get('x-tk')||'';
 if(p==='/api/register'){
  const nama=cut(b.nama,30),tgl=cut(b.tgl,10),hobi=cut(b.hobi,60),gender=b.gender==='P'?'P':'L',manhaj=['ya','belajar','bukan'].includes(b.manhaj)?b.manhaj:'belajar',kota=cut(b.kota,40),dev=okDev(cut(b.dev,60));let wa=String(b.wa||'').replace(/\D/g,'');if(wa[0]==='0')wa='62'+wa.slice(1);
  if(fp.length<16||nama.length<2||kota.length<2||!/^62\d{8,13}$/.test(wa)||!/^\d{4}-\d{2}-\d{2}$/.test(tgl)||tgl>new Date().toISOString().slice(0,10))return J({e:'data'},400);
  /* v1.2.3: anti-ganda. rk = kunci percobaan dari klien: percobaan ulang (timeout/jaringan) memakai akun yang sama, tidak membuat akun baru. */
  const fh=await sha(fp),rk=cut(b.rk,40),nmk=z=>String(z||'').trim().toLowerCase();
  if(rk){const ex=await q('SELECT u.uid,u.nama,u.fp FROM regk r JOIN users u ON u.uid=r.uid WHERE r.rk=?',rk).first();
   if(ex&&ex.fp===fh){const t2=crypto.randomUUID();await q('UPDATE users SET auth=?,seen=? WHERE uid=?',await sha(fp+'|'+t2),now,ex.uid).run();return J({uid:ex.uid,nama:ex.nama,tk:t2,again:1})}}
  const dupQ=async()=>{const l=(await q("SELECT uid,nama,tgl,wa FROM users WHERE fp=?1 OR (?2<>'' AND dev=?2) ORDER BY created,uid LIMIT 30",fh,dev||'').all()).results;
   return l.find(c=>(c.wa&&c.wa===wa)||(c.tgl===tgl&&nmk(c.nama)===nmk(nama)))||null};
  if(await dupQ())return J({e:'dup'},409);
  const t=crypto.randomUUID();let uid=rnd('ARS-');
  for(let i=0;i<5&&await q('SELECT 1 FROM users WHERE uid=?',uid).first();i++)uid=rnd('ARS-');
  await q('INSERT INTO users(uid,auth,fp,nama,tgl,gender,hobi,manhaj,created,seen,kota,wa,dev) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',uid,await sha(fp+'|'+t),fh,nama,tgl,gender,hobi,manhaj,now,now,kota,wa,dev||null).run();
  if(rk)await q('INSERT OR IGNORE INTO regk(rk,uid,ts) VALUES(?,?,?)',rk,uid,now).run();
  const w1=await dupQ();if(w1&&w1.uid!==uid){await env.DB.batch([q('DELETE FROM users WHERE uid=?',uid),q('DELETE FROM regk WHERE uid=?',uid)]);return J({e:'dup'},409)}
  return J({uid,nama,tk:t});
 }
 if(p==='/api/recover'){
  const r=await q('SELECT * FROM users WHERE uid=?',cut(b.uid,12).toUpperCase()).first();
  const rdv=okDev(cut(b.dev,60));
  if(!r||r.tgl!==cut(b.tgl,10)||!(r.fp===await sha(fp)||(rdv&&r.dev&&r.dev===rdv)))return J({e:'gagal'},403);
  const t=crypto.randomUUID();await q('UPDATE users SET auth=?,seen=? WHERE uid=?',await sha(fp+'|'+t),now,r.uid).run();
  return J({uid:r.uid,nama:r.nama,tk:t});
 }
 let me=null;
 if(fp&&tk){me=await q('SELECT * FROM users WHERE auth=?',await sha(fp+'|'+tk)).first();
  if(me){if(me.banned)return J({e:'banned'},403);if(now-me.seen>6e4)await q('UPDATE users SET seen=? WHERE uid=?',now,me.uid).run()}}
 const need=()=>me?null:J({e:'login'},401);
 if(me&&req.method==='POST'&&p!=='/api/stats'){const w=RL.get(me.uid)||{t:now,n:0};if(now-w.t>10000){w.t=now;w.n=0}w.n++;RL.set(me.uid,w);if(RL.size>4000)RL.clear();if(w.n>60)return J({e:'pelan'},429)}
 if(p==='/api/me'){if(!me)return J({me:null});const dv=okDev(cut(u.searchParams.get('dv'),60));if(dv&&dv!==me.dev)await q('UPDATE users SET dev=? WHERE uid=?',dv,me.uid).run();return J({me:{uid:me.uid,nama:me.nama,hobi:me.hobi,v:vexp(me.langganan,me.lstart,me.ldays,now),lv:lvOf(me.exp||0)}})}
 /* ---- VIP: monitor, hadiah, kurma ---- */
 if(p==='/api/devlookup'){const x=need();if(x)return x;const dv=okDev(cut(u.searchParams.get('dev'),60).toUpperCase());
  const r=dv?await q('SELECT uid,nama,banned FROM users WHERE dev=? ORDER BY created,uid LIMIT 1',dv).first():null;
  if(!r||r.banned)return J({e:'404'},404);return J({uid:r.uid,nama:r.nama});}
 if(p==='/api/vip'){const x=need();if(x)return x;return J(await vipInfo(me.uid));}
 if(p==='/api/gift'){const x=need();if(x)return x;
  let t=cut(b.to,12).toUpperCase();const n=Math.floor(+b.days),cm=cut(b.cm,40),own=me.uid===OWNER,dvg=okDev(cut(b.dev,60).toUpperCase());
  if(!t&&dvg){const d0=await q('SELECT uid FROM users WHERE dev=? ORDER BY created,uid LIMIT 1',dvg).first();if(!d0)return J({e:'404'},404);t=d0.uid}
  if(!t||t===me.uid||!(n>=1&&n<=365))return J({e:'data'},400);
  const to=await q('SELECT uid,nama,fp,dev,langganan,lstart,ldays,banned FROM users WHERE uid=?',t).first();
  if(!to||to.banned)return J({e:'404'},404);
  if(cm&&await q('SELECT 1 FROM gift WHERE fr=? AND cm=?',me.uid,cm).first())return J({ok:1,dup:1,...await vipInfo(me.uid)});
  if(to.fp===me.fp||(to.dev&&me.dev&&to.dev===me.dev))return J({e:'sama'},403);
  if(await q("SELECT 1 FROM rel WHERE k='block' AND ((a=?1 AND b=?2) OR (a=?2 AND b=?1))",me.uid,t).first())return J({e:'blocked'},403);
  if(to.langganan&&!to.lstart)return J({e:'permanen'},400);
  const feeH=Math.ceil(n*2.4),totH=n*24+feeH;
  const ins=await q('INSERT OR IGNORE INTO gift(fr,too,cm,d,fee,ts) VALUES(?,?,?,?,?,?)',me.uid,t,cm||null,n,feeH/24,now).run();
  if(cm&&!ins.meta.changes)return J({ok:1,dup:1,...await vipInfo(me.uid)});
  if(!own){const dd=await q('UPDATE users SET ldays=ldays-? WHERE uid=? AND langganan=1 AND lstart>0 AND lstart+ldays*864e5-?>=?',totH/24,me.uid,totH*36e5,now).run();
   if(!dd.meta.changes){await q('DELETE FROM gift WHERE id=?',ins.meta.last_row_id).run();return J({e:'kurang'},400)}
   await q('INSERT INTO vlog(uid,ts,d,src,note) VALUES(?,?,?,?,?)',me.uid,now,-totH/24,'gift_out',cut('Hadiah '+n+' hari ke '+to.nama+' (biaya '+feeH+' jam)',80)).run()}
  await addVip(t,n,'gift_in','Hadiah dari '+me.nama);
  const m2=await q('SELECT exp,lvrw FROM users WHERE uid=?',me.uid).first(),ne=(m2.exp||0)+n*10+5,nl=lvOf(ne);let lr=m2.lvrw||0,rw=0;
  if(!own)while(lr+10<=nl&&lr+10<=100){lr+=10;rw+=10}
  await q('UPDATE users SET exp=?,lvrw=?,giftd=giftd+?,giftn=giftn+1 WHERE uid=?',ne,lr,n,me.uid).run();
  if(rw)await addVip(me.uid,rw,'level','Hadiah owner: level '+lr);
  return J({ok:1,fee:feeH,exp:n*10+5,lv:nl,reward:rw,nama:to.nama,...await vipInfo(me.uid)});}
 if(p==='/api/kurma'){const x=need();if(x)return x;
  if(b.act==='claim'){const day=Math.floor((now+WIB)/DAY);
   if(me.kday===day)return J({e:'sudah'},400);
   await q('INSERT OR IGNORE INTO kd(day,fp,uid) VALUES(?,?,?)',day,me.fp,me.uid).run();
   const kd=await q('SELECT uid FROM kd WHERE day=? AND fp=?',day,me.fp).first();if(kd&&kd.uid!==me.uid)return J({e:'perangkat'},403);
   const sk=me.kday===day-1?(me.kstreak||0)+1:1,add=1+(sk%7===0?1:0);
   const r=await q('UPDATE users SET kurma=kurma+?,kstreak=?,kday=?,ktot=ktot+? WHERE uid=? AND kday<?',add,sk,day,add,me.uid,day).run();
   if(!r.meta.changes)return J({e:'sudah'},400);
   return J({ok:1,got:add,...await vipInfo(me.uid)});}
  if(b.act==='tukar'){const ti=TIER[parseInt(b.tier)],cm=cut(b.cm,40);if(!ti)return J({e:'data'},400);
   if(me.langganan&&!me.lstart)return J({e:'permanen'},400);
   if(cm){const ex=await q('SELECT 1 FROM kx WHERE uid=? AND cm=?',me.uid,cm).first();if(ex)return J({ok:1,dup:1,...await vipInfo(me.uid)});await q('INSERT OR IGNORE INTO kx(uid,cm) VALUES(?,?)',me.uid,cm).run()}
   const r=await q('UPDATE users SET kurma=kurma-? WHERE uid=? AND kurma>=?',ti[0],me.uid,ti[0]).run();
   if(!r.meta.changes){if(cm)await q('DELETE FROM kx WHERE uid=? AND cm=?',me.uid,cm).run();return J({e:'kurang'},400)}
   await addVip(me.uid,ti[1],'kurma','Tukar '+ti[0]+' kurma');
   return J({ok:1,days:ti[1],...await vipInfo(me.uid)});}
  return J({e:'act'},400);}
 if(p==='/api/stats'){
  const ids=(b.ids||[]).map(x=>cut(x,120)).slice(0,100);if(!ids.length)return J({});
  const ph=ids.map(()=>'?').join(','),o={};ids.forEach(i=>o[i]={l:0,c:0,m:0});
  (await q(`SELECT cid,COUNT(*) n FROM likes WHERE cid IN(${ph}) GROUP BY cid`,...ids).all()).results.forEach(r=>o[r.cid].l=r.n);
  (await q(`SELECT cid,COUNT(*) n FROM comments WHERE hidden=0 AND cid IN(${ph}) GROUP BY cid`,...ids).all()).results.forEach(r=>o[r.cid].c=r.n);
  if(me)(await q(`SELECT cid FROM likes WHERE uid=? AND cid IN(${ph})`,me.uid,...ids).all()).results.forEach(r=>o[r.cid].m=1);
  return J(o);
 }
 if(p==='/api/like'){const x=need();if(x)return x;const c=cut(b.cid,120);if(!c)return J({e:'data'},400);
  const d=await q('DELETE FROM likes WHERE cid=? AND uid=?',c,me.uid).run();
  if(!d.meta.changes)await q('INSERT OR IGNORE INTO likes VALUES(?,?,?)',c,me.uid,now).run();
  return J({m:d.meta.changes?0:1});}
 if(p==='/api/comments'){const c=cut(u.searchParams.get('cid'),120);
  return J({rows:vr((await q('SELECT c.id,c.uid,u.nama,c.txt,c.ts,c.cm,c.ed,u.langganan vl,u.lstart vs,u.ldays vd FROM comments c LEFT JOIN users u ON u.uid=c.uid WHERE c.cid=? AND c.hidden=0 ORDER BY c.id DESC LIMIT 100',c).all()).results),me:me?me.uid:null});}
 if(p==='/api/comment'){const x=need();if(x)return x;const t=cut(b.txt,500),c=cut(b.cid,120),cm=cut(b.cm,40);if(!t||!c)return J({e:'data'},400);
  if(c===PIN&&!adm(me.uid))return J({e:'no'},403);
  if(cm&&await q('SELECT 1 FROM comments WHERE uid=? AND cm=?',me.uid,cm).first())return J({ok:1,dup:1});
  const l=await q('SELECT MAX(ts) m FROM comments WHERE uid=?',me.uid).first();if(l&&now-l.m<5000)return J({e:'tunggu'},429);
  await q('INSERT OR IGNORE INTO comments(cid,uid,txt,ts,cm) VALUES(?,?,?,?,?)',c,me.uid,t,now,cm||null).run();return J({ok:1});}
 if(p==='/api/comment/del'){const x=need();if(x)return x;if(adm(me.uid))await q('UPDATE comments SET hidden=1 WHERE id=?',b.id).run();else await q('UPDATE comments SET hidden=1 WHERE id=? AND uid=?',b.id,me.uid).run();return J({ok:1});}
 if(p==='/api/pin/del'){const x=need();if(x)return x;if(!adm(me.uid))return J({e:'no'},403);
  const ids=(Array.isArray(b.ids)?b.ids:[]).map(n=>parseInt(n)).filter(n=>n>0).slice(0,60);
  if(ids.length)await q('UPDATE comments SET hidden=1 WHERE cid=? AND id IN('+ids.map(()=>'?').join(',')+')',PIN,...ids).run();return J({ok:1});}
 if(p==='/api/comment/edit'||p==='/api/chat/edit'){const x=need();if(x)return x;const c=p==='/api/comment/edit',tb=c?'comments':'chat';
  const r=await q('SELECT * FROM '+tb+' WHERE id=?',parseInt(b.id)||0).first(),t=cut(b.txt,c?500:300);
  if(!r||!t||(c&&r.hidden))return J({e:'404'},404);
  if(!(r.uid===me.uid||(c&&r.cid===PIN&&adm(me.uid))))return J({e:'no'},403);
  if(t===r.txt)return J({ok:1,ed:r.ed||0});
  await env.DB.batch([q('INSERT INTO edits(k,ref,uid,old,ts) VALUES(?,?,?,?,?)',c?'c':'m',r.id,me.uid,r.txt,now),q('UPDATE '+tb+' SET txt=?,ed=COALESCE(ed,0)+1,edts=? WHERE id=?',t,now,r.id)]);
  return J({ok:1,ed:(r.ed||0)+1});}
 if(p==='/api/orig'){const x=need();if(x)return x;if(!adm(me.uid))return J({e:'no'},403);
  return J({rows:(await q('SELECT old txt,ts FROM edits WHERE k=? AND ref=? ORDER BY id',u.searchParams.get('k')==='m'?'m':'c',parseInt(u.searchParams.get('id'))||0).all()).results});}
 if(p==='/api/feedback'){const x=need();if(x)return x;const t=cut(b.txt,1000);if(t.length<5)return J({e:'data'},400);
  const cm=cut(b.cm,40);if(cm&&await q('SELECT 1 FROM feedback WHERE uid=? AND cm=?',me.uid,cm).first())return J({ok:1,dup:1});
  const l=await q('SELECT MAX(ts) m FROM feedback WHERE uid=?',me.uid).first();if(l&&l.m&&now-l.m<8000)return J({e:'tunggu'},429);
  await q('INSERT OR IGNORE INTO feedback(uid,jenis,txt,info,ts,cm) VALUES(?,?,?,?,?,?)',me.uid,['saran','masukan','bug'].includes(b.jenis)?b.jenis:'masukan',t,cut(b.info,300),now,cm||null).run();return J({ok:1});}
 /* ---- pertemanan, blokir, batasi, laporan, ban oleh admin ---- */
 if(p==='/api/rel'){const x=need();if(x)return x;const t=cut(u.searchParams.get('uid'),12).toUpperCase();
  const tu=await q('SELECT uid,nama,banned,langganan,lstart,ldays FROM users WHERE uid=?',t).first();if(!tu)return J({e:'404'},404);
  const rs=(await q('SELECT a,b,k FROM rel WHERE (a=?1 AND b=?2) OR (a=?2 AND b=?1)',me.uid,t).all()).results,has=(a,c,k)=>rs.some(r=>r.a===a&&r.b===c&&r.k===k);
  return J({uid:t,v:vexp(tu.langganan,tu.lstart,tu.ldays,now),st:has(me.uid,t,'friend')?'friend':has(me.uid,t,'req')?'out':has(t,me.uid,'req')?'in':'none',bl:+has(me.uid,t,'block'),rs:+has(me.uid,t,'restrict'),nama:tu.nama,banned:adm(me.uid)?(tu.banned?1:0):0});}
 if(p==='/api/relations'){const x=need();if(x)return x;
  const rs=(await q('SELECT a,b,k FROM rel WHERE a=?1 OR b=?1 LIMIT 600',me.uid).all()).results,fr=[],inc=[],out=[],bl=[],rt=[];
  rs.forEach(r=>{if(r.a===me.uid){if(r.k==='friend')fr.push(r.b);else if(r.k==='req')out.push(r.b);else if(r.k==='block')bl.push(r.b);else if(r.k==='restrict')rt.push(r.b)}else if(r.k==='req')inc.push(r.a)});
  const nn=await nmap(fr.concat(inc)),vv=await vm(fr.concat(inc));
  return J({bl,rs:rt,out,fr:fr.map(i=>({uid:i,nama:nn[i]||i,v:vv[i]||0})),inc:inc.map(i=>({uid:i,nama:nn[i]||i,v:vv[i]||0}))});}
 if(p==='/api/friend'){const x=need();if(x)return x;const t=cut(b.uid,12).toUpperCase(),a=b.act;
  if(!t||t===me.uid||!await q('SELECT 1 FROM users WHERE uid=?',t).first())return J({e:'data'},400);
  const R=(s,d,k)=>q('SELECT 1 FROM rel WHERE a=? AND b=? AND k=?',s,d,k).first(),add=(s,d,k)=>q('INSERT OR IGNORE INTO rel(a,b,k,ts) VALUES(?,?,?,?)',s,d,k,now).run(),del=(s,d,k)=>q('DELETE FROM rel WHERE a=? AND b=? AND k=?',s,d,k).run();
  if(a==='add'){if(await R(t,me.uid,'block')||await R(me.uid,t,'block'))return J({e:'blocked'},403);if(await R(me.uid,t,'friend'))return J({ok:1});
   if(await R(t,me.uid,'req')){await del(t,me.uid,'req');await add(me.uid,t,'friend');await add(t,me.uid,'friend')}else await add(me.uid,t,'req')}
  else if(a==='cancel')await del(me.uid,t,'req');
  else if(a==='accept'){if(!await R(t,me.uid,'req'))return J({e:'none'},404);await del(t,me.uid,'req');await add(me.uid,t,'friend');await add(t,me.uid,'friend')}
  else if(a==='decline')await del(t,me.uid,'req');
  else if(a==='remove'){await del(me.uid,t,'friend');await del(t,me.uid,'friend')}
  else if(a==='block'){await add(me.uid,t,'block');await del(me.uid,t,'restrict');for(const k of['friend','req']){await del(me.uid,t,k);await del(t,me.uid,k)}}
  else if(a==='unblock')await del(me.uid,t,'block');
  else if(a==='restrict')await add(me.uid,t,'restrict');
  else if(a==='unrestrict')await del(me.uid,t,'restrict');
  else return J({e:'act'},400);
  return J({ok:1});}
 if(p==='/api/report'){const x=need();if(x)return x;const t=cut(b.uid,12).toUpperCase(),why=cut(b.why,500);
  if(!t||t===me.uid||why.length<8||!await q('SELECT 1 FROM users WHERE uid=?',t).first())return J({e:'data'},400);
  const cm=cut(b.cm,40);if(cm&&await q('SELECT 1 FROM reports WHERE rep=? AND cm=?',me.uid,cm).first())return J({ok:1,dup:1});
  const l=await q('SELECT MAX(ts) m FROM reports WHERE rep=?',me.uid).first();if(l&&l.m&&now-l.m<30000)return J({e:'tunggu'},429);
  await q('INSERT OR IGNORE INTO reports(rep,tgt,why,ctx,ts,cm) VALUES(?,?,?,?,?,?)',me.uid,t,why,cut(b.ctx,300),now,cm||null).run();return J({ok:1});}
 if(p==='/api/ban'){const x=need();if(x)return x;if(!adm(me.uid))return J({e:'no'},403);const t=cut(b.uid,12).toUpperCase();
  if(!t||t===OWNER||t===me.uid)return J({e:'data'},400);if(adm(t)&&me.uid!==OWNER)return J({e:'no'},403);
  await q('UPDATE users SET banned=? WHERE uid=?',b.v?1:0,t).run();return J({ok:1});}
 if(p==='/api/settings'){const x=need();if(x)return x;const v=[0,1,2].includes(+b.inv)?+b.inv:1;await q('UPDATE users SET inv=? WHERE uid=?',v,me.uid).run();return J({ok:1});}
 /* ---- grup ---- */
 const canInv=async t=>{const tu=await q('SELECT inv,banned FROM users WHERE uid=?',t).first();if(!tu||tu.banned)return 'tidak ditemukan';
  if(await q("SELECT 1 FROM rel WHERE k='block' AND ((a=?1 AND b=?2) OR (a=?2 AND b=?1))",me.uid,t).first())return 'tidak bisa diundang';
  if(tu.inv===0)return 'menutup undangan grup';
  if(tu.inv===2&&!await q("SELECT 1 FROM rel WHERE a=? AND b=? AND k='friend'",me.uid,t).first())return 'hanya menerima dari teman';return ''};
 const invite=async(gid,uids)=>{let sent=0;const skip=[];
  for(const t of[...new Set(uids.map(z=>cut(z,12).toUpperCase()))].slice(0,40)){if(!t||t===me.uid)continue;
   if(await q('SELECT 1 FROM gm WHERE gid=? AND uid=?',gid,t).first()){skip.push({uid:t,why:'sudah terdaftar'});continue}
   const why=await canInv(t);if(why){skip.push({uid:t,why});continue}
   await q("INSERT INTO gm(gid,uid,st,ts) VALUES(?,?,'inv',?)",gid,t,now).run();sent++}
  const nn=await nmap(skip.map(s=>s.uid));skip.forEach(s=>s.nama=nn[s.uid]||s.uid);return{sent,skip}};
 if(p==='/api/groups'){const x=need();if(x)return x;
  const ms=(await q('SELECT g.gid,g.nama,g.owner,m.st FROM gm m JOIN grp g ON g.gid=m.gid WHERE m.uid=? ORDER BY g.ts DESC LIMIT 60',me.uid).all()).results;
  const ids=ms.filter(m=>m.st==='ok').map(m=>m.gid),cnt={},last={};
  if(ids.length){const ph=ids.map(()=>'?').join(',');
   (await q("SELECT gid,COUNT(*) n FROM gm WHERE st='ok' AND gid IN("+ph+") GROUP BY gid",...ids).all()).results.forEach(r=>cnt[r.gid]=r.n);
   const lm=(await q('SELECT room,MAX(id) m FROM chat WHERE room IN('+ph+') GROUP BY room',...ids).all()).results;
   if(lm.length)(await q('SELECT room,txt FROM chat WHERE id IN('+lm.map(()=>'?').join(',')+')',...lm.map(r=>r.m)).all()).results.forEach(r=>last[r.room]=r.txt)}
  const nn=await nmap(ms.map(m=>m.owner));
  return J({inv:ms.filter(m=>m.st==='inv').map(m=>({gid:m.gid,nama:m.nama,owner:m.owner,ownerNama:nn[m.owner]||m.owner})),gr:ms.filter(m=>m.st==='ok').map(m=>({gid:m.gid,nama:m.nama,owner:m.owner,n:cnt[m.gid]||1,last:last[m.gid]||''})),set:{inv:me.inv==null?1:me.inv}});}
 if(p==='/api/group'&&req.method==='GET'){const x=need();if(x)return x;const g=cut(u.searchParams.get('gid'),12).toUpperCase();
  const gr=await q('SELECT * FROM grp WHERE gid=?',g).first(),mm=gr&&await q('SELECT st FROM gm WHERE gid=? AND uid=?',g,me.uid).first();if(!gr||!mm)return J({e:'404'},404);
  const rows=vr((await q('SELECT m.uid,u.nama,m.st,u.langganan vl,u.lstart vs,u.ldays vd FROM gm m LEFT JOIN users u ON u.uid=m.uid WHERE m.gid=? ORDER BY m.ts LIMIT 200',g).all()).results);
  return J({nama:gr.nama,owner:gr.owner,rows:me.uid===gr.owner?rows:rows.filter(r=>r.st==='ok')});}
 if(p==='/api/group'){const x=need();if(x)return x;const a=b.act,g=cut(b.gid,12).toUpperCase();
  if(a==='create'){const nama=cut(b.nama,30);if(nama.length<2||!Array.isArray(b.uids)||!b.uids.length)return J({e:'data'},400);
   if((await q('SELECT COUNT(*) n FROM grp WHERE owner=?',me.uid).first()).n>=15)return J({e:'limit'},429);
   const id=rnd('GRP-');await env.DB.batch([q('INSERT INTO grp(gid,nama,owner,ts) VALUES(?,?,?,?)',id,nama,me.uid,now),q("INSERT INTO gm(gid,uid,st,ts) VALUES(?,?,'ok',?)",id,me.uid,now)]);
   return J({ok:1,gid:id,...await invite(id,b.uids)});}
  const gr=await q('SELECT * FROM grp WHERE gid=?',g).first();if(!gr)return J({e:'404'},404);
  const mm=await q('SELECT st FROM gm WHERE gid=? AND uid=?',g,me.uid).first();
  if(a==='accept'){if(!mm||mm.st!=='inv')return J({e:'404'},404);await q("UPDATE gm SET st='ok',ts=? WHERE gid=? AND uid=?",now,g,me.uid).run();return J({ok:1})}
  if(a==='decline'){await q("DELETE FROM gm WHERE gid=? AND uid=? AND st='inv'",g,me.uid).run();return J({ok:1})}
  if(a==='leave'){if(gr.owner===me.uid)return J({e:'owner'},400);await q('DELETE FROM gm WHERE gid=? AND uid=?',g,me.uid).run();return J({ok:1})}
  if(gr.owner!==me.uid)return J({e:'no'},403);
  if(a==='disband'){await env.DB.batch([q('DELETE FROM chat WHERE room=?',g),q('DELETE FROM gm WHERE gid=?',g),q('DELETE FROM grp WHERE gid=?',g)]);return J({ok:1})}
  if(a==='invite')return J({ok:1,...await invite(g,Array.isArray(b.uids)?b.uids:[])});
  if(a==='kick'){const t=cut(b.uid,12).toUpperCase();if(t&&t!==me.uid)await q('DELETE FROM gm WHERE gid=? AND uid=?',g,t).run();return J({ok:1})}
  return J({e:'act'},400);}
 /* ---- chat ---- */
 const room=async r=>{r=cut(r,12).toUpperCase();if(r==='G')return 'g';if(!me)return null;
  if(r.startsWith('GRP-'))return await q("SELECT 1 FROM gm WHERE gid=? AND uid=? AND st='ok'",r,me.uid).first()?r:null;
  if(r===me.uid||!await q('SELECT 1 FROM users WHERE uid=?',r).first())return null;return [me.uid,r].sort().join('|')};
 if(p==='/api/chat'&&req.method==='GET'){const x=need();if(x)return x;const rm=await room(u.searchParams.get('room'));if(!rm)return J({e:'room'},404);
  const a=parseInt(u.searchParams.get('after'))||0,eb=parseInt(u.searchParams.get('eb'))||0;
  const rows=vr((await q('SELECT * FROM (SELECT c.id,c.uid,u.nama,c.txt,c.ts,c.cm,c.ed,u.langganan vl,u.lstart vs,u.ldays vd FROM chat c LEFT JOIN users u ON u.uid=c.uid WHERE c.room=? AND c.id>? ORDER BY c.id DESC LIMIT 60) ORDER BY id',rm,a).all()).results);
  const ed=eb>0?(await q('SELECT id,txt,ed FROM chat WHERE room=? AND edts>? ORDER BY edts LIMIT 30',rm,eb).all()).results:[];
  return J({rows,ed,et:now-2000});}
 if(p==='/api/chat'){const x=need();if(x)return x;const rm=await room(b.room),t=cut(b.txt,300),cm=cut(b.cm,40);if(!rm||!t)return J({e:'data'},400);
  if(cm&&await q('SELECT 1 FROM chat WHERE uid=? AND cm=?',me.uid,cm).first())return J({ok:1,dup:1});
  if(rm.includes('|')){const o=rm.split('|').find(z=>z!==me.uid);if(await q("SELECT 1 FROM rel WHERE k='block' AND ((a=?1 AND b=?2) OR (a=?2 AND b=?1))",me.uid,o).first())return J({e:'blocked'},403)}
  const l=await q('SELECT MAX(ts) m FROM chat WHERE uid=?',me.uid).first();if(l&&now-l.m<1500)return J({e:'tunggu'},429);
  await q('INSERT OR IGNORE INTO chat(room,uid,txt,ts,cm) VALUES(?,?,?,?,?)',rm,me.uid,t,now,cm||null).run();return J({ok:1});}
 if(p==='/api/threads'){const x=need();if(x)return x;
  const rs=(await q("SELECT room,MAX(id) m FROM chat WHERE room!='g' AND (room LIKE ? OR room LIKE ?) GROUP BY room ORDER BY m DESC LIMIT 30",me.uid+'|%','%|'+me.uid).all()).results;
  if(!rs.length)return J({rows:[]});
  const os=rs.map(r=>r.room.split('|').find(z=>z!==me.uid)),nn=await nmap(os),vv=await vm(os),lm={};
  const hid=new Set((await q("SELECT b FROM rel WHERE a=? AND k IN('block','restrict')",me.uid).all()).results.map(r=>r.b));
  (await q('SELECT id,txt FROM chat WHERE id IN('+rs.map(()=>'?').join(',')+')',...rs.map(r=>r.m)).all()).results.forEach(r=>lm[r.id]=r.txt);
  return J({rows:rs.map((r,i)=>({uid:os[i],nama:nn[os[i]]||os[i],v:vv[os[i]]||0,last:lm[r.m]||''})).filter(r=>!hid.has(r.uid))});}
 return J({e:'404'},404);
}};
const ADMIN=`<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin Arsip</title><style>
body{background:#0b0b0b;color:#eee;font:14px sans-serif;padding:12px}input,button{padding:7px 9px;border-radius:8px;border:1px solid #D4AF37;background:#141414;color:#D4AF37;font:inherit;font-size:13px}
button{cursor:pointer}button:hover{background:#2a2410}button.d{border-color:#e0627a;color:#ff8fa3}h2,h3{color:#D4AF37}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #333;padding:4px 6px;text-align:left;font-size:12px;vertical-align:top}th{background:#161616;position:sticky;top:0}
.w{margin-bottom:18px}.sc{overflow:auto;max-height:70vh}.f{color:#aaa}.a{color:#6fd98a;font-weight:bold}.x{color:#ff8fa3;font-weight:bold}.cp{margin-left:4px;padding:1px 6px;font-size:11px}.nm{max-width:260px;word-break:break-word}
#q{width:min(420px,100%);margin:10px 0}#wq{width:min(420px,100%);margin:6px 0}
details{border:1px solid #333;border-radius:8px;margin:6px 0;padding:6px 8px;background:#101010}summary{cursor:pointer;color:#D4AF37;font-weight:bold}
.mg{padding:3px 0;border-top:1px solid #222;font-size:12px;word-break:break-word}.mg b{color:#9ec8ff}.mg.t b{color:#ffd36b}.mg small{color:#777;margin-left:6px}.mg i{color:#ff8fa3;font-size:11px;margin-left:6px}
.wc button{margin:3px 4px 3px 0}</style></head><body><h2>Admin Arsip Dakwah</h2><input id=k type=password placeholder="ADMIN_KEY"> <button onclick="go()">Masuk</button><br>
<input id=q placeholder="Cari ID, nama, WA, ID perangkat, kota..."><div id=o></div>
<div class=w id=wt><h3>Pantau Obrolan Pengguna</h3><div class=f>Ketik ID atau nama pengguna, lalu lihat semua chat pribadi, grup, chat global, dan komentarnya beserta lawan bicara.</div>
<input id=wq placeholder="ID (ARS-XXXXXX) atau nama..."> <button onclick="wfind()">Cari</button><div id=wc class=wc></div><div id=wr></div></div><script>
const o=document.getElementById('o');let K='',Q='',NOW=Date.now(),tq=0;
async function go(a){K=K||document.getElementById('k').value;a=a||{};a.q=Q;const r=await fetch('/api/admin',{method:'POST',headers:{'content-type':'application/json','x-admin':K},body:JSON.stringify(a)});if(!r.ok){o.textContent='Kunci salah';K='';return}draw(await r.json())}
async function ap(a){if(!K)K=document.getElementById('k').value;const r=await fetch('/api/admin',{method:'POST',headers:{'content-type':'application/json','x-admin':K},body:JSON.stringify(a)});if(!r.ok)return null;return r.json()}
document.getElementById('q').oninput=function(){clearTimeout(tq);const v=this.value.trim();tq=setTimeout(function(){Q=v;if(K)go()},400)};
function cp(t,b){const ok=function(){const a=b.textContent;b.textContent='Tersalin';setTimeout(function(){b.textContent=a},1200)};function fb(){const x=document.createElement('textarea');x.value=t;document.body.appendChild(x);x.select();try{document.execCommand('copy');ok()}catch(e){}x.remove()}if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(ok,fb);else fb()}
function cpb(t){const s=document.createElement('span');s.appendChild(document.createTextNode(t==null||t===''?'-':t));if(t){const b=document.createElement('button');b.className='cp';b.textContent='Salin';b.onclick=function(){cp(String(t),b)};s.appendChild(b)}return s}
function bt(l,f,c){const b=document.createElement('button');b.textContent=l;if(c)b.className=c;b.onclick=f;return b}
function dt(v){return v?new Date(v).toLocaleString('id-ID'):''}
function age(t){if(!t)return'';const b=new Date(t),n=new Date(NOW);let a=n.getFullYear()-b.getFullYear();const m=n.getMonth()-b.getMonth();if(m<0||(m===0&&n.getDate()<b.getDate()))a--;return isNaN(a)?'':a+' th'}
function r2(x){return typeof x==='number'?Math.round(x*100)/100:x}
function sub(u){const D=864e5;if(!u.langganan)return{s:u.ldays>0?'Free (habis/dicabut)':'Free',beli:r2(u.ldays||0),sisa:0,jalan:u.lstart?Math.floor((NOW-u.lstart)/D):0,c:'f'};
if(!u.lstart)return{s:'Aktif (manual)',beli:'-',sisa:'-',jalan:'-',c:'a'};const j=Math.floor((NOW-u.lstart)/D),sisa=Math.ceil((u.lstart+u.ldays*D-NOW)/D);
return sisa>0?{s:'Aktif',beli:r2(u.ldays),sisa:sisa,jalan:j,c:'a'}:{s:'Kedaluwarsa',beli:r2(u.ldays),sisa:0,jalan:j,c:'x'}}
function tb(t,cols,rows){const d=document.createElement('div');d.className='w';const h=document.createElement('h3');h.textContent=t+' ('+rows.length+')';d.appendChild(h);const w=document.createElement('div');w.className='sc';const T=document.createElement('table'),hr=T.insertRow();
cols.forEach(function(c){const x=document.createElement('th');x.textContent=c[0];hr.appendChild(x)});
rows.forEach(function(r){const tr=T.insertRow();cols.forEach(function(c){const td=tr.insertCell(),v=c[1](r);if(v instanceof Node)td.appendChild(v);else td.textContent=v==null?'':v})});w.appendChild(T);d.appendChild(w);o.appendChild(d)}
function who(n,u){const s=document.createElement('span');s.className='nm';s.appendChild(document.createTextNode((n||'?')+' '));s.appendChild(cpb(u));return s}
function draw(j){NOW=j.now||Date.now();o.textContent='';
tb('Statistik',Object.keys(j.st).map(function(k){return[k,function(r){return r[k]}]}),[j.st]);
tb('Pengguna'+(Q?' (hasil cari)':''),[
['ID Komunitas',function(u){return cpb(u.uid)}],['Nama',function(u){return u.nama}],['Tgl lahir',function(u){return u.tgl||''}],['Umur',function(u){return age(u.tgl)}],['ID Perangkat',function(u){return cpb(u.dev)}],['WhatsApp',function(u){return cpb(u.wa)}],['Kota',function(u){return u.kota}],
['Langganan',function(u){const s=sub(u),e=document.createElement('span');e.className=s.c;e.textContent=s.s;return e}],
['Beli (hari)',function(u){return sub(u).beli}],['Sisa (hari)',function(u){return sub(u).sisa}],['Berjalan (hari)',function(u){return sub(u).jalan}],
['Banned',function(u){return u.banned?'YA':''}],['Terakhir aktif',function(u){return dt(u.seen)}],['Daftar',function(u){return dt(u.created)}],
['Aksi',function(u){const d=document.createElement('div');d.appendChild(bt(u.banned?'Buka banned':'Banned',function(){go({act:'ban',uid:u.uid,v:u.banned?0:1})},u.banned?'':'d'));d.appendChild(bt('Pantau obrolan',function(){document.getElementById('wq').value=u.uid;wfind();document.getElementById('wt').scrollIntoView()}));
const n=document.createElement('input');n.type='number';n.value=30;n.min=1;n.style.width='64px';d.appendChild(document.createElement('br'));d.appendChild(n);d.appendChild(bt('+ Hari',function(){go({act:'lang',uid:u.uid,days:+n.value})}));
if(u.langganan)d.appendChild(bt('Cabut',function(){if(confirm('Cabut langganan '+u.nama+'?'))go({act:'lcab',uid:u.uid})},'d'));return d}]],j.users);
tb('Laporan',[['Waktu',function(r){return dt(r.ts)}],['Pelapor',function(r){return who(r.rn,r.rep)}],['Terlapor',function(r){return who(r.tn,r.tgt)}],['Alasan',function(r){return r.why}],['Pesan',function(r){return r.ctx}],['Status',function(r){return r.st?'selesai':'baru'}],
['Aksi',function(r){const d=document.createElement('div');d.appendChild(bt(r.tb?'Buka banned':'Banned terlapor',function(){go({act:'ban',uid:r.tgt,v:r.tb?0:1})},r.tb?'':'d'));d.appendChild(bt(r.st?'Buka lagi':'Selesai',function(){go({act:'rdone',id:r.id,v:r.st?0:1})}));return d}]],j.reports);
tb('Riwayat edit (teks asli tetap tersimpan)',[['Waktu edit',function(r){return dt(r.ts)}],['Pengguna',function(r){return who(r.nama,r.uid)}],['Jenis',function(r){return r.k==='c'?'komentar':'chat'}],['Teks asli',function(r){return r.old}],['Teks sekarang',function(r){return r.now}],
['Aksi',function(r){return bt('Banned',function(){if(confirm('Banned '+(r.nama||r.uid)+'?'))go({act:'ban',uid:r.uid,v:1})},'d')}]],j.edits);
tb('Komentar',[['id',function(r){return r.id}],['nama',function(r){return r.nama}],['cid',function(r){return r.cid}],['txt',function(r){return r.txt}],['ts',function(r){return dt(r.ts)}],['aksi',function(r){return bt('sembunyikan',function(){go({act:'hide',id:r.id})})}]],j.comments);
tb('Masukan',[['nama',function(r){return r.nama}],['jenis',function(r){return r.jenis}],['txt',function(r){return r.txt}],['info',function(r){return r.info}],['ts',function(r){return dt(r.ts)}]],j.feedback)}
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function msgs(box,list,tid){box.textContent='';if(!list.length){box.appendChild(el('div','f','(kosong)'));return}
list.forEach(function(m){const d=el('div','mg'+(m.uid===tid?' t':''));d.appendChild(el('b','',m.nama||m.uid));d.appendChild(el('small','',m.uid+' | '+dt(m.ts)));if(m.ed)d.appendChild(el('i','','diedit'));d.appendChild(document.createElement('br'));d.appendChild(document.createTextNode(m.txt));box.appendChild(d)})}
function lazy(det,list,tid){const box=el('div');det.appendChild(box);let done=false;det.addEventListener('toggle',function(){if(det.open&&!done){done=true;msgs(box,list,tid)}})}
async function wfind(){const w=document.getElementById('wc'),v=document.getElementById('wq').value.trim();w.textContent='';if(v.length<2){w.textContent='Isi minimal 2 huruf';return}
const j=await ap({act:'watchfind',wq:v});if(!j){w.textContent='Kunci salah / gagal';return}NOW=j.now||NOW;if(!j.cand.length){w.textContent='Tidak ditemukan';return}
if(j.cand.length===1){wshow(j.cand[0].uid);return}
j.cand.forEach(function(u){w.appendChild(bt(u.nama+' ('+u.uid+') '+(u.tgl||'')+' '+age(u.tgl)+(u.banned?' [BANNED]':''),function(){wshow(u.uid)}))})}
async function wshow(uid){const r=document.getElementById('wr');r.textContent='Memuat...';const j=await ap({act:'watch',uid:uid});if(!j){r.textContent='Gagal memuat';return}NOW=j.now||NOW;r.textContent='';const u=j.user;
const h=el('div','w');h.appendChild(el('h3','',u.nama+' ('+u.uid+')'));
h.appendChild(el('div','',(u.gender==='P'?'Perempuan':'Laki-laki')+' | Lahir '+(u.tgl||'-')+' | Umur '+age(u.tgl)+' | Kota '+(u.kota||'-')+' | WA '+(u.wa||'-')+' | Daftar '+dt(u.created)+' | Terakhir aktif '+dt(u.seen)));
h.appendChild(bt(u.banned?'Buka banned '+u.nama:'BANNED '+u.nama,async function(){if(!u.banned&&!confirm('Banned '+u.nama+'?'))return;await ap({act:'ban',uid:u.uid,v:u.banned?0:1,quiet:1});wshow(u.uid)},u.banned?'':'d'));
if(u.banned)h.appendChild(el('span','x',' AKUN SEDANG DIBANNED'));r.appendChild(h);
const pe=el('div','w');pe.appendChild(el('h3','','Chat pribadi ('+j.personal.length+')'));
j.personal.forEach(function(p){const d=el('details');const s=el('summary','',(p.other.nama||p.other.uid)+' ('+p.other.uid+') - '+p.n+' pesan'+(p.other.banned?' [lawan BANNED]':''));d.appendChild(s);
const a=el('div');a.appendChild(bt(p.other.banned?'Buka banned lawan':'Banned lawan bicara',async function(){if(!p.other.banned&&!confirm('Banned '+p.other.nama+'?'))return;await ap({act:'ban',uid:p.other.uid,v:p.other.banned?0:1,quiet:1});wshow(u.uid)},p.other.banned?'':'d'));
a.appendChild(bt('Pantau '+(p.other.nama||p.other.uid),function(){document.getElementById('wq').value=p.other.uid;wshow(p.other.uid)}));d.appendChild(a);lazy(d,p.msgs,u.uid);pe.appendChild(d)});r.appendChild(pe);
const ge=el('div','w');ge.appendChild(el('h3','','Grup ('+j.groups.length+')'));
j.groups.forEach(function(g){const d=el('details');d.appendChild(el('summary','',g.nama+' ('+g.gid+') - '+(g.mine?'DIBUAT user ini':'dibuat oleh '+g.ownerNama+' ('+g.owner+')')+' - status '+g.st));
d.appendChild(el('div','f','Anggota: '+g.members.map(function(m){return m.nama+' ('+m.uid+(m.st==='ok'?'':', '+m.st)+')'}).join(', ')));lazy(d,g.msgs,u.uid);ge.appendChild(d)});r.appendChild(ge);
const gl=el('details');gl.appendChild(el('summary','','Chat global oleh user ini ('+j.global.length+')'));lazy(gl,j.global.map(function(m){return{id:m.id,uid:u.uid,nama:u.nama,txt:m.txt,ts:m.ts,ed:m.ed}}),u.uid);r.appendChild(gl);
const cm=el('details');cm.appendChild(el('summary','','Komentar oleh user ini ('+j.comments.length+')'));lazy(cm,j.comments.map(function(m){return{id:0,uid:u.uid,nama:u.nama+' @ '+m.cid+(m.hidden?' (disembunyikan)':''),txt:m.txt,ts:m.ts,ed:0}}),u.uid);r.appendChild(cm)}
</script></body></html>`;

const DUPJS=`
async function dupCek(){const b=document.getElementById('dupbox');b.textContent='Memeriksa duplikat...';const j=await ap({act:'dupscan'});if(!j){b.textContent='Kunci salah / gagal';return}b.textContent='';
const h=el('div','w');h.appendChild(el('h3','','Akun ganda ('+j.groups.length+' kelompok)'));
if(!j.groups.length){h.appendChild(el('div','f','Tidak ada akun ganda. Semua aman.'));b.appendChild(h);return}
h.appendChild(el('div','f','Ganda = perangkat/browser sama DAN nomor WhatsApp sama (atau nama + tanggal lahir sama). Yang tertua dipertahankan. Akun VIP tidak dihapus otomatis.'));
const all=[];
j.groups.forEach(function(g){const d=el('details');d.open=true;d.appendChild(el('summary','','Dipertahankan: '+g.keep.nama+' ('+g.keep.uid+') - daftar '+dt(g.keep.created)));
 g.dups.forEach(function(u){if(!u.vip)all.push(u.uid);const m=el('div','mg');m.appendChild(el('b','',u.nama));m.appendChild(el('small','',u.uid+' | WA '+(u.wa||'-')+' | perangkat '+(u.dev||'-')+' | daftar '+dt(u.created)+(u.vip?' | VIP (tidak dihapus otomatis)':'')));
  if(!u.vip){m.appendChild(document.createElement('br'));m.appendChild(bt('Hapus akun ini',async function(){if(!confirm('Hapus akun ganda '+u.nama+' ('+u.uid+') beserta datanya? OK = ya, hapus. Batal = tidak.'))return;const r=await ap({act:'dupclean',uids:[u.uid]});alert(r?('Dihapus: '+r.del+', dilewati: '+r.skip):'Gagal');dupCek()},'d'))}d.appendChild(m)});
 h.appendChild(d)});
if(all.length)h.appendChild(bt('Hapus SEMUA duplikat ('+all.length+')',async function(){if(!confirm('Hapus '+all.length+' akun ganda (yang tertua tetap)? OK = ya, hapus. Batal = tidak.'))return;const r=await ap({act:'dupclean',uids:all});alert(r?('Dihapus: '+r.del+', dilewati: '+r.skip):'Gagal');dupCek()},'d'));
b.appendChild(h)}
`;
/* ===== TAMBAHAN v1.2.2: foto profil + bio, hak unlimited owner/admin, owner anti-banned ===== */
let siap2=false;
const MAIN={async fetch(req,env){
 if(req.method==='OPTIONS')return BASE.fetch(req,env);
 const u=new URL(req.url),p=u.pathname,now=Date.now(),q=(s,...a)=>env.DB.prepare(s).bind(...a);
 const ADM=[OWNER,...String(env.ADMINS||'').toUpperCase().split(',').map(s=>s.trim()).filter(Boolean)];
 if(!siap2){await BASE.fetch(new Request(u.origin+'/api/usercount'),env);
  await q('CREATE TABLE IF NOT EXISTS prof(uid TEXT PRIMARY KEY,foto TEXT,bio TEXT,ts INTEGER)').run();
  await q('UPDATE users SET banned=0 WHERE uid=?',OWNER).run();siap2=true}
 /* unlimited: VIP, kurma, EXP (hanya akun owner/admin) */
 if(['/api/me','/api/vip','/api/kurma','/api/gift'].includes(p))for(const a of ADM){
  await q('UPDATE users SET kurma=999999,exp=MAX(COALESCE(exp,0),50500),lvrw=100 WHERE uid=? AND COALESCE(kurma,0)<900000',a).run();
  await q('UPDATE users SET langganan=1,lstart=?,ldays=36500 WHERE uid=? AND (langganan=0 OR lstart=0 OR lstart+(ldays-30000)*864e5<?)',now,a,now).run()}
 if(p==='/api/profile'){
  const fp=req.headers.get('x-fp')||'',tk=req.headers.get('x-tk')||'';
  const me=fp&&tk?await q('SELECT uid,banned FROM users WHERE auth=?',await sha(fp+'|'+tk)).first():null;
  if(!me)return J({e:'login'},401);if(me.banned)return J({e:'banned'},403);
  const jeda=14*DAY;
  if(req.method==='GET'){const t=cut(u.searchParams.get('uid'),12).toUpperCase();
   const r=await q('SELECT foto,bio,ts FROM prof WHERE uid=?',t).first()||{};
   return J({ok:1,foto:r.foto||'',bio:r.bio||'',next:t===me.uid&&r.ts?r.ts+jeda:0})}
  let b={};try{b=await req.json()}catch{}
  const old=await q('SELECT foto,ts FROM prof WHERE uid=?',me.uid).first();
  if(old&&now-old.ts<jeda)return J({e:'tunggu',next:old.ts+jeda},429);
  const f=String(b.foto||'');
  if(f&&(f.length>60000||!/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(f)))return J({e:'data'},400);
  /* satu baris per pengguna: foto lama otomatis tertimpa/terhapus */
  await q('INSERT INTO prof(uid,foto,bio,ts) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET foto=excluded.foto,bio=excluded.bio,ts=excluded.ts',me.uid,f||(old&&old.foto)||'',cut(b.bio,150),now).run();
  return J({ok:1,next:now+jeda})}
 if(p==='/api/admin'&&req.method==='POST'){let b={};try{b=await req.clone().json()}catch{}
  if(b.act==='ban'&&b.v&&String(b.uid).toUpperCase()===OWNER)return J({e:'owner'},400)}
 const res=await BASE.fetch(req,env);
 if(p==='/admin'){let h=await res.text();
  h=h.replace("d.appendChild(bt(u.banned?'Buka banned':'Banned',","if(u.uid!=='"+OWNER+"')d.appendChild(bt(u.banned?'Buka banned':'Banned',")
   .replace('<div id=o></div>','<button onclick="go()">Muat ulang data</button> <button onclick="dupCek()">Cek &amp; hapus akun ganda</button><div id=dupbox></div><div id=o></div>')
   .replace('</script></body></html>',DUPJS+'</script></body></html>');
  return new Response(h,{headers:{'content-type':'text/html;charset=utf-8'}})}
 return res;
}};
export default{async fetch(req,env){try{return await MAIN.fetch(req,env)}catch(e){return J({e:'busy'},503)}}};
