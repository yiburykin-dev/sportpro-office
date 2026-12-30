/* Адаптер: даёт редактору интерфейс window.claude.use('db'|'assets'|'downloads'|'sample')
   поверх Supabase SPORTPRO OFFICE. Сессия общая с Office (тот же origin, localStorage). */
(function(){
const CFG_KEY='workspace-tables.cloud.supabase',SES_KEY='workspace-tables.cloud.session';
const DEF={url:'https://urzfbbtmkombzsmbmusw.supabase.co',key:'sb_publishable_B8lkp9aldgRNOl2ptdSPew_xrWCtx-n',workspace:'sportpro-main'};
const rd=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}};
let cfg=Object.assign({},DEF,rd(CFG_KEY)||{});cfg.url=String(cfg.url).replace(/\/+$/,'').replace(/\/rest\/v1$/i,'');
let ses=Object.assign({accessToken:'',refreshToken:'',expiresAt:0,userId:'',email:''},rd(SES_KEY)||{});
const rawSes=()=>{try{return localStorage.getItem(SES_KEY)||''}catch(e){return ''}};let sesRaw=rawSes();
const saveSes=s=>{ses=s;localStorage.setItem(SES_KEY,JSON.stringify(s));sesRaw=rawSes()};
// Вход общий на все вкладки. Его могли обновить или закрыть в другой вкладке: берём свежий, иначе старый ключ сбросит вход везде.
function syncSes(){const r=rawSes();if(r===sesRaw)return false;sesRaw=r;const was=ses.userId;ses=Object.assign({accessToken:'',refreshToken:'',expiresAt:0,userId:'',email:''},rd(SES_KEY)||{});if(was&&ses.userId&&ses.userId!==was)location.reload();return true}
const fromAuth=(r,email)=>({accessToken:r.access_token||'',refreshToken:r.refresh_token||'',expiresAt:Date.now()+(Number(r.expires_in)||3600)*1000,userId:(r.user&&r.user.id)||'',email:(r.user&&r.user.email)||email||''});
async function auth(path,body){const r=await fetch(cfg.url+'/auth/v1/'+path,{method:'POST',headers:{apikey:cfg.key,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const t=await r.text();if(!r.ok)throw new Error(t||r.status);return t?JSON.parse(t):null}
let loginP=null;
function loginUI(){return loginP||(loginP=new Promise(ok=>{
  const d=document.createElement('div');d.style.cssText='position:fixed;inset:0;background:rgba(20,30,50,.55);display:grid;place-items:center;z-index:99999;font:14px system-ui';
  const inp='padding:9px 11px;border:1px solid var(--line);border-radius:8px;font:inherit;background:var(--card);color:var(--ink)';
  d.innerHTML='<form style="background:var(--card);color:var(--ink);padding:24px;border-radius:12px;width:min(340px,92vw);display:grid;gap:12px;font:14px/1.45 system-ui,sans-serif"><img src="../assets/kp-logo.png" alt="SPORTPRO" style="width:200px;margin:0 auto"><b style="font-size:17px;font-weight:600;text-align:center">Вход в Office</b><input name=e type=email autocomplete="username" placeholder="Email" required style="'+inp+'"><input name=p type=password autocomplete="current-password" placeholder="Пароль" required style="'+inp+'"><div class=er style="color:#b3261e;min-height:1em;font-size:12px"></div><button style="padding:10px;background:var(--acc);color:var(--on);border:0;border-radius:8px;cursor:pointer">Войти</button></form>';
  document.body.appendChild(d);const f=d.querySelector('form');
  f.onsubmit=async ev=>{ev.preventDefault();try{const r=await auth('token?grant_type=password',{email:f.e.value.trim(),password:f.p.value});saveSes(fromAuth(r,f.e.value.trim()));d.remove();loginP=null;ok()}catch(e){f.querySelector('.er').textContent='Не удалось войти: проверьте email и пароль'}}}))}
async function token(){syncSes();
  if(ses.accessToken&&ses.refreshToken&&ses.expiresAt&&Date.now()>ses.expiresAt-60000){
    try{const r=await auth('token?grant_type=refresh_token',{refresh_token:ses.refreshToken});saveSes(fromAuth(r,ses.email))}catch(e){if(e instanceof TypeError)throw e;if(!syncSes())saveSes({accessToken:'',refreshToken:'',expiresAt:0,userId:'',email:''})}}
  if(!ses.accessToken){await loginUI()}
  return ses.accessToken}
async function sb(path,opt={}){
  for(let t=0;t<2;t++){const tk=await token();
    const r=await fetch(cfg.url+path,Object.assign({},opt,{headers:Object.assign({apikey:cfg.key,Authorization:'Bearer '+tk,'Content-Type':'application/json'},opt.headers||{})}));
    if(r.status===401&&t===0){if(!syncSes())saveSes({accessToken:'',refreshToken:'',expiresAt:0,userId:'',email:''});continue}
    return r}}
const WS=()=>cfg.workspace,T='/rest/v1/sportpro_floor_plans';
let force=false;const ver={};   // id → последняя известная версия
let held=null;  // открытый план: его версию фиксируем при открытии, иначе правки коллеги затирались бы без вопроса
const err=(code,message)=>Object.assign(new Error(message||code),{code,message:message||code});

const db={
  collection(){let lim=200;const q={
    orderBy(){return q},limit(n){lim=n;return q},
    onSnapshot(cb,ecb){let stop=false,timer=null,last=null;
      const pull=async()=>{try{
        // Планы тяжёлые: сначала сверяем только номера версий, сами планы берём, если что-то изменилось.
        if(last&&!force){const l=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&deleted_at=is.null&select=id,version&order=updated_at.desc&limit='+lim);
          if(l.ok&&(await l.json()).map(x=>x.id+':'+x.version).join()===last)return}
        const r=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&deleted_at=is.null&select=id,name,plan,version,updated_at,updated_by&order=updated_at.desc&limit='+lim);
        if(!r.ok)throw err('http_'+r.status,await r.text());const rows=await r.json();
        rows.forEach(x=>{if(x.id!==held)ver[x.id]=x.version});const sig=rows.map(x=>x.id+':'+x.version).join();
        if(sig!==last||force){force=false;last=sig;cb({docs:rows.map(x=>({id:x.id,data:()=>({name:x.name,updatedAt:x.updated_at,by:x.updated_by||'',plan:x.plan,version:x.version})}))})}
      }catch(e){if(ecb)ecb(e)}};
      pull();timer=setInterval(()=>{if(!stop&&!document.hidden)pull()},15000);
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)pull()});
      return()=>{stop=true;clearInterval(timer)}}};return q},
  doc(path){const id=String(path).split('/').pop();return{
    async set(d,o={}){const row={name:d.name||'',plan:d.plan,updated_by:ses.email||'',updated_at:new Date().toISOString()};
      if(ver[id]!=null){ // обновление с проверкой версии
        const f=o.force?'':'&version=eq.'+ver[id];
        const r=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&id=eq.'+encodeURIComponent(id)+f,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(Object.assign(row,{version:(ver[id]||0)+1,deleted_at:null}))});
        if(!r.ok)throw err('http_'+r.status,await r.text());const rows=await r.json();
        if(!rows.length)throw err('conflict','Проект изменил коллега');ver[id]=rows[0].version;return}
      const r=await sb(T,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(Object.assign(row,{workspace_id:WS(),id,version:1}))});
      if(r.status===409)throw err('conflict','Проект с таким номером уже есть');
      if(!r.ok)throw err('http_'+r.status,await r.text());const rows=await r.json();ver[id]=rows[0].version},
    async delete(){const r=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&id=eq.'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify({deleted_at:new Date().toISOString(),updated_by:ses.email||''})});if(!r.ok)throw err('http_'+r.status);force=true}}}
};

const assets={
  async upload(blob){const ext=(blob.type||'').includes('png')?'png':'jpg';const name=Date.now().toString(36)+Math.random().toString(36).slice(2,7)+'.'+ext;const path=WS()+'/'+name;
    const r=await sb('/storage/v1/object/plan-assets/'+path,{method:'POST',headers:{'Content-Type':blob.type||'image/jpeg','x-upsert':'false'},body:blob});
    if(!r.ok)throw err('upload_failed','Не удалось загрузить файл: '+r.status);return{id:path,url:'sb:'+path}}};
window.__sbBlob=async src=>{const p=String(src).replace(/^sb:/,'');const r=await sb('/storage/v1/object/authenticated/plan-assets/'+p);if(!r.ok)throw err('download_failed',''+r.status);return r.blob()};

const downloads={async save({filename,data}){const b=data instanceof Blob?data:new Blob([data],{type:/\.json$/i.test(filename)?'application/json':/\.svg$/i.test(filename)?'image/svg+xml':'application/octet-stream'});
  const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500)}};


const b64=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]);r.onerror=no;r.readAsDataURL(b)});
let aiOk=null;
const sample={
  async limits(){return{images:true}},
  async json(prompt,o={}){
    const images=[];for(const b of (o.images||[]))images.push({type:b.type||'image/jpeg',data:await b64(b)});
    const r=await sb('/functions/v1/plan-ai',{method:'POST',body:JSON.stringify({prompt,images}),signal:o.signal});
    const d=await r.json().catch(()=>({}));
    if(!r.ok||d.error)throw err('ai_failed',d.error||('Ошибка ИИ '+r.status));
    const t=String(d.text||'');const a=t.indexOf('{'),z=t.lastIndexOf('}');
    if(a<0||z<a)throw err('ai_bad','ИИ вернул ответ не в том формате');
    try{return JSON.parse(t.slice(a,z+1))}catch(e){throw err('ai_bad','ИИ вернул повреждённый ответ, попробуйте ещё раз')}}};
