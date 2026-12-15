/* worker-arsip-users.js v1.2.6 - Arsip Dakwah: akun sidik-perangkat, like, komentar, masukan, chat, pertemanan, laporan, grup, edit berjejak, langganan.
   D1 binding: DB | secret: ADMIN_KEY | opsional (variabel biasa): ADMINS="ARS-XXXXXX,ARS-YYYYYY" (urutan HARUS sama dengan ADMIN_LIST di Arsip_v*.html)
   v1.2.6: (1) chat yang dihapus admin kini benar-benar hilang juga di arsip: /api/chat membalas daftar "gone" (id yang sudah tidak ada di database) sehingga cache & tampilan pengguna ikut bersih. (2) Panel: hapus pengguna PERMANEN beserta seluruh datanya, hapus komentar permanen, kotak statistik Chat spam & Komentar spam,
           tab Alat > Verifikasi data (jumlah anggota/chat/komentar + deteksi & pembersihan data yatim), statistik & pemindaian spam di-cache 15-30 detik (jauh lebih cepat) dan dihitung dalam satu pass. (3) Banned profesional: akun banned ditolak di semua jalur, tidak bisa daftar ulang dengan perangkat/WA yang sama, tidak bisa pulihkan akun.
   v1.2.5: info perangkat & lokasi untuk keamanan akun/darurat: /api/sync menyimpan model HP (diterjemahkan ke nama pasar di panel), platform, resolusi layar, baterai, serta lokasi dari IP (kota/provinsi/negara/ISP) otomatis tanpa izin;
           /api/gps menyimpan titik koordinat HANYA jika pengguna mengizinkan akses lokasi di app. Panel admin: tombol "Info" per pengguna menampilkan semua itu + salin + buka di peta; data tersimpan walau pengguna offline, data IP diperbarui tiap buka app.
*/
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
const SCHEMA4=[['users','devm','TEXT'],['users','devp','TEXT'],['users','devs','TEXT'],['users','batt','INTEGER'],['users','battch','INTEGER DEFAULT 0'],
['users','ipc','TEXT'],['users','ipr','TEXT'],['users','ipct','TEXT'],['users','ipisp','TEXT'],['users','iplat','REAL'],['users','iplon','REAL'],['users','infots','INTEGER DEFAULT 0'],
['users','gpslat','REAL'],['users','gpslon','REAL'],['users','gpsacc','REAL'],['users','gpsts','INTEGER DEFAULT 0'],['users','gpsok','INTEGER DEFAULT 0']];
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
/* v1.2.4: pendeteksi spam (huruf/karakter berulang, teks sama berulang, kiriman beruntun, tautan). Akun admin dilewati. */
const WVER='1.2.6';
/* v1.2.6: cache ringan per-isolate untuk statistik/pindai spam (dibuang otomatis saat admin mengubah data) */
const CH={};const cg=async(k,ttl,fresh,fn)=>{const e=CH[k],t=Date.now();if(!fresh&&e&&t-e.t<ttl)return e.v;const v=await fn();CH[k]={t,v};return v};
const cclr=()=>{for(const k in CH)delete CH[k]};
const spamTxt=t=>{const s=String(t||'').trim().toLowerCase();if(s.length<3)return '';const a=[...s],n=a.length,u=new Set(a).size;let run=1,mx=1;
 for(let i=1;i<n;i++){run=a[i]===a[i-1]?run+1:1;if(run>mx)mx=run}
 if(u===1)return 'huruf sama berulang';if(mx>=5)return 'karakter berulang '+mx+'x';if(n>=8&&u/n<=0.2)return 'pola berulang';
 if(/(https?:\/\/|www\.|wa\.me|t\.me\/|bit\.ly)/.test(s))return 'tautan';return ''};
const spamMark=(rows,skip)=>{const cnt={},by={},nk=r=>r.uid+'|'+String(r.txt||'').trim().toLowerCase();
 rows.forEach(r=>{r.sp='';if(skip(r.uid))return;r.sp=spamTxt(r.txt);cnt[nk(r)]=(cnt[nk(r)]||0)+1;(by[r.uid]=by[r.uid]||[]).push(r)});
 rows.forEach(r=>{if(!r.sp&&!skip(r.uid)){const c=cnt[nk(r)];if(c>=3)r.sp='teks sama '+c+'x'}});
 Object.values(by).forEach(l=>{l.sort((x,y)=>x.ts-y.ts);let i=0;for(let j=0;j<l.length;j++){while(l[j].ts-l[i].ts>6e4)i++;if(j-i+1>=6)for(let k=i;k<=j;k++)if(!l[k].sp)l[k].sp='kirim beruntun'}});return rows};
