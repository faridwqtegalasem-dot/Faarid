/* Sinkron 2 HP lewat Firebase (Auth + Realtime Database, REST, tanpa SDK) */
(function(){
const K='faarid_sync';
const KEY='AIzaSyCcwnkK-MDctdjAwss8PPJ4aMOhpaTgSgg',DB='https://faarid-5f2a2-default-rtdb.asia-southeast1.firebasedatabase.app';
let C={};try{C=JSON.parse(localStorage.getItem(K)||'{}')||{}}catch(e){}
const keep=()=>{try{localStorage.setItem(K,JSON.stringify(C))}catch(e){}};
let busy=false,again=false,tmr,err='',last=0;

const canon=v=>Array.isArray(v)?'['+v.map(canon).join(',')+']':v&&typeof v=='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}':JSON.stringify(v);
const keyOf=x=>String(x.id).replace(/\./g,'_');

window.syncStatus=()=>!C.rt?'Belum diaktifkan':err?err:last?'Aktif · terakhir '+new Date(last).toLocaleTimeString('id-ID'):'Aktif';
const refreshView=()=>{if(view=='setelan'&&!dg.open)render()};

async function api(url,opt){
  const ac=new AbortController(),limit=setTimeout(()=>ac.abort(),10000);
  let r,j;
  try{r=await fetch(url,Object.assign({cache:'no-store',signal:ac.signal},opt));j=await r.json().catch(()=>null);if(ac.signal.aborted)throw new Error('TIMEOUT')}
  finally{clearTimeout(limit)}
  if(!r.ok){const e=new Error((j&&j.error&&(j.error.message||j.error))||('HTTP '+r.status));e.status=r.status;throw e}
  return j;
}
async function token(){
  if(C.id&&Date.now()<C.exp)return C.id;
  const j=await api('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(C.key),{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'grant_type=refresh_token&refresh_token='+encodeURIComponent(C.rt)});
  C.id=j.id_token;C.rt=j.refresh_token;C.exp=Date.now()+(Number(j.expires_in)-60)*1000;keep();
  return C.id;
}

/* Gabungkan data HP ini dan data online. base = keadaan saat terakhir sinkron. */
function merge(remote){
  const rtx=(remote&&remote.tx)||{},rko=(remote&&remote.ko)||{},base=C.base||{},next={},patch={};
  let changed=false;
  /* catatan yang sudah digabung: hapus di semua HP */
  const rdel=(remote&&remote.del)||{};
  for(const k in rdel)if(!S.del[k]){S.del[k]=1;changed=true}
  const before=S.tx.length;
  S.tx=S.tx.filter(x=>!S.del[keyOf(x)]);
  const removed=S.tx.length<before;if(removed)changed=true;
  for(const k in S.del){if(rtx[k])patch['tx/'+k]=null;if(!rdel[k])patch['del/'+k]=true;next['del/'+k]='1'}
  const local=new Map(S.tx.map(x=>[keyOf(x),x]));
  for(const k of new Set([...local.keys(),...Object.keys(rtx)])){
    if(S.del[k])continue;
    const l=local.get(k),r=rtx[k],p='tx/'+k,ls=l&&canon(l),rs=r&&canon(r);
    if(l&&r){
      if(ls===rs)next[p]=ls;
      else if(ls!==base[p]){patch[p]=l;next[p]=ls}
      else{for(const f in l)delete l[f];Object.assign(l,r);next[p]=rs;changed=true}
    }else if(l){patch[p]=l;next[p]=ls}
    else{S.tx.push(r);next[p]=rs;changed=true}
  }
  const months=new Set([...Object.keys(S.ko),...Object.keys(rko),...Object.keys(base).filter(k=>k.startsWith('ko/')).map(k=>k.slice(3))]);
  for(const m of months){
    const p='ko/'+m,l=Number(S.ko[m])||0,has=m in rko,r=Number(rko[m])||0,b=base[p];
    if(has&&l===r)next[p]=String(l);
    else if(b===undefined?l!==0:String(l)!==b){patch[p]=l;next[p]=String(l)}
    else if(has){S.ko[m]=r;next[p]=String(r);changed=true}
  }
  return{patch,next,changed,removed};
}

const send=(url,body)=>api(url,{method:'PATCH',body,keepalive:body.length<20000});

async function sync(){
  if(!C.rt)return;
  if(busy){again=true;return}
  busy=true;
  try{
    const run=C.rt&&C.uid,url=C.db+'/users/'+C.uid+'.json?auth='+encodeURIComponent(await token());
    const out={},sent={};
    for(const x of S.tx){const p='tx/'+keyOf(x),v=canon(x);if((C.base||{})[p]!==v){out[p]=JSON.parse(v);sent[p]=v}}
    for(const k in S.del){const p='del/'+k;if((C.base||{})[p]!=='1'){out[p]=true;out['tx/'+k]=null;sent[p]='1'}}
    if(Object.keys(out).length){await send(url,JSON.stringify(out));if(C.uid!==run)return;C.base=Object.assign(C.base||{},sent);keep()}
    const remote=await api(url);
    if(!C.rt||C.uid!==run)return;
    const{patch,next,changed,removed}=merge(remote);
    if(removed&&dg.open&&dg.className=='rc')dg.close();
    const body=JSON.stringify(patch);
    if(changed){save();if(view!='catat'&&!dg.open){const y=scrollY;render();scrollTo(0,y)}}
    if(body!=='{}')await send(url,body);
    C.base=next;keep();err='';last=Date.now();
  }catch(e){
    err=!navigator.onLine?'Offline, menunggu internet':/TOKEN_EXPIRED|USER_|INVALID_REFRESH/.test(e.message)?'Perlu masuk ulang':e.status==401||e.status==403?'Ditolak: cek Rules database':'Gagal sinkron, akan dicoba lagi';
  }finally{
    busy=false;refreshView();
    if(again){again=false;soon()}
  }
}
const soon=()=>{clearTimeout(tmr);tmr=setTimeout(sync,0)};

async function login(key,db,email,pass){
  const j=await api('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:pass,returnSecureToken:true})});
  const same=C.uid===j.localId&&C.db===db;
  C={key,db,email,uid:j.localId,id:j.idToken,rt:j.refreshToken,exp:Date.now()+(Number(j.expiresIn)-60)*1000,base:same?C.base:{}};
  keep();err='';
}

function open(){
  const field=(id,label,type,val,ph)=>`<div class="fr"><div style="flex:1"><label>${label}</label><input id="${id}" type="${type}" value="${esc(val||'')}" placeholder="${ph}" autocapitalize="off" autocorrect="off" spellcheck="false"></div></div>`;
  if(C.rt)dlg(`<h3>Sinkron 2 HP</h3><p class="sm" style="margin:0 0 14px">${esc(C.email)}<br>${esc(syncStatus())}</p><div class="bt"><button class="b1" id="soff">Matikan</button><button class="b2" id="snow">Sinkron sekarang</button></div><div class="bt s" style="margin-top:8px"><button class="b1" data-a="cl">Tutup</button></div>`);
  else dlg(`<h3>Sinkron 2 HP</h3><p class="sm" style="margin:0 0 12px">Isi email dan password akun Firebase. Sama di kedua HP.</p>${field('sy_e','Email','email',C.email,'email akun Firebase')}${field('sy_p','Password','password','','password akun Firebase')}<p class="sm" id="sy_m" role="status"></p><div class="bt"><button class="b1" data-a="cl">Batal</button><button class="b2" id="son">Aktifkan</button></div>`);
}

document.addEventListener('click',async e=>{
  if(!e.target.closest)return;
  if(e.target.closest('[data-a="syn"]'))return open();
  const b=e.target.closest('#son,#soff,#snow');if(!b)return;
  if(b.id=='soff'){C={key:C.key,db:C.db,email:C.email};keep();err='';dg.close();render();return}
  if(b.id=='snow'){b.disabled=true;await sync();open();return}
  const v=id=>$('#'+id).value.trim(),say=m=>{$('#sy_m').textContent=m};
  const key=KEY,db=DB,email=v('sy_e'),pass=$('#sy_p').value;
  if(!key||!email||!pass)return say('Semua kolom harus diisi.');
  b.disabled=true;say('Menghubungkan...');
  try{
    await login(key,db,email,pass);
    await sync();dg.close();render();toast(err||'Sinkron aktif');
  }catch(x){
    b.disabled=false;
    say(/PASSWORD|EMAIL|CREDENTIAL/.test(x.message)?'Email atau password salah.':'Gagal terhubung. Cek internet dan isian.');
  }
});

addEventListener('faarid-save',()=>{if(C.rt)soon()});
addEventListener('online',soon);
document.addEventListener('visibilitychange',soon);
addEventListener('focus',soon);addEventListener('pageshow',soon);addEventListener('pagehide',sync);
setInterval(()=>{if(!document.hidden)sync()},5000);
soon();
})();