const probe=async()=>{try{const r=await sb('/functions/v1/plan-ai',{method:'OPTIONS'});return r.ok}catch(e){return false}};

const archive={
  async list(){const r=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&deleted_at=gt.2001-01-01&select=id,name,deleted_at,updated_by&order=deleted_at.desc');
    if(!r.ok)throw err('http_'+r.status,await r.text());return r.json()},
  async restore(id){const r=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&id=eq.'+encodeURIComponent(id),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({deleted_at:null,updated_at:new Date().toISOString()})});
    if(!r.ok)throw err('http_'+r.status,await r.text());const rows=await r.json();if(!rows.length)throw err('gone','Проект уже удалён окончательно');ver[id]=rows[0].version;force=true},
  // Навсегда: содержимое стираем сразу, дата 2000 года убирает запись из архива, а ночная очистка (supabase/planner-archive.sql) удаляет и её.
  async purge(id){const r=await sb(T+'?workspace_id=eq.'+encodeURIComponent(WS())+'&id=eq.'+encodeURIComponent(id)+'&deleted_at=not.is.null',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({name:'',plan:{},deleted_at:'2000-01-01T00:00:00Z',updated_by:ses.email||''})});
    if(!r.ok)throw err('http_'+r.status,await r.text());if(!(await r.json()).length)throw err('gone','его уже восстановили или удалили')}};