const BASE={async fetch(req,env){
 if(req.method==='OPTIONS')return new Response(null,{headers:CORS});
 if(!ready){await env.DB.batch(SCHEMA.map(s=>env.DB.prepare(s)));for(const [t,c,d] of ALTERS)try{await env.DB.prepare('ALTER TABLE '+t+' ADD COLUMN '+c+' '+d).run()}catch{}await env.DB.batch(SCHEMA2.map(s=>env.DB.prepare(s)));try{await env.DB.prepare('ALTER TABLE reports ADD COLUMN cm TEXT').run()}catch{}await env.DB.batch(SCHEMA3.map(s=>env.DB.prepare(s)));for(const [t,c,d] of SCHEMA4)try{await env.DB.prepare('ALTER TABLE '+t+' ADD COLUMN '+c+' '+d).run()}catch{}ready=true}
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
 /* v1.2.6: hapus akun PERMANEN beserta seluruh datanya (dipakai hapus ganda & hapus pengguna) */
 const purgeUser=async t=>{const gs=(await q('SELECT gid FROM grp WHERE owner=?',t).all()).results.map(r=>r.gid);
  const st=['DELETE FROM likes WHERE uid=?1','DELETE FROM comments WHERE uid=?1','DELETE FROM chat WHERE uid=?1','DELETE FROM feedback WHERE uid=?1','DELETE FROM reports WHERE rep=?1 OR tgt=?1','DELETE FROM edits WHERE uid=?1',
   'DELETE FROM rel WHERE a=?1 OR b=?1','DELETE FROM gm WHERE uid=?1','DELETE FROM prof WHERE uid=?1','DELETE FROM vlog WHERE uid=?1','DELETE FROM gift WHERE fr=?1 OR too=?1','DELETE FROM kd WHERE uid=?1','DELETE FROM kx WHERE uid=?1','DELETE FROM regk WHERE uid=?1'].map(x=>q(x,t));
  st.push(env.DB.prepare("DELETE FROM chat WHERE room LIKE ?1 OR room LIKE ?2").bind(t+'|%','%|'+t));
  gs.forEach(g=>{st.push(q('DELETE FROM chat WHERE room=?',g),q('DELETE FROM gm WHERE gid=?',g),q('DELETE FROM grp WHERE gid=?',g))});
  st.push(q('DELETE FROM users WHERE uid=?',t));await env.DB.batch(st);cclr()};
 if(p==='/admin')return new Response(ADMIN,{headers:{'content-type':'text/html;charset=utf-8'}});
 if(p==='/api/usercount')return J({n:(await q('SELECT COUNT(*) n FROM users').first()).n});
 let b={};if(req.method==='POST'){try{b=await req.json()}catch{}}
 if(p==='/api/admin'){
  if(!env.ADMIN_KEY||req.headers.get('x-admin')!==env.ADMIN_KEY)return J({e:'no'},403);
  if(!['page','stats','spamscan','watch','watchfind','dupscan','verify'].includes(b.act))cclr();
  /* ---- pantau obrolan pengguna (khusus ADMIN_KEY) ---- */
  if(b.act==='watchfind'){const k=cut(b.wq,40),lk='%'+k+'%';
   return J({now,cand:(await q('SELECT uid,nama,tgl,gender,kota,wa,banned,seen FROM users WHERE uid=?1 OR uid LIKE ?2 OR nama LIKE ?2 ORDER BY seen DESC LIMIT 12',k.toUpperCase(),lk).all()).results});}
  if(b.act==='watch'){const t=cut(b.uid,12).toUpperCase();
   const tu=await q('SELECT uid,nama,tgl,gender,kota,wa,dev,banned,langganan,lstart,ldays,created,seen,devm,devp,devs,batt,battch,ipc,ipr,ipct,ipisp,iplat,iplon,infots,gpslat,gpslon,gpsacc,gpsts,gpsok FROM users WHERE uid=?',t).first();if(!tu)return J({e:'404'},404);
   const pr=(await q("SELECT room,MAX(id) m,COUNT(*) n FROM chat WHERE room!='g' AND (room LIKE ?1 OR room LIKE ?2) GROUP BY room ORDER BY m DESC LIMIT 25",t+'|%','%|'+t).all()).results;
   const gs=(await q("SELECT g.gid,g.nama,g.owner,m.st FROM gm m JOIN grp g ON g.gid=m.gid WHERE m.uid=? ORDER BY g.ts DESC LIMIT 20",t).all()).results;
   const qs=pr.map(r=>q('SELECT id,uid,txt,ts,ed FROM chat WHERE room=? ORDER BY id DESC LIMIT 150',r.room)).concat(gs.map(g=>q('SELECT id,uid,txt,ts,ed FROM chat WHERE room=? ORDER BY id DESC LIMIT 150',g.gid)));
   const res=qs.length?await env.DB.batch(qs):[];
   const mem=gs.length?(await q('SELECT gid,uid,st FROM gm WHERE gid IN('+gs.map(()=>'?').join(',')+') ORDER BY ts LIMIT 400',...gs.map(g=>g.gid)).all()).results:[];
   const glob=(await q("SELECT id,txt,ts,ed FROM chat WHERE room='g' AND uid=? ORDER BY id DESC LIMIT 300",t).all()).results.reverse();
   const cms=(await q('SELECT cid,txt,ts,hidden FROM comments WHERE uid=? ORDER BY id DESC LIMIT 300',t).all()).results;
   const ids=[t];pr.forEach(r=>r.room.split('|').forEach(z=>ids.push(z)));gs.forEach(g=>ids.push(g.owner));mem.forEach(m=>ids.push(m.uid));res.forEach(x=>x.results.forEach(m=>ids.push(m.uid)));
   const nn=await nmap(ids),bn={};
   const others=[...new Set(pr.map(r=>r.room.split('|').find(z=>z!==t)).filter(Boolean))];
   if(others.length)(await q('SELECT uid,banned FROM users WHERE uid IN('+others.map(()=>'?').join(',')+')',...others).all()).results.forEach(r=>bn[r.uid]=r.banned);
   const fx=a=>a.slice().reverse().map(m=>({id:m.id,uid:m.uid,nama:nn[m.uid]||m.uid,txt:m.txt,ts:m.ts,ed:m.ed||0}));
   return J({now,user:tu,
    personal:pr.map((r,i)=>{const o=r.room.split('|').find(z=>z!==t)||'';return{room:r.room,n:r.n,other:{uid:o,nama:nn[o]||o,banned:bn[o]||0},msgs:fx(res[i].results)}}),
    groups:gs.map((g,i)=>({gid:g.gid,nama:g.nama,owner:g.owner,ownerNama:nn[g.owner]||g.owner,mine:g.owner===t?1:0,st:g.st,members:mem.filter(m=>m.gid===g.gid).map(m=>({uid:m.uid,nama:nn[m.uid]||m.uid,st:m.st})),msgs:fx(res[pr.length+i].results)})),
    global:glob,comments:cms});}
  /* ---- v1.2.6: hapus pengguna permanen ---- */
  if(b.act==='userdel'){const t=cut(b.uid,12).toUpperCase();if(!t||adm(t))return J({e:'owner'},400);
   if(!await q('SELECT 1 FROM users WHERE uid=?',t).first())return J({e:'404'},404);await purgeUser(t);return J({ok:1,now})}
  /* ---- v1.2.6: verifikasi data panel = arsip + pembersihan data yatim ---- */
  if(b.act==='verify'){
   const U="NOT IN (SELECT uid FROM users)",CK=[
    ['Chat milik akun yang sudah dihapus',"FROM chat WHERE uid "+U],
    ['Komentar milik akun yang sudah dihapus',"FROM comments WHERE uid "+U],
    ['Like milik akun yang sudah dihapus',"FROM likes WHERE uid "+U],
    ['Masukan milik akun yang sudah dihapus',"FROM feedback WHERE uid "+U],
    ['Anggota grup tanpa akun',"FROM gm WHERE uid "+U],
    ['Anggota grup tanpa grup',"FROM gm WHERE gid NOT IN (SELECT gid FROM grp)"],
    ['Chat grup tanpa grup',"FROM chat WHERE room LIKE 'GRP-%' AND room NOT IN (SELECT gid FROM grp)"],
    ['Chat pribadi dengan akun yang sudah dihapus',"FROM chat WHERE instr(room,'|')>0 AND (substr(room,1,instr(room,'|')-1) "+U+" OR substr(room,instr(room,'|')+1) "+U+")"],
    ['Riwayat edit tanpa pesan asli',"FROM edits WHERE (k='c' AND ref NOT IN (SELECT id FROM comments)) OR (k='m' AND ref NOT IN (SELECT id FROM chat))"],
    ['Pertemanan/blokir tanpa akun',"FROM rel WHERE a "+U+" OR b "+U],
    ['Laporan tanpa akun',"FROM reports WHERE rep "+U+" OR tgt "+U],
    ['Foto profil tanpa akun',"FROM prof WHERE uid "+U]];
   const cnt=async()=>{const r=await env.DB.batch(CK.map(c=>env.DB.prepare('SELECT COUNT(*) n '+c[1])));return r.map(x=>x.results[0].n)};
   let ns=await cnt(),fixed=0;
   if(b.fix&&ns.some(n=>n>0)){await env.DB.batch(CK.filter((c,i)=>ns[i]>0).map(c=>env.DB.prepare('DELETE '+c[1])));fixed=ns.reduce((a,n)=>a+n,0);ns=await cnt();cclr()}
   const t=await q("SELECT (SELECT COUNT(*) FROM users) users,(SELECT COUNT(DISTINCT uid) FROM users) uu,(SELECT COUNT(*) FROM chat) chat,(SELECT COUNT(*) FROM comments WHERE hidden=0) komentar,(SELECT COUNT(*) FROM comments WHERE hidden=1) ksembunyi").first();
   const c2=await q("SELECT SUM(room='g') g,SUM(room LIKE 'GRP-%') gr,SUM(instr(room,'|')>0) p FROM chat").first();
   t.chat_g=c2.g||0;t.chat_grp=c2.gr||0;t.chat_p=c2.p||0;
   return J({now,tot:t,uc:t.uu,sumok:t.chat===t.chat_g+t.chat_grp+t.chat_p,fixed,checks:CK.map((c,i)=>({k:c[0],n:ns[i]}))})}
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
   for(const t of want){await purgeUser(t);del++}
   return J({ok:1,del,skip:(Array.isArray(b.uids)?b.uids.length:0)-del})}
  /* ---- v1.2.4: API panel admin berhalaman (tanpa batas 100 baris, semua tabel termasuk CHAT, deteksi spam) ---- */
  if(b.act==='stats'){
   const r=await cg('stats',15000,b.fresh,async()=>{
    const [r,c]=await Promise.all([q("SELECT (SELECT COUNT(*) FROM users) total,(SELECT COUNT(*) FROM users WHERE seen>?1) aktif5m,(SELECT COUNT(*) FROM users WHERE seen>?2) aktif7h,(SELECT COUNT(*) FROM users WHERE langganan=1) langganan,(SELECT COUNT(*) FROM users WHERE banned=1) banned,(SELECT COUNT(*) FROM likes) lks,(SELECT COUNT(*) FROM comments WHERE hidden=0) komentar,(SELECT COUNT(*) FROM comments WHERE hidden=1) ksembunyi,(SELECT COUNT(*) FROM feedback) masukan,(SELECT COUNT(*) FROM reports WHERE st=0) laporan_baru,(SELECT COUNT(*) FROM grp) grup,(SELECT COUNT(*) FROM edits) edits",now-3e5,now-6048e5).first(),
     q("SELECT COUNT(*) n,SUM(room='g') g,SUM(room LIKE 'GRP-%') gr,SUM(instr(room,'|')>0) p FROM chat").first()]);
    r.chat=c.n||0;r.chat_g=c.g||0;r.chat_grp=c.gr||0;r.chat_p=c.p||0;return r});
   const sp=CH.spam?CH.spam.v:null;
   return J({now,st:{...r,spam_c:sp?sp.tc:null,spam_m:sp?sp.tm:null}})}
  if(b.act==='page'){
   const t=String(b.t||''),lim=Math.max(10,Math.min(200,parseInt(b.lim)||50)),kw=cut(b.q,40),lk='%'+kw+'%',f=cut(b.f,6),cs=[],ps=[];
   if(t==='users'){
    const cols='uid,nama,tgl,gender,hobi,kota,wa,dev,manhaj,langganan,lstart,ldays,banned,created,seen,devm,devp,devs,batt,battch,ipc,ipr,ipct,ipisp,iplat,iplon,infots,gpslat,gpslon,gpsacc,gpsts,gpsok';
    if(kw){cs.push('(uid LIKE ? OR nama LIKE ? OR wa LIKE ? OR dev LIKE ? OR kota LIKE ?)');for(let i=0;i<5;i++)ps.push(lk)}
    if(f==='on'){cs.push('seen>?');ps.push(now-3e5)}else if(f==='vip')cs.push('langganan=1');else if(f==='ban')cs.push('banned=1');
    const cu=b.cur&&typeof b.cur==='object'?b.cur:null,c2=cs.slice(),p2=ps.slice();
    if(cu){c2.push('(COALESCE(seen,0)<? OR (COALESCE(seen,0)=? AND uid<?))');p2.push(+cu.s||0,+cu.s||0,String(cu.u||''))}
    const rows=(await q('SELECT '+cols+' FROM users'+(c2.length?' WHERE '+c2.join(' AND '):'')+' ORDER BY COALESCE(seen,0) DESC,uid DESC LIMIT '+(lim+1),...p2).all()).results;
    const more=rows.length>lim;if(more)rows.length=lim;
    const tot=cu?null:(await q('SELECT COUNT(*) n FROM users'+(cs.length?' WHERE '+cs.join(' AND '):''),...ps).first()).n,l=rows[rows.length-1];
    return J({now,rows,more,cur:l?{s:l.seen||0,u:l.uid}:null,tot})}
   const TT={
    comments:{sel:'c.id,c.cid,c.uid,u.nama,u.banned ub,c.txt,c.ts,c.hidden,c.ed',fr:'comments c LEFT JOIN users u ON u.uid=c.uid',id:'c.id',s:['c.txt','c.cid','c.uid','u.nama'],sp:1},
    chat:{sel:'c.id,c.room,c.uid,u.nama,u.banned ub,c.txt,c.ts,c.ed',fr:'chat c LEFT JOIN users u ON u.uid=c.uid',id:'c.id',s:['c.txt','c.room','c.uid','u.nama'],sp:1},
    feedback:{sel:'f.id,f.uid,u.nama,u.banned ub,f.jenis,f.txt,f.info,f.ts',fr:'feedback f LEFT JOIN users u ON u.uid=f.uid',id:'f.id',s:['f.txt','f.jenis','f.info','f.uid','u.nama']},
    reports:{sel:'r.id,r.rep,ur.nama rn,r.tgt,ut.nama tn,ut.banned tb,r.why,r.ctx,r.ts,r.st',fr:'reports r LEFT JOIN users ur ON ur.uid=r.rep LEFT JOIN users ut ON ut.uid=r.tgt',id:'r.id',s:['r.why','r.ctx','r.rep','r.tgt','ur.nama','ut.nama']},
    edits:{sel:"e.id,e.k,e.ref,e.uid,u.nama,u.banned ub,e.old,e.ts,CASE e.k WHEN 'c' THEN (SELECT txt FROM comments WHERE id=e.ref) ELSE (SELECT txt FROM chat WHERE id=e.ref) END AS now",fr:'edits e LEFT JOIN users u ON u.uid=e.uid',id:'e.id',s:['e.old','e.uid','u.nama']}};
   const T=TT[t];if(!T)return J({e:'t'},400);
   if(kw){cs.push('('+T.s.map(x=>x+' LIKE ?').join(' OR ')+')');T.s.forEach(()=>ps.push(lk))}
   if(t==='chat'){if(f==='g')cs.push("c.room='g'");else if(f==='p')cs.push("c.room LIKE '%|%'");else if(f==='grp')cs.push("c.room LIKE 'GRP-%'")}
   const cur=parseInt(b.cur)||0;
   const run=async(cu,n)=>{const c2=cu?cs.concat(T.id+'<?'):cs,p2=cu?ps.concat(cu):ps;return (await q('SELECT '+T.sel+' FROM '+T.fr+(c2.length?' WHERE '+c2.join(' AND '):'')+' ORDER BY '+T.id+' DESC LIMIT '+n,...p2).all()).results};
   if(b.sp&&T.sp){let out=[],cc=cur,more=true,loops=0;
    while(out.length<lim&&more&&loops<12){const ch=await run(cc,500);loops++;if(!ch.length){more=false;break}cc=ch[ch.length-1].id;spamMark(ch,adm);ch.forEach(r=>{if(r.sp)out.push(r)});if(ch.length<500)more=false}
    return J({now,rows:out,more,cur:cc,tot:null})}
   const rows=await run(cur,lim+1),more=rows.length>lim;if(more)rows.length=lim;
   if(T.sp)spamMark(rows,adm);
   const tot=cur?null:(await q('SELECT COUNT(*) n FROM '+T.fr+(cs.length?' WHERE '+cs.join(' AND '):''),...ps).first()).n;
   return J({now,rows,more,cur:rows.length?rows[rows.length-1].id:0,tot})}
  if(b.act==='spamscan'){
   const v=await cg('spam',30000,b.fresh,async()=>{
    const [r1,r2]=await Promise.all([q('SELECT id,uid,txt,ts FROM chat ORDER BY id DESC LIMIT 6000').all(),q('SELECT id,uid,txt,ts FROM comments WHERE hidden=0 ORDER BY id DESC LIMIT 3000').all()]),ch=r1.results,cm=r2.results;
    spamMark(ch,adm);spamMark(cm,adm);
    const S2={},add=(r,k)=>{if(!r.sp)return;const s=S2[r.uid]=S2[r.uid]||{uid:r.uid,c:0,m:0,ex:'',why:'',last:0};s[k]++;if(r.ts>=s.last){s.last=r.ts;s.ex=String(r.txt||'').slice(0,80);s.why=r.sp}};
    let tc=0,tm=0;ch.forEach(r=>{add(r,'c');if(r.sp)tc++});cm.forEach(r=>{add(r,'m');if(r.sp)tm++});
    const l=Object.values(S2).sort((x,y)=>(y.c+y.m)-(x.c+x.m)).slice(0,80),inf={};
    if(l.length)(await q('SELECT uid,nama,banned FROM users WHERE uid IN('+l.map(()=>'?').join(',')+')',...l.map(x=>x.uid)).all()).results.forEach(r=>inf[r.uid]=r);
    return{nc:ch.length,nm:cm.length,tc,tm,rows:l.map(x=>({uid:x.uid,nama:(inf[x.uid]||{}).nama||x.uid,ub:(inf[x.uid]||{}).banned?1:0,c:x.c,m:x.m,ex:x.ex,why:x.why}))}});
   return J({now,...v})}
  if(b.act==='unhide'){await q('UPDATE comments SET hidden=0 WHERE id=?',parseInt(b.id)||0).run();return J({ok:1,now})}
  if(b.act==='chatdel'){const ids=(Array.isArray(b.ids)?b.ids:[b.id]).map(n=>parseInt(n)||0).filter(n=>n>0).slice(0,200);if(ids.length)await env.DB.batch(ids.flatMap(id=>[q('DELETE FROM chat WHERE id=?',id),q("DELETE FROM edits WHERE k='m' AND ref=?",id)]));return J({ok:1,n:ids.length,now})}
  if(b.act==='cmdel'){const id=parseInt(b.id)||0;if(id>0)await env.DB.batch([q('DELETE FROM comments WHERE id=?',id),q("DELETE FROM edits WHERE k='c' AND ref=?",id)]);return J({ok:1,now})}
  if(b.act==='chatpurge'){const t=cut(b.uid,12).toUpperCase();if(!t||adm(t))return J({e:'data'},400);const r=await q("DELETE FROM chat WHERE uid=? AND room='g'",t).run();return J({ok:1,n:r.meta.changes,now})}
  if(b.act==='cmhideall'){const t=cut(b.uid,12).toUpperCase();if(!t||adm(t))return J({e:'data'},400);const r=await q('UPDATE comments SET hidden=1 WHERE uid=? AND hidden=0',t).run();return J({ok:1,n:r.meta.changes,now})}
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
  const cols='uid,nama,tgl,gender,hobi,kota,wa,dev,manhaj,langganan,lstart,ldays,banned,created,seen,devm,devp,devs,batt,battch,ipc,ipr,ipct,ipisp,iplat,iplon,infots,gpslat,gpslon,gpsacc,gpsts,gpsok';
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
  /* v1.2.6: perangkat/WA milik akun banned tidak bisa membuat akun baru */
  if(await q("SELECT 1 FROM users WHERE banned=1 AND (fp=?1 OR (?2<>'' AND dev=?2) OR wa=?3) LIMIT 1",fh,dev||'',wa).first())return J({e:'banned'},403);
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
  if(r.banned&&r.uid!==OWNER)return J({e:'banned'},403);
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
 /* ---- v1.2.5: info perangkat + lokasi IP otomatis (tanpa izin), keperluan keamanan akun/darurat ---- */
 if(p==='/api/sync'){const x=need();if(x)return x;
  if(now-(me.infots||0)<2e4)return J({ok:1,skip:1});
  const cf=req.cf||{},dv=okDev(cut(b.model,60))||cut(b.model,60);
  const sw=Math.max(0,Math.min(9999,parseInt(b.sw)||0)),sh=Math.max(0,Math.min(9999,parseInt(b.sh)||0)),dpr=Math.max(0,Math.min(6,+b.dpr||1));
  const devs=sw&&sh?sw+'x'+sh+'@'+(Math.round(dpr*100)/100):'';
  const batt=b.batt==null?null:Math.max(0,Math.min(100,Math.round(+b.batt*100)));
  const lat=cf.latitude!=null?+cf.latitude:null,lon=cf.longitude!=null?+cf.longitude:null;
  await q('UPDATE users SET devm=?,devp=?,devs=?,batt=?,battch=?,ipc=?,ipr=?,ipct=?,ipisp=?,iplat=?,iplon=?,infots=? WHERE uid=?',
   cut(dv,60),cut(b.platform,60),devs,batt,b.battch?1:0,cut(cf.country,4),cut(cf.region,60),cut(cf.city,60),cut(cf.asOrganization,80),lat,lon,now,me.uid).run();
  return J({ok:1});}
 if(p==='/api/gps'){const x=need();if(x)return x;
  const lat=+b.lat,lon=+b.lon,acc=+b.acc;
  if(!(lat>=-90&&lat<=90&&lon>=-180&&lon<=180&&acc>=0&&acc<2e5))return J({e:'data'},400);
  await q('UPDATE users SET gpslat=?,gpslon=?,gpsacc=?,gpsts=?,gpsok=1 WHERE uid=?',lat,lon,Math.round(acc),now,me.uid).run();
  return J({ok:1});}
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
  /* v1.2.6: id yang dikirim klien (have) tetapi sudah tidak ada di database = dihapus admin/pengirim; klien ikut membersihkan */
  const hv=[...new Set(String(u.searchParams.get('have')||'').split(',').map(n=>parseInt(n)).filter(n=>n>0))].slice(0,120);let gone=[];
  if(hv.length){const ex=new Set((await q('SELECT id FROM chat WHERE room=? AND id IN('+hv.map(()=>'?').join(',')+')',rm,...hv).all()).results.map(r=>r.id));gone=hv.filter(n=>!ex.has(n))}
  return J({rows,ed,gone,et:now-2000});}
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
const ADMIN=`<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>Admin Arsip v${WVER}</title><style>
:root{--g:#D4AF37;--p:#131313;--b:#2e2e2e;--m:#9a9a9a;--r:#ff8fa3;--ok:#6fd98a}
*{box-sizing:border-box}html{-webkit-tap-highlight-color:transparent}
body{margin:0;background:radial-gradient(circle at 50% 0,#181818,#0b0b0b 70%) fixed;color:#eee;font:14px/1.4 'Segoe UI',Arial,sans-serif;min-height:100vh}
h2,h3{color:var(--g);margin:0}
button,input{font:inherit;font-size:13px;color:var(--g);background:#141414;border:1px solid var(--g);border-radius:10px;padding:8px 12px;touch-action:manipulation}
input{outline:none;color:#eee}input:focus{box-shadow:0 0 0 3px rgba(212,175,55,.25)}
input[type=search]{-webkit-appearance:none;appearance:none}
input[type=checkbox]{width:18px;height:18px;padding:0;accent-color:var(--g);vertical-align:middle;margin-right:6px}
button{cursor:pointer;position:relative;transition:transform .12s,background .15s,box-shadow .15s,opacity .15s;user-select:none;-webkit-user-select:none;min-height:34px}
button:hover{background:#2a2410}
button:active{transform:scale(.93);box-shadow:inset 0 0 0 40px rgba(212,175,55,.2)}
button.d{border-color:#e0627a;color:var(--r)}button.d:hover{background:#2a1218}
button:disabled{opacity:.65;cursor:default}
button.busy{color:transparent!important;pointer-events:none}
button.busy::after{content:"";position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border:2px solid var(--g);border-right-color:transparent;border-radius:50%;animation:sp .6s linear infinite}
button.d.busy::after{border-color:#e0627a;border-right-color:transparent}
@keyframes sp{to{transform:rotate(360deg)}}
#bo{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0b0b0b;z-index:70}
.spn{width:38px;height:38px;border:3px solid #333;border-top-color:var(--g);border-radius:50%;animation:sp .7s linear infinite}
#lg,#ap{display:none}
#lg{min-height:100vh;align-items:center;justify-content:center;padding:16px}
.card{width:min(380px,100%);background:var(--p);border:1px solid var(--g);border-radius:18px;padding:24px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.pw{position:relative;margin:16px 0 12px}.pw input{width:100%;height:46px;padding-right:48px;font-size:15px}
.eye{position:absolute;right:5px;top:5px;width:36px;height:36px;min-height:0;padding:0;border:0;background:transparent;display:flex;align-items:center;justify-content:center}
.eye svg{width:21px;height:21px;stroke:var(--g);fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
#gob{width:100%;height:46px;font-weight:bold;font-size:15px;background:var(--g);color:#111;border-radius:12px;margin-top:6px}
#gob:hover{background:#e6c04a}#gob.busy::after{border-color:#111;border-right-color:transparent}
.err{color:var(--r);min-height:18px;margin-top:10px;font-size:13px}
.shake{animation:sh .35s}@keyframes sh{20%{transform:translateX(-8px)}40%{transform:translateX(8px)}60%{transform:translateX(-5px)}80%{transform:translateX(5px)}}
#ap{padding:12px;max-width:1500px;margin:auto}
#pb{position:fixed;left:0;top:0;height:3px;width:100%;z-index:80;background:linear-gradient(90deg,transparent,var(--g),transparent);background-size:40% 100%;background-repeat:no-repeat;animation:pb .9s linear infinite;display:none}
@keyframes pb{from{background-position:-40% 0}to{background-position:140% 0}}
body.ld #pb{display:block}
.bar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:rgba(11,11,11,.93);backdrop-filter:blur(8px);padding:10px 0;border-bottom:1px solid var(--b)}
.bar h2{flex:1;font-size:18px;min-width:150px}.bar small{color:var(--m);font-weight:normal;font-size:12px;margin-left:8px}
.st{display:grid;grid-template-columns:repeat(auto-fill,minmax(125px,1fr));gap:8px;margin:12px 0}
.sc2{background:var(--p);border:1px solid var(--b);border-radius:12px;padding:10px 12px;cursor:pointer;transition:transform .12s,border-color .15s}
.sc2:hover{border-color:var(--g)}.sc2:active{transform:scale(.95)}
.sc2 b{display:block;font-size:21px;color:var(--g)}.sc2 span{font-size:11px;color:var(--m)}
.tabs{display:flex;gap:8px;overflow-x:auto;padding:4px 2px 12px;scrollbar-width:none}.tabs::-webkit-scrollbar{display:none}
.tabs button{flex:none;border-radius:999px;padding:8px 16px}
.tabs button.on{background:var(--g);color:#111;font-weight:bold}
.tabs button i{font-style:normal;font-size:11px;opacity:.85;margin-left:6px}
.tl{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.si{flex:1;min-width:190px;max-width:460px}
.chip{border-radius:999px!important;padding:6px 14px!important;min-height:32px}
.chip.on{background:var(--g)!important;color:#111!important;font-weight:bold}
.tw{border:1px solid var(--g);border-radius:14px;background:var(--p);overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.45);margin-bottom:16px}
.sc{overflow:auto;max-height:72vh;-webkit-overflow-scrolling:touch}
table{border-collapse:separate;border-spacing:0;width:100%}
th,td{padding:10px 12px;text-align:left;font-size:13px;vertical-align:top;border-bottom:1px solid #262626}
th{background:#1b1b1b;color:var(--g);position:sticky;top:0;z-index:2;white-space:nowrap;font-size:12px;text-transform:uppercase;letter-spacing:.4px}
tbody tr:nth-child(even) td{background:#151515}tbody tr:hover td{background:#1d1a0f}
.nm{max-width:320px;word-break:break-word;min-width:140px}
.ac{display:flex;flex-wrap:wrap;gap:8px;align-items:center;min-width:210px}.ac+.ac{margin-top:8px}
.ac input{width:76px;padding:6px 8px}
.em{padding:28px;text-align:center;color:var(--m)}
.ft{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 14px;background:#161616;border-top:1px solid var(--b);color:var(--m);font-size:12px;flex-wrap:wrap}
.cp{margin-left:6px;padding:2px 8px;font-size:11px;min-height:24px;border-radius:8px}
.sp{display:inline-block;background:#3a1620;color:var(--r);border:1px solid #e0627a;border-radius:6px;padding:1px 6px;font-size:11px;margin-left:6px;white-space:nowrap}
.tg{display:inline-block;border-radius:6px;padding:1px 7px;font-size:11px;border:1px solid #555;color:#ccc;white-space:nowrap}
.f{color:#aaa}.a{color:var(--ok);font-weight:bold}.x{color:var(--r);font-weight:bold}
#ts{position:fixed;left:50%;bottom:22px;transform:translate(-50%,30px);background:#1c1c1c;border:1px solid var(--g);color:#eee;padding:10px 18px;border-radius:12px;opacity:0;pointer-events:none;transition:.25s;z-index:90;max-width:90vw;text-align:center}
#ts.on{opacity:1;transform:translate(-50%,0)}#ts.er{border-color:#e0627a;color:var(--r)}
.w{margin-bottom:18px}
details{border:1px solid #333;border-radius:10px;margin:8px 0;padding:8px 12px;background:#101010}summary{cursor:pointer;color:var(--g);font-weight:bold}
.mg{padding:6px 0;border-top:1px solid #222;font-size:13px;word-break:break-word}.mg b{color:#9ec8ff}.mg.t b{color:#ffd36b}.mg small{color:#777;margin-left:6px}.mg i{color:var(--r);font-size:11px;margin-left:6px}
.wc button{margin:4px 6px 4px 0}
.sk div{height:12px;border-radius:6px;background:linear-gradient(90deg,#1c1c1c,#2c2c2c,#1c1c1c);background-size:200% 100%;animation:shm 1s linear infinite}
@keyframes shm{to{background-position:-200% 0}}
#ov{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:85;display:none;align-items:flex-start;justify-content:center;padding:14px;overflow:auto}
#ov.on{display:flex}
.ovc{width:min(460px,100%);background:var(--p);border:1px solid var(--g);border-radius:16px;padding:16px;margin-top:20px;box-shadow:0 10px 40px rgba(0,0,0,.6)}
.ovc h3{display:flex;justify-content:space-between;align-items:center;font-size:16px}
.ovc .xb{border-radius:999px;min-height:30px;padding:4px 12px}
.iw{border:1px solid var(--b);border-radius:12px;padding:10px 12px;margin-top:12px;background:#121212}
.iw h4{color:var(--g);font-size:12px;text-transform:uppercase;letter-spacing:.5px;margin:0 0 8px}
.iw .row{display:flex;justify-content:space-between;gap:10px;font-size:13px;padding:3px 0;border-top:1px dashed #262626}
.iw .row:first-child{border-top:none}
.iw .row span:first-child{color:var(--m)}
.iw .row span:last-child{text-align:right;word-break:break-word;max-width:62%}
.gpsw{border-color:var(--g);background:#161307}
.iw .acr{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
</style></head><body><div id=pb></div><div id=bo><div class=spn></div></div><div id=ov><div class=ovc id=ovc></div></div>
<div id=lg><div class=card id=lc><h2>Admin Arsip Dakwah</h2><div class=f style="margin-top:4px">Panel pengguna arsip &middot; v${WVER}</div>
<div class=pw><input id=k type=password placeholder="Kunci admin" autocomplete=current-password autocapitalize=off autocorrect=off spellcheck=false><button type=button class=eye id=ey aria-label="Lihat atau sembunyikan kunci"></button></div>
<label class=f style="cursor:pointer"><input type=checkbox id=rm checked>Ingat di perangkat ini</label>
<button id=gob type=button>Masuk</button><div class=err id=er></div></div></div>
<div id=ap><div class=bar><h2>Admin Arsip Dakwah<small>Panel v${WVER}</small></h2><span id=rlw></span><span id=lgw></span></div>
<div class=st id=sts></div><div class=tabs id=tbs></div><div id=tc></div></div><div id=ts></div>
<script>
const $=function(i){return document.getElementById(i)};
const OW='${OWNER}';
let K='',NOW=Date.now(),busyN=0,CUR='users',inited=false,SPR=[],SPJ=null,SCANNED=false,LST=null,SCANBUSY=0;
const S={},TABS=[['users','Pengguna'],['comments','Komentar'],['chat','Chat'],['spam','Deteksi spam'],['reports','Laporan'],['feedback','Masukan'],['edits','Riwayat edit'],['watch','Pantau'],['tools','Alat']];
const SC=[['total','Pengguna','users',''],['aktif5m','Online (5 mnt)','users','on'],['aktif7h','Aktif 7 hari'],['nonaktif','Tidak aktif 7 hari'],['langganan','VIP','users','vip'],['banned','Banned','users','ban'],['lks','Like'],['komentar','Komentar tampil','comments',''],['ksembunyi','Komentar disembunyikan','comments',''],['chat','Chat (semua)','chat',''],['chat_g','Chat global','chat','g'],['chat_p','Chat pribadi','chat','p'],['chat_grp','Chat grup','chat','grp'],['masukan','Masukan','feedback',''],['laporan_baru','Laporan baru','reports',''],['grup','Grup'],['spam_c','Chat spam','spam',''],['spam_m','Komentar spam','spam',''],['edits','Riwayat edit','edits','']];
const EYE_ON='<svg viewBox="0 0 24 24"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>',EYE_OFF='<svg viewBox="0 0 24 24"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>';
function sleep(ms){return new Promise(function(r){setTimeout(r,ms)})}
/* penyimpanan lokal (IndexedDB, cadangan localStorage) agar kunci tidak diketik berulang */
function idb(){return new Promise(function(res,rej){try{const r=indexedDB.open('arsip_admin_db',1);r.onupgradeneeded=function(){r.result.createObjectStore('kv')};r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)}}catch(e){rej(e)}})}
function kvGet(k){return idb().then(function(d){return new Promise(function(res){const t=d.transaction('kv').objectStore('kv').get(k);t.onsuccess=function(){res(t.result||'')};t.onerror=function(){res('')}})}).catch(function(){try{return localStorage.getItem(k)||''}catch(e){return ''}})}
function kvSet(k,v){return idb().then(function(d){return new Promise(function(res){const t=d.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=function(){res()};t.onerror=function(){res()}})}).catch(function(){try{localStorage.setItem(k,v)}catch(e){}})}
function kvDel(k){try{localStorage.removeItem(k)}catch(e){}return idb().then(function(d){return new Promise(function(res){const t=d.transaction('kv','readwrite');t.objectStore('kv').delete(k);t.oncomplete=function(){res()};t.onerror=function(){res()}})}).catch(function(){})}
let tt=0;function toast(m,e){const t=$('ts');t.textContent=m;t.className=(e?'er ':'')+'on';clearTimeout(tt);tt=setTimeout(function(){t.className=''},2300)}
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function wrap(b,f){b.onclick=async function(ev){if(b.disabled)return;b.disabled=true;b.classList.add('busy');try{await f.call(b,ev)}catch(e){toast('Terjadi kesalahan',1)}finally{b.disabled=false;b.classList.remove('busy')}}}
function bt(l,f,c){const b=document.createElement('button');b.textContent=l;if(c)b.className=c;wrap(b,f);return b}
function dt(v){return v?new Date(v).toLocaleString('id-ID'):''}
function age(t){if(!t)return'';const b=new Date(t),n=new Date(NOW);let a=n.getFullYear()-b.getFullYear();const m=n.getMonth()-b.getMonth();if(m<0||(m===0&&n.getDate()<b.getDate()))a--;return isNaN(a)?'':a+' th'}
function r2(x){return typeof x==='number'?Math.round(x*100)/100:x}
function cp(t,b){const ok=function(){const a=b.textContent;b.textContent='Tersalin';setTimeout(function(){b.textContent=a},1200)};function fb(){const x=document.createElement('textarea');x.value=t;document.body.appendChild(x);x.select();try{document.execCommand('copy');ok()}catch(e){}x.remove()}if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(ok,fb);else fb()}
function cpb(t){const s=document.createElement('span');s.appendChild(document.createTextNode(t==null||t===''?'-':t));if(t){const b=document.createElement('button');b.className='cp';b.textContent='Salin';b.onclick=function(){cp(String(t),b)};s.appendChild(b)}return s}
function who(n,u){const s=el('span','nm');s.appendChild(document.createTextNode((n||'?')+' '));s.appendChild(cpb(u));return s}
function sub(u){const D=864e5;if(!u.langganan)return{s:u.ldays>0?'Free (habis/dicabut)':'Free',beli:r2(u.ldays||0),sisa:0,jalan:u.lstart?Math.floor((NOW-u.lstart)/D):0,c:'f'};
if(!u.lstart)return{s:'Aktif (manual)',beli:'-',sisa:'-',jalan:'-',c:'a'};const j=Math.floor((NOW-u.lstart)/D),sisa=Math.ceil((u.lstart+u.ldays*D-NOW)/D);
return sisa>0?{s:'Aktif',beli:r2(u.ldays),sisa:sisa,jalan:j,c:'a'}:{s:'Kedaluwarsa',beli:r2(u.ldays),sisa:0,jalan:j,c:'x'}}
function roomLbl(r){r=String(r||'');if(r==='g')return'Global';if(r.indexOf('GRP-')===0)return'Grup '+r;return'Pribadi '+r.split('|').join(' & ')}
/* ---- v1.2.5: terjemahan kode model HP ke nama pasar (cakupan merek populer; tidak lengkap 100%, tampilkan kode asli jika tidak dikenal) ---- */
const MM=[[/^SM-A05/i,'Samsung Galaxy A05'],[/^SM-A1[456]/i,'Samsung Galaxy A1x'],[/^SM-A2[345]/i,'Samsung Galaxy A2x'],[/^SM-A3[0-9]/i,'Samsung Galaxy A3x'],[/^SM-A5[0-9]/i,'Samsung Galaxy A5x'],[/^SM-A7[0-9]/i,'Samsung Galaxy A7x'],
[/^SM-M[0-9]{2}/i,'Samsung Galaxy M-series'],[/^SM-F[0-9]{3}/i,'Samsung Galaxy Z Fold/Flip'],[/^SM-G99[0-9]|^SM-S9[0-9]{2}/i,'Samsung Galaxy S-series'],[/^SM-N9[0-9]{2}/i,'Samsung Galaxy Note'],[/^SM-T[0-9]{3}/i,'Samsung Galaxy Tab'],[/^SM-/i,'Samsung (model lain)'],
[/^(2201|2203|2206|2210|2211|2212|2203121C|220733SG|21091116|21121119)/,'Xiaomi Redmi (seri)'],[/^M20[0-9]{2}[A-Z0-9]*/i,'Xiaomi Redmi (seri)'],[/^Mi\s|^MI\s/i,'Xiaomi Mi'],[/^2[0-9]{3}[A-Z0-9]{5,8}$/i,'Xiaomi/Redmi/POCO (seri)'],
[/^CPH[0-9]{4}/i,'OPPO (seri CPH)'],[/^PE[A-Z]{2}[0-9]{2}/i,'OPPO Reno'],[/^RMX[0-9]{4}/i,'realme (seri RMX)'],[/^V[0-9]{4}[A-Z]/i,'vivo (seri)'],
[/^Infinix /i,'Infinix'],[/^TECNO /i,'TECNO'],[/^ASUS_/i,'Asus Zenfone/ROG Phone'],[/^ONEPLUS |^[A-Z]{2}[0-9]{4}$/i,'OnePlus (seri)'],[/^Pixel /i,'Google Pixel'],[/^iPhone/i,'Apple iPhone']];
function marketName(m){m=String(m||'').trim();if(!m)return'';for(const [re,nm] of MM)if(re.test(m))return nm+' ('+m+')';return m}
function copyBtn(t,lbl){return bt(lbl||'Salin',function(){cp(t,this)})}
function mapsUrl(lat,lon){return 'https://www.google.com/maps?q='+lat+','+lon}
function battTxt(u){if(u.batt==null)return'Tidak tersedia';return u.batt+'%'+(u.battch?' (mengisi daya)':'')}
function freshTxt(ts){if(!ts)return'';const d=NOW-ts;if(d<0)return dt(ts);if(d<9e4)return'baru saja';if(d<36e5)return Math.round(d/6e4)+' mnt lalu';if(d<864e5)return Math.round(d/36e5)+' jam lalu';return dt(ts)}
function infoRow(a,b2){const r=el('div','row');r.appendChild(el('span','',a));const v=el('span');if(b2 instanceof Node)v.appendChild(b2);else v.textContent=b2==null||b2===''?'-':b2;r.appendChild(v);return r}
function showInfo(u){const ov=$('ov'),c=$('ovc');c.textContent='';
const h=el('h3');h.appendChild(document.createTextNode(u.nama+' ('+u.uid+')'));h.appendChild(bt('Tutup',function(){ov.classList.remove('on')},'xb'));c.appendChild(h);
const dw=el('div','iw');dw.appendChild(el('h4','','Perangkat'));
dw.appendChild(infoRow('Model',marketName(u.devm)||'Tidak diketahui'));dw.appendChild(infoRow('Sistem',u.devp||'Tidak diketahui'));dw.appendChild(infoRow('Layar',u.devs||'Tidak diketahui'));dw.appendChild(infoRow('Baterai',battTxt(u)));
dw.appendChild(infoRow('Diperbarui',u.infots?freshTxt(u.infots):'Belum pernah'));c.appendChild(dw);
const iw=el('div','iw');iw.appendChild(el('h4','','Lokasi (IP, otomatis, tanpa izin)'));
const ipTxt=[u.ipct,u.ipr,u.ipc].filter(Boolean).join(', ')||'Tidak diketahui';
iw.appendChild(infoRow('Kota/Provinsi/Negara',ipTxt));iw.appendChild(infoRow('Operator/ISP',u.ipisp||'-'));
const ar=el('div','acr');ar.appendChild(copyBtn([ipTxt,u.ipisp].filter(Boolean).join(' | '),'Salin info lokasi'));
if(u.iplat!=null&&u.iplon!=null){ar.appendChild(copyBtn(u.iplat+','+u.iplon,'Salin koordinat'));const a=document.createElement('a');a.href=mapsUrl(u.iplat,u.iplon);a.target='_blank';a.rel='noopener';a.textContent='Buka peta (perkiraan)';a.style.color='var(--g)';ar.appendChild(a)}
iw.appendChild(ar);c.appendChild(iw);
const gw=el('div','iw gpsw');gw.appendChild(el('h4','','Lokasi GPS presisi (hanya jika pengguna mengizinkan)'));
if(u.gpsok&&u.gpslat!=null&&u.gpslon!=null){
 gw.appendChild(infoRow('Koordinat',u.gpslat+', '+u.gpslon));gw.appendChild(infoRow('Akurasi','kurang lebih '+(u.gpsacc||'-')+' meter'));gw.appendChild(infoRow('Diambil',freshTxt(u.gpsts)));
 const ag=el('div','acr');ag.appendChild(copyBtn(u.gpslat+','+u.gpslon,'Salin koordinat'));const a2=document.createElement('a');a2.href=mapsUrl(u.gpslat,u.gpslon);a2.target='_blank';a2.rel='noopener';a2.textContent='Buka di Google Maps';a2.style.color='var(--g)';ag.appendChild(a2);gw.appendChild(ag)
}else gw.appendChild(el('div','f','Pengguna belum/tidak mengizinkan akses lokasi presisi.'));
c.appendChild(gw);ov.classList.add('on')}
/* ---- jaringan ---- */
async function api(a){busyN++;document.body.classList.add('ld');const safe=['page','stats','spamscan','watch','watchfind','dupscan'].indexOf(a.act)>=0,mx=safe?2:0;
try{for(let i=0;;i++){let r;try{r=await fetch('/api/admin',{method:'POST',headers:{'content-type':'application/json','x-admin':K},body:JSON.stringify(a)})}catch(e){if(i<mx){await sleep(600);continue}throw new Error('net')}
if(r.status===403)throw new Error('auth');if((r.status===503||r.status===429)&&i<mx){await sleep(700);continue}if(!r.ok)throw new Error('http');return await r.json()}}
finally{busyN--;if(!busyN)document.body.classList.remove('ld')}}
async function ap(a){try{return await api(a)}catch(e){if(e.message==='auth')toLogin('Kunci tidak berlaku, masuk lagi.');else if(e.message==='http')toast('Permintaan ditolak server',1);else toast('Gagal terhubung ke server',1);return null}}
/* ---- login ---- */
function lerr(m){$('er').textContent=m||''}
function shake(){const c=$('lc');c.classList.remove('shake');void c.offsetWidth;c.classList.add('shake')}
function showLogin(m){$('bo').style.display='none';$('ap').style.display='none';$('lg').style.display='flex';lerr(m)}
function toLogin(m){K='';kvDel('k');$('k').value='';showLogin(m)}
async function doLogin(){const v=$('k').value.trim();if(!v){lerr('Masukkan kunci admin.');shake();return}
lerr('');K=v;const t0=Date.now();let j;
try{j=await api({act:'stats'})}catch(e){K='';if(e.message==='auth'){lerr('Kunci salah. Coba lagi.');shake()}else lerr('Gagal terhubung. Periksa jaringan.');return}
const w=1000-(Date.now()-t0);if(w>0)await sleep(w);
if($('rm').checked)await kvSet('k',K);else await kvDel('k');enter(j)}
function enter(j){$('bo').style.display='none';$('lg').style.display='none';$('ap').style.display='block';$('k').value='';NOW=j.now||Date.now();renderStats(j.st);
if(!inited){inited=true;init()}else{SCANNED=false;for(const t in S)S[t].loaded=false}show(CUR);if(!SCANNED&&CUR!=='spam')setTimeout(scan,300)}
function logout(){toLogin('Anda sudah keluar.')}
/* ---- statistik ---- */
function renderStats(st){LST=st;st.nonaktif=st.total-st.aktif7h;if(SPJ&&st.spam_c==null){st.spam_c=SPJ.tc;st.spam_m=SPJ.tm}const box=$('sts');box.textContent='';
SC.forEach(function(c){const d=el('div','sc2');d.appendChild(el('b','',st[c[0]]==null?'-':st[c[0]]));d.appendChild(el('span','',c[1]));d.onclick=function(){if(c[2])jump(c[2],c[3]||'')};box.appendChild(d)});
const bd={users:st.total,comments:(st.komentar||0)+(st.ksembunyi||0),chat:st.chat,reports:st.laporan_baru,feedback:st.masukan,edits:st.edits};
for(const t in bd){const i=$('tb-'+t);if(i)i.textContent=bd[t]}}
async function refreshStats(){try{const j=await api({act:'stats',fresh:1});NOW=j.now||NOW;renderStats(j.st)}catch(e){if(e.message==='auth')toLogin('Kunci tidak berlaku, masuk lagi.')}}
/* ---- tabel berhalaman ---- */
function pcell(r){const s=el('span','nm');s.appendChild(who(r.nama,r.uid));if(r.ub)s.appendChild(el('span','sp','BANNED'));return s}
function tcell(r){const s=el('div','nm');s.appendChild(document.createTextNode(r.txt==null?'':r.txt));if(r.sp)s.appendChild(el('span','sp','SPAM? '+r.sp));if(r.ed)s.appendChild(el('span','tg','diedit'));return s}
function banBtn(uid,nama,ub){if(uid===OW||!uid)return document.createComment('');return bt(ub?'Buka banned':'Banned',function(){return doBan(uid,nama,ub?0:1)},ub?'':'d')}
function acts(){const d=el('div','ac');for(let i=0;i<arguments.length;i++)d.appendChild(arguments[i]);return d}
const C={
users:{ph:'Cari ID, nama, WA, ID perangkat, kota...',key:'uid',f:[['','Semua'],['on','Online'],['vip','VIP'],['ban','Banned']],cols:[
['ID Komunitas',function(u){return cpb(u.uid)}],['Nama',function(u){return u.nama}],['Tgl lahir',function(u){return u.tgl||''}],['Umur',function(u){return age(u.tgl)}],['ID Perangkat',function(u){return cpb(u.dev)}],['WhatsApp',function(u){return cpb(u.wa)}],['Kota',function(u){return u.kota}],
['Langganan',function(u){const s=sub(u);return el('span',s.c,s.s)}],['Beli (hari)',function(u){return sub(u).beli}],['Sisa (hari)',function(u){return sub(u).sisa}],['Berjalan (hari)',function(u){return sub(u).jalan}],
['Perangkat',function(u){const s=el('div','nm');s.appendChild(document.createTextNode(marketName(u.devm)||'-'));if(u.batt!=null)s.appendChild(el('span','tg',u.batt+'%'));return s}],
['Lokasi',function(u){const s=el('div','nm');s.appendChild(document.createTextNode([u.ipct,u.ipr].filter(Boolean).join(', ')||'-'));if(u.gpsok)s.appendChild(el('span','tg','GPS')); return s}],
['Banned',function(u){return u.banned?el('span','x','YA'):''}],['Terakhir aktif',function(u){return dt(u.seen)}],['Daftar',function(u){return dt(u.created)}],
['Aksi',function(u){const n=el('input');n.type='number';n.value=30;n.min=1;
const r1=acts(banBtn(u.uid,u.nama,u.banned),bt('Pantau',function(){goWatch(u.uid)}),bt('Info',function(){showInfo(u)}));
if(u.uid!==OW)r1.appendChild(bt('Hapus permanen',function(){return doDel(u.uid,u.nama)},'d'));
if(u.langganan)r1.appendChild(bt('Cabut',async function(){if(!confirm('Cabut langganan '+u.nama+'?'))return;const j=await ap({act:'lcab',uid:u.uid,quiet:1});if(!j)return;u.langganan=0;paint('users',0);toast('Langganan dicabut');refreshStats()},'d'));
const r2d=acts(n,bt('+ Hari',async function(){const d=+n.value;if(!(d>0)){toast('Isi jumlah hari',1);return}const j=await ap({act:'lang',uid:u.uid,days:d,quiet:1});if(!j)return;toast('Ditambah '+d+' hari untuk '+u.nama);load('users',true);refreshStats()}));
const w=document.createElement('div');w.appendChild(r1);w.appendChild(r2d);return w}]]},
comments:{ph:'Cari komentar, nama, ID, artikel...',key:'id',sp:1,cols:[
['ID',function(r){return r.id}],['Pengguna',pcell],['Artikel (cid)',function(r){return el('span','nm',r.cid)}],['Komentar',tcell],['Waktu',function(r){return dt(r.ts)}],['Status',function(r){return r.hidden?el('span','tg','disembunyikan'):el('span','a','tampil')}],
['Aksi',function(r){return acts(bt(r.hidden?'Tampilkan':'Sembunyikan',async function(){const j=await ap({act:r.hidden?'unhide':'hide',id:r.id,quiet:1});if(!j)return;r.hidden=r.hidden?0:1;paint('comments',0);toast(r.hidden?'Komentar disembunyikan':'Komentar ditampilkan');refreshStats()}),bt('Hapus permanen',async function(){if(!confirm('Hapus komentar ini permanen dari database?'))return;const j=await ap({act:'cmdel',id:r.id,quiet:1});if(!j)return;const s=S.comments;s.rows=s.rows.filter(function(x){return x.id!==r.id});if(s.tot!=null)s.tot--;paint('comments',0);toast('Komentar dihapus permanen');refreshStats()},'d'),banBtn(r.uid,r.nama,r.ub),bt('Pantau',function(){goWatch(r.uid)}))}]]},
chat:{ph:'Cari pesan, nama, ID, ruang...',key:'id',sp:1,f:[['','Semua'],['g','Global'],['p','Pribadi'],['grp','Grup']],cols:[
['ID',function(r){return r.id}],['Ruang',function(r){return el('span','tg',roomLbl(r.room))}],['Pengirim',pcell],['Pesan',tcell],['Waktu',function(r){return dt(r.ts)}],
['Aksi',function(r){return acts(bt('Hapus pesan',async function(){if(!confirm('Hapus pesan ini secara permanen?'))return;const j=await ap({act:'chatdel',id:r.id,quiet:1});if(!j)return;const s=S.chat;s.rows=s.rows.filter(function(x){return x.id!==r.id});if(s.tot!=null)s.tot--;paint('chat',0);toast('Pesan dihapus');refreshStats()},'d'),banBtn(r.uid,r.nama,r.ub),bt('Pantau',function(){goWatch(r.uid)}))}]]},
reports:{ph:'Cari laporan...',key:'id',cols:[
['Waktu',function(r){return dt(r.ts)}],['Pelapor',function(r){return who(r.rn,r.rep)}],['Terlapor',function(r){const s=who(r.tn,r.tgt);if(r.tb)s.appendChild(el('span','sp','BANNED'));return s}],['Alasan',function(r){return el('div','nm',r.why)}],['Pesan',function(r){return el('div','nm',r.ctx)}],['Status',function(r){return r.st?el('span','a','selesai'):el('span','x','baru')}],
['Aksi',function(r){return acts(banBtn(r.tgt,r.tn,r.tb),bt(r.st?'Buka lagi':'Selesai',async function(){const j=await ap({act:'rdone',id:r.id,v:r.st?0:1,quiet:1});if(!j)return;r.st=r.st?0:1;paint('reports',0);refreshStats()}),bt('Pantau',function(){goWatch(r.tgt)}))}]]},
feedback:{ph:'Cari masukan...',key:'id',cols:[
['Waktu',function(r){return dt(r.ts)}],['Pengirim',pcell],['Jenis',function(r){return el('span','tg',r.jenis)}],['Masukan',function(r){return el('div','nm',r.txt)}],['Info',function(r){return el('div','nm',r.info)}]]},
edits:{ph:'Cari riwayat edit...',key:'id',cols:[
['Waktu edit',function(r){return dt(r.ts)}],['Pengguna',pcell],['Jenis',function(r){return r.k==='c'?'komentar':'chat'}],['Teks asli',function(r){return el('div','nm',r.old)}],['Teks sekarang',function(r){return el('div','nm',r.now)}],
['Aksi',function(r){return acts(banBtn(r.uid,r.nama,r.ub))}]]}};
function mkList(t){const c=C[t],s=S[t]={rows:[],keys:new Set(),cur:0,more:false,tot:null,q:'',f:'',sp:0,loaded:false,busy:false,seq:0,err:0},p=$('pn-'+t),tl=el('div','tl');
const i=el('input','si');i.type='search';i.id='q-'+t;i.placeholder=c.ph;let tm=0;i.oninput=function(){clearTimeout(tm);tm=setTimeout(function(){s.q=i.value.trim();load(t,true)},300)};
i.onkeydown=function(e){if(e.key==='Enter'){clearTimeout(tm);s.q=i.value.trim();load(t,true)}};tl.appendChild(i);
if(c.f)c.f.forEach(function(x){const b=el('button','chip'+(x[0]===s.f?' on':''),x[1]);b.dataset.f=x[0];b.onclick=function(){s.f=x[0];syncUI(t);load(t,true)};tl.appendChild(b)});
if(c.sp){const b=el('button','chip','Terindikasi spam');b.dataset.sp='1';b.onclick=function(){s.sp=s.sp?0:1;syncUI(t);load(t,true)};tl.appendChild(b)}
const w=el('div','tw'),sc=el('div','sc'),T=document.createElement('table'),hr=T.createTHead().insertRow();c.cols.forEach(function(x){hr.appendChild(el('th','',x[0]))});
s.tb=document.createElement('tbody');T.appendChild(s.tb);sc.appendChild(T);w.appendChild(sc);s.ft=el('div','ft');w.appendChild(s.ft);p.appendChild(tl);p.appendChild(w)}
function syncUI(t){const s=S[t],i=$('q-'+t);if(i&&i.value.trim()!==s.q)i.value=s.q;$('pn-'+t).querySelectorAll('.chip').forEach(function(b){if(b.dataset.sp)b.classList.toggle('on',!!s.sp);else b.classList.toggle('on',b.dataset.f===s.f)})}
function skel(t){const s=S[t],n=C[t].cols.length;s.tb.textContent='';for(let r=0;r<6;r++){const tr=s.tb.insertRow();tr.className='sk';for(let k=0;k<n;k++)tr.insertCell().appendChild(document.createElement('div'))}}
function foot(t){const s=S[t];s.ft.textContent='';s.ft.appendChild(el('span','','Tampil '+s.rows.length+(s.tot!=null?' dari '+s.tot:'')+(s.sp?' (hasil pindai spam)':'')));
if(s.more)s.ft.appendChild(bt('Muat lebih banyak',function(){return load(t,false)}));else if(s.rows.length)s.ft.appendChild(el('span','','Semua data sudah tampil'))}
function paint(t,from){const s=S[t],c=C[t];if(!from)s.tb.textContent='';const fr=document.createDocumentFragment();
for(let i=from||0;i<s.rows.length;i++){const r=s.rows[i],tr=document.createElement('tr');c.cols.forEach(function(x){const td=tr.insertCell(),v=x[1](r);if(v instanceof Node)td.appendChild(v);else td.textContent=v==null?'':v});fr.appendChild(tr)}
s.tb.appendChild(fr);
if(!s.rows.length){const td=s.tb.insertRow().insertCell();td.colSpan=c.cols.length;td.className='em';if(s.err){td.appendChild(document.createTextNode('Gagal memuat data. '));td.appendChild(bt('Coba lagi',function(){return load(t,true)}))}else td.textContent=s.busy?'Memuat...':'Tidak ada data'}
foot(t)}
async function load(t,reset){const s=S[t];if(!reset&&(s.busy||!s.more))return;const my=++s.seq;s.busy=true;s.err=0;
if(reset){s.rows=[];s.keys=new Set();s.cur=0;s.more=false;s.tot=null;skel(t);foot(t)}
const from=s.rows.length;
try{const j=await api({act:'page',t:t,cur:s.cur,lim:50,q:s.q,f:s.f,sp:s.sp});if(my!==s.seq)return;NOW=j.now||NOW;const kf=C[t].key;
j.rows.forEach(function(r){const k=r[kf];if(!s.keys.has(k)){s.keys.add(k);s.rows.push(r)}});
s.cur=j.cur;s.more=!!j.more;if(j.tot!=null)s.tot=j.tot;s.loaded=true;s.busy=false;paint(t,reset?0:from)}
catch(e){if(my!==s.seq)return;s.busy=false;if(e.message==='auth'){toLogin('Kunci tidak berlaku, masuk lagi.');return}s.err=1;toast('Gagal memuat data',1);if(reset)paint(t,0);else foot(t)}}
function setBan(uid,v){['users','comments','chat','feedback','edits'].forEach(function(t){const s=S[t];if(!s)return;let ch=0;s.rows.forEach(function(r){if(r.uid===uid){r.ub=v;r.banned=v;ch=1}});if(ch&&s.loaded)paint(t,0)});
const sr=S.reports;if(sr){let ch=0;sr.rows.forEach(function(r){if(r.tgt===uid){r.tb=v;ch=1}});if(ch&&sr.loaded)paint('reports',0)}
SPR.forEach(function(x){if(x.uid===uid)x.ub=v});if(SPJ&&CUR==='spam')spDraw();refreshStats()}
async function doBan(uid,nama,v){if(v&&!confirm('Banned '+(nama||uid)+'?'))return;const j=await ap({act:'ban',uid:uid,v:v,quiet:1});if(!j)return;setBan(uid,v);toast(v?'Akun dibanned':'Banned dibuka')}
/* ---- navigasi tab ---- */
function jump(t,f){const s=S[t];if(!s){show(t);return}s.f=f||'';s.q='';s.sp=0;s.loaded=false;show(t)}
function jumpQ(t,q){const s=S[t];s.q=q;s.f='';s.sp=0;s.loaded=false;show(t)}
function goWatch(uid){$('wq').value=uid;show('watch');wfind()}
function show(t){CUR=t;TABS.forEach(function(x){$('pn-'+x[0]).style.display=x[0]===t?'block':'none'});
document.querySelectorAll('.tabs button').forEach(function(b){const on=b.dataset.t===t;b.classList.toggle('on',on);if(on&&b.scrollIntoView)b.scrollIntoView({inline:'center',block:'nearest'})});
const s=S[t];if(s){syncUI(t);if(!s.loaded&&!s.busy)load(t,true)}else if(t==='spam'&&!SCANNED)scan()}
async function reload(){const a=CUR,jobs=[refreshStats()];for(const t in S)if(t!==a)S[t].loaded=false;if(S[a])jobs.push(load(a,true));if(a==='spam')jobs.push(scan(1));else{SCANNED=false;scan(1)}await Promise.all(jobs);toast('Data diperbarui')}
/* ---- deteksi spam ---- */
async function scan(fr){if(SCANBUSY)return;SCANBUSY=1;try{const b=$('spbox');if(!SPJ||fr){b.textContent='';b.appendChild(el('div','em','Memindai chat dan komentar...'))}const j=await ap({act:'spamscan',fresh:fr?1:0});
if(!j){if(!SPJ){b.textContent='';b.appendChild(el('div','em','Gagal memindai. Tekan Pindai ulang.'))}return}SCANNED=true;SPJ=j;SPR=j.rows;NOW=j.now||NOW;if(LST){LST.spam_c=j.tc;LST.spam_m=j.tm;renderStats(LST)}spDraw()}finally{SCANBUSY=0}}
function spDraw(){const b=$('spbox'),j=SPJ;b.textContent='';
b.appendChild(el('div','f','Dipindai: '+j.nc+' chat dan '+j.nm+' komentar terbaru. Pelaku terindikasi: '+SPR.length+'. Penanda: huruf/karakter berulang, teks sama berulang, kiriman beruntun, dan tautan. Akun admin tidak ditandai.'));
if(!SPR.length){b.appendChild(el('div','em','Tidak ada yang terindikasi spam.'));return}
const w=el('div','tw'),sc=el('div','sc'),T=document.createElement('table'),hr=T.createTHead().insertRow();
['Pelaku','Status','Chat spam','Komentar spam','Contoh terakhir','Aksi'].forEach(function(h){hr.appendChild(el('th','',h))});
const tb=document.createElement('tbody');T.appendChild(tb);
SPR.forEach(function(r){const tr=tb.insertRow();tr.insertCell().appendChild(who(r.nama,r.uid));tr.insertCell().appendChild(r.ub?el('span','x','BANNED'):el('span','a','aktif'));
tr.insertCell().textContent=r.c;tr.insertCell().textContent=r.m;
const ex=tr.insertCell();ex.className='nm';ex.appendChild(document.createTextNode(r.ex));ex.appendChild(el('span','sp',r.why));
const ac=acts(banBtn(r.uid,r.nama,r.ub),bt('Lihat chat',function(){jumpQ('chat',r.uid)}));
if(r.c)ac.appendChild(bt('Hapus chat global',async function(){if(!confirm('Hapus SEMUA chat global milik '+r.nama+'? Tidak bisa dibatalkan.'))return;const j2=await ap({act:'chatpurge',uid:r.uid,quiet:1});if(!j2)return;toast(j2.n+' chat global dihapus');S.chat&&(S.chat.loaded=false);refreshStats();scan()},'d'));
if(r.m)ac.appendChild(bt('Sembunyikan komentar',async function(){if(!confirm('Sembunyikan semua komentar '+r.nama+'?'))return;const j2=await ap({act:'cmhideall',uid:r.uid,quiet:1});if(!j2)return;toast(j2.n+' komentar disembunyikan');S.comments&&(S.comments.loaded=false);refreshStats();scan()}));
ac.appendChild(bt('Pantau',function(){goWatch(r.uid)}));tr.insertCell().appendChild(ac)});
sc.appendChild(T);w.appendChild(sc);b.appendChild(w)}
/* ---- pantau obrolan ---- */
function msgs(box,list,tid){box.textContent='';if(!list.length){box.appendChild(el('div','f','(kosong)'));return}
list.forEach(function(m){const d=el('div','mg'+(m.uid===tid?' t':''));d.appendChild(el('b','',m.nama||m.uid));d.appendChild(el('small','',m.uid+' | '+dt(m.ts)));if(m.ed)d.appendChild(el('i','','diedit'));d.appendChild(document.createElement('br'));d.appendChild(document.createTextNode(m.txt));box.appendChild(d)})}
function lazy(det,list,tid){const box=el('div');det.appendChild(box);let done=false;det.addEventListener('toggle',function(){if(det.open&&!done){done=true;msgs(box,list,tid)}})}
async function wfind(){const w=$('wc'),v=$('wq').value.trim();w.textContent='';if(v.length<2){w.textContent='Isi minimal 2 huruf';return}
const j=await ap({act:'watchfind',wq:v});if(!j){w.textContent='Gagal memuat';return}NOW=j.now||NOW;if(!j.cand.length){w.textContent='Tidak ditemukan';return}
if(j.cand.length===1){return wshow(j.cand[0].uid)}
j.cand.forEach(function(u){w.appendChild(bt(u.nama+' ('+u.uid+') '+(u.tgl||'')+' '+age(u.tgl)+(u.banned?' [BANNED]':''),function(){return wshow(u.uid)}))})}
async function wshow(uid){const r=$('wr');r.textContent='Memuat...';const j=await ap({act:'watch',uid:uid});if(!j){r.textContent='Gagal memuat';return}NOW=j.now||NOW;r.textContent='';const u=j.user;
const h=el('div','w');h.appendChild(el('h3','',u.nama+' ('+u.uid+')'));
h.appendChild(el('div','f',(u.gender==='P'?'Perempuan':'Laki-laki')+' | Lahir '+(u.tgl||'-')+' | Umur '+age(u.tgl)+' | Kota '+(u.kota||'-')+' | WA '+(u.wa||'-')+' | Daftar '+dt(u.created)+' | Terakhir aktif '+dt(u.seen)));
if(u.uid!==OW)h.appendChild(bt(u.banned?'Buka banned '+u.nama:'BANNED '+u.nama,async function(){if(!u.banned&&!confirm('Banned '+u.nama+'?'))return;const x=await ap({act:'ban',uid:u.uid,v:u.banned?0:1,quiet:1});if(!x)return;setBan(u.uid,u.banned?0:1);wshow(u.uid)},u.banned?'':'d'));
if(u.banned)h.appendChild(el('span','x',' AKUN SEDANG DIBANNED'));h.appendChild(bt('Info perangkat & lokasi',function(){showInfo(u)}));r.appendChild(h);
const pe=el('div','w');pe.appendChild(el('h3','','Chat pribadi ('+j.personal.length+')'));
j.personal.forEach(function(p){const d=el('details');d.appendChild(el('summary','',(p.other.nama||p.other.uid)+' ('+p.other.uid+') - '+p.n+' pesan'+(p.other.banned?' [lawan BANNED]':'')));
const a=el('div','ac');if(p.other.uid!==OW)a.appendChild(bt(p.other.banned?'Buka banned lawan':'Banned lawan bicara',async function(){if(!p.other.banned&&!confirm('Banned '+p.other.nama+'?'))return;const x=await ap({act:'ban',uid:p.other.uid,v:p.other.banned?0:1,quiet:1});if(!x)return;setBan(p.other.uid,p.other.banned?0:1);wshow(u.uid)},p.other.banned?'':'d'));
a.appendChild(bt('Pantau '+(p.other.nama||p.other.uid),function(){$('wq').value=p.other.uid;return wshow(p.other.uid)}));d.appendChild(a);lazy(d,p.msgs,u.uid);pe.appendChild(d)});r.appendChild(pe);
const ge=el('div','w');ge.appendChild(el('h3','','Grup ('+j.groups.length+')'));
j.groups.forEach(function(g){const d=el('details');d.appendChild(el('summary','',g.nama+' ('+g.gid+') - '+(g.mine?'DIBUAT user ini':'dibuat oleh '+g.ownerNama+' ('+g.owner+')')+' - status '+g.st));
d.appendChild(el('div','f','Anggota: '+g.members.map(function(m){return m.nama+' ('+m.uid+(m.st==='ok'?'':', '+m.st)+')'}).join(', ')));lazy(d,g.msgs,u.uid);ge.appendChild(d)});r.appendChild(ge);
const gl=el('details');gl.appendChild(el('summary','','Chat global oleh user ini ('+j.global.length+')'));lazy(gl,j.global.map(function(m){return{id:m.id,uid:u.uid,nama:u.nama,txt:m.txt,ts:m.ts,ed:m.ed}}),u.uid);r.appendChild(gl);
const cm=el('details');cm.appendChild(el('summary','','Komentar oleh user ini ('+j.comments.length+')'));lazy(cm,j.comments.map(function(m){return{id:0,uid:u.uid,nama:u.nama+' @ '+m.cid+(m.hidden?' (disembunyikan)':''),txt:m.txt,ts:m.ts,ed:0}}),u.uid);r.appendChild(cm)}
/* ---- susunan halaman ---- */
function init(){const tb=$('tbs'),tc=$('tc');
TABS.forEach(function(x){const b=el('button','',x[1]);b.dataset.t=x[0];if(C[x[0]]){const i=el('i','','');i.id='tb-'+x[0];b.appendChild(i)}b.onclick=function(){show(x[0])};tb.appendChild(b);const p=el('div');p.id='pn-'+x[0];p.style.display='none';tc.appendChild(p)});
for(const t in C)mkList(t);
const sp=$('pn-spam'),tl=el('div','tl');tl.appendChild(bt('Pindai ulang',scan));sp.appendChild(tl);const sb=el('div');sb.id='spbox';sp.appendChild(sb);
const pw=$('pn-watch');pw.appendChild(el('h3','','Pantau Obrolan Pengguna'));pw.appendChild(el('div','f','Ketik ID atau nama pengguna, lalu lihat semua chat pribadi, grup, chat global, dan komentarnya beserta lawan bicara.'));
const wt=el('div','tl');wt.style.marginTop='10px';const wi=el('input','si');wi.id='wq';wi.placeholder='ID (ARS-XXXXXX) atau nama...';wi.onkeydown=function(e){if(e.key==='Enter')wfind()};wt.appendChild(wi);wt.appendChild(bt('Cari',wfind));pw.appendChild(wt);
const wc=el('div','wc');wc.id='wc';pw.appendChild(wc);const wr=el('div');wr.id='wr';pw.appendChild(wr);
const tp=$('pn-tools'),tw=el('div','w');tw.appendChild(el('h3','','Akun ganda'));tw.appendChild(el('div','f','Periksa akun ganda (perangkat sama dan WA sama, atau nama dan tanggal lahir sama). Yang tertua dipertahankan.'));
const tl2=el('div','tl');tl2.style.marginTop='10px';tl2.appendChild(bt('Cek & hapus akun ganda',dupCek));tw.appendChild(tl2);const db=el('div');db.id='dupbox';tw.appendChild(db);tp.appendChild(tw);
const vw=el('div','w');vw.appendChild(el('h3','','Verifikasi data'));vw.appendChild(el('div','f','Memeriksa kesamaan data panel dan arsip: jumlah anggota, chat, komentar, serta data yatim (milik akun yang sudah dihapus). Bila ada selisih, tekan Bersihkan.'));const vl=el('div','tl');vl.style.marginTop='10px';vl.appendChild(bt('Verifikasi sekarang',function(){return vfCek(0)}));vw.appendChild(vl);const vb=el('div');vb.id='vfbox';vw.appendChild(vb);tp.appendChild(vw);
$('rlw').appendChild(bt('Muat ulang data',reload));$('lgw').appendChild(bt('Keluar',logout,'d'))}
/* ---- mulai ---- */
(function(){const k=$('k'),ey=$('ey'),g=$('gob');ey.innerHTML=EYE_ON;ey.onpointerdown=function(e){e.preventDefault()};
ey.onclick=function(){const sh=k.type==='password';k.type=sh?'text':'password';ey.innerHTML=sh?EYE_OFF:EYE_ON};
k.onkeydown=function(e){if(e.key==='Enter')g.click()};wrap(g,doLogin);
kvGet('k').then(async function(sv){if(!sv){showLogin('');return}K=sv;
try{const j=await api({act:'stats'});enter(j)}catch(e){if(e.message==='auth'){K='';await kvDel('k');showLogin('Kunci tersimpan tidak berlaku lagi.')}else{k.value=sv;K='';showLogin('Gagal terhubung. Tekan Masuk untuk mencoba lagi.')}}})})();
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
async function doDel(uid,nama){const t=prompt('HAPUS PERMANEN akun '+nama+' ('+uid+') beserta SEMUA datanya (chat, komentar, grup miliknya, like, dll) dari database. Tidak bisa dibatalkan, pengguna harus daftar ulang. Ketik HAPUS untuk melanjutkan:');if(t==null)return;if(t.trim().toUpperCase()!=='HAPUS'){toast('Dibatalkan: kata konfirmasi tidak cocok',1);return}
const j=await ap({act:'userdel',uid:uid,quiet:1});if(!j)return;for(const k in S)S[k].loaded=false;if(S[CUR])load(CUR,true);SCANNED=false;refreshStats();toast('Akun dihapus permanen')}
async function vfCek(fix){const b=document.getElementById('vfbox');b.textContent='Memeriksa...';const j=await ap({act:'verify',fix:fix?1:0});if(!j){b.textContent='Gagal memeriksa';return}b.textContent='';
const h=el('div','w'),t=j.tot;h.appendChild(el('div','f','Anggota (panel): '+t.users+' | hitungan arsip: '+j.uc+' | Chat: '+t.chat+' (global '+t.chat_g+', pribadi '+t.chat_p+', grup '+t.chat_grp+') | Komentar tampil: '+t.komentar+', disembunyikan: '+t.ksembunyi));
let bad=0;j.checks.forEach(function(c){const d=el('div','mg');d.appendChild(el('b','',c.k));d.appendChild(el('small','',c.n?c.n+' baris bermasalah':'OK'));if(c.n)bad+=c.n;h.appendChild(d)});
const ok=!bad&&j.uc===t.users&&j.sumok;h.appendChild(el('div',ok?'a':'x',ok?'SAMA: data panel dan arsip konsisten, tidak ada data tersisa.':'Ada selisih: '+bad+' baris data yatim.'));
if(j.fixed)h.appendChild(el('div','a','Dibersihkan: '+j.fixed+' baris.'));
if(bad)h.appendChild(bt('Bersihkan data bermasalah',async function(){if(!confirm('Hapus '+bad+' baris data yatim? Aman: hanya data milik akun/grup/pesan yang sudah tidak ada.'))return;await vfCek(1)},'d'));
b.appendChild(h);refreshStats()}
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
  h=h.replace('</script></body></html>',DUPJS+'</script></body></html>');
  return new Response(h,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store'}})}
 return res;
}};
export default{async fetch(req,env){try{return await MAIN.fetch(req,env)}catch(e){return J({e:'busy'},503)}}};