window.claude={use:async n=>{if(n==='sample'){if(aiOk===null)aiOk=await probe();if(!aiOk)throw err('unavailable','ИИ не подключён');return sample}if(n==='db')return db;if(n==='assets')return assets;if(n==='downloads')return downloads;throw err('unavailable','Недоступно: '+n)},
  // Подсказки контрагентов: база клиентов и организации из КП.
  clients:async()=>{const w='workspace_id=eq.'+encodeURIComponent(WS()),get=async p=>{try{const r=await sb('/rest/v1/'+p);return r.ok?await r.json():[]}catch(e){return[]}};
    const [c,k]=await Promise.all([get('sportpro_clients?'+w+'&deleted_at=is.null&select=name&order=name&limit=1000'),get('sportpro_kp?'+w+'&select=client&order=num.desc&limit=1000')]);
    const m=new Map();[...c.map(x=>x.name),...k.map(x=>x.client)].forEach(n=>{n=String(n||'').replace(/\s+/g,' ').trim();if(n&&!m.has(n.toLowerCase()))m.set(n.toLowerCase(),n)});return[...m.values()].sort((a,b)=>a.localeCompare(b,'ru'))},
  // Администратор: роль «Владелец» в разделе «Доступ».
  owner:()=>{const a=rd('workspace-tables.access');return !!(a&&ses.userId&&a.userId===ses.userId&&a.role==='owner')},
  hold:(id,v)=>{held=id;if(id&&v!=null)ver[id]=v},version:id=>ver[id]||0,
  archive,who:()=>ses.email,readOnly:/[?&]ro=1/.test(location.search)};
})();
