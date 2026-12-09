/* Agenda — app instalável (PWA) ligado direto ao Google Agenda.
   Funciona sem internet: guarda a semana no aparelho e põe o que você marca numa fila,
   que vai para o Google sozinha quando a conexão volta. */
{
const CID = (window.AGENDA_CONFIG || {}).clientId || '';
const SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const CATS = {
 drone:{n:'Drone',c:'var(--drone)',color:'10',f:[['cliente','Cliente / fazenda','text'],['cultura','Cultura','sel:Soja,Milho,Arroz,Trigo,Pastagem,Fumo,Outra'],['area','Área (ha)','number'],['produto','Produto / calda','text']],t:v=>`Drone · ${v.cliente||'Aplicação'}${v.cultura&&!norm(v.cliente).includes(norm(v.cultura))?' — '+v.cultura:''}${v.area?' — '+v.area+' ha':''}`},
 cons:{n:'Consultório',c:'var(--cons)',color:'7',f:[['cliente','Clínica / dentista','text'],['equip','Equipamento','sel:Cadeira odontológica,Autoclave,Compressor,Sugador / bomba a vácuo,Raio-X,Fotopolimerizador,Outro'],['servico','Serviço','sel:Preventiva,Corretiva,Instalação,Orçamento']],t:v=>`Consultório · ${v.cliente||'Manutenção'}${v.equip&&!same(v.equip,v.cliente)?' — '+v.equip:''}`},
 som:{n:'Som / Evento',c:'var(--som)',color:'3',f:[['cliente','Evento / contratante','text'],['tipo','Tipo','sel:Casamento,Aniversário,Formatura,Baile,Empresa,Festa da comunidade,Outro'],['montagem','Montagem às','time']],t:v=>`Som · ${v.cliente||v.tipo||'Evento'}${v.tipo&&v.cliente&&!same(v.tipo,v.cliente)?' — '+v.tipo:''}`},
 fam:{n:'Família',c:'var(--fam)',color:'6',f:[['cliente','O quê','text'],['quem','Quem vai','text']],t:v=>v.cliente||'Família'},
 out:{n:'Outros',c:'var(--out)',color:'8',f:[['cliente','O quê','text']],t:v=>v.cliente||'Compromisso'}
};
const COLOR2CAT={10:'drone',2:'drone',7:'cons',9:'cons',3:'som',1:'som',6:'fam',4:'fam',5:'fam'};
const WD=['dom','seg','ter','qua','qui','sex','sáb'],WDL=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'],MES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const MESF=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const p2=n=>String(n).padStart(2,'0');
const ymd=d=>`${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
const pdate=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addD=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const hm=d=>`${p2(d.getHours())}:${p2(d.getMinutes())}`;
const today=()=>{const t=new Date();return new Date(t.getFullYear(),t.getMonth(),t.getDate())};
const startOfWeek=d=>{const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());x.setDate(x.getDate()-((x.getDay()+6)%7));return x};
const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};

let mode=LS.get('ag.mode',null), cal=LS.get('ag.cal','primary'), people=LS.get('ag.people',[]), hidden=LS.get('ag.hidden',{});
let sel=today(), wk=startOfWeek(sel), server=[], fetchedAt=0, events=[], editing=null, cat='drone', draft=null, lastSaved=null;
let tc=null, needAuth=false, netDown=!navigator.onLine, account=LS.get('ag.account','');

/* ---------- eventos do Google → modelo da tela ---------- */
function parse(e){
  const allDay=!e.start?.dateTime&&!!e.start?.date;
  const s=allDay?pdate(e.start.date):new Date(e.start?.dateTime);
  const en=allDay?pdate(e.end?.date||e.start.date):new Date(e.end?.dateTime||e.start?.dateTime);
  const desc=String(e.description||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'');
  let c=(desc.match(/#agenda-(\w+)/)||[])[1];
  if(!CATS[c]){const t=String(e.summary||'');c=/^Drone ·/.test(t)?'drone':/^Consultório ·/.test(t)?'cons':/^Som ·/.test(t)?'som':(COLOR2CAT[e.colorId]||'out')}
  const kv={};desc.split('\n').forEach(l=>{const m=l.match(/^([^:#]{2,24}):\s*(.+)$/);if(m)kv[m[1].trim()]=m[2].trim()});
  const guests=(Array.isArray(e.attendees)?e.attendees:[]).filter(a=>a&&a.email&&!a.self&&!a.organizer).map(a=>String(a.email).toLowerCase());
  return {id:e.id,title:String(e.summary||'(sem título)'),s,e:en,allDay,loc:String(e.location||''),kv,cat:c,priv:e.visibility==='private',rec:!!(e.recurringEventId||e.recurrence),guests,pending:!!e._pending,raw:e};
}
async function composite(base){
  const ops=await obAll().catch(()=>[]);const idmap=(await kvGet('idmap').catch(()=>null))||{};
  let list=base.map(e=>({...e}));
  for(const op of ops){
    if((op.cal||'primary')!==cal)continue;
    if(op.op==='create'){if(!list.some(e=>e.id===idmap[op.tmpId]))list.push({...op.body,id:op.tmpId,_pending:true})}
    else{const id=idmap[op.id]||op.id;
      if(op.op==='patch'){const e=list.find(x=>x.id===id||x.id===op.id);if(e){Object.assign(e,op.body,{_pending:true})}}
      else list=list.filter(x=>x.id!==id&&x.id!==op.id)}
  }
  return list.map(parse);
}
let upRaw=[],upcoming=[];
async function refreshView(){
  events=await composite(server);
  const now=new Date();upcoming=(await composite(upRaw)).filter(x=>x.e>now).sort((a,b)=>a.s-b.s);
  render();renderNext();updSync();
}
/* ---------- Próximos: o próximo dia de agenda em destaque ---------- */
function dayLabel(d){const n=Math.round((d-today())/864e5);const base=`${WDL[d.getDay()]}, ${d.getDate()} ${MES[d.getMonth()]}`;
  const far=d.getFullYear()!==today().getFullYear()?` de ${d.getFullYear()}`:'';
  return n===0?['Hoje',base]:n===1?['Amanhã',base]:[base+far,n<7?`daqui a ${n} dias`:n<14?'semana que vem':n<60?`daqui a ${Math.round(n/7)} semanas`:`daqui a ${Math.round(n/30.4)} meses`]}
function renderNext(){
  const el=$('next'),T=today(),groups=[];
  for(const x of upcoming){const d=x.s<T?T:new Date(x.s.getFullYear(),x.s.getMonth(),x.s.getDate());const k=ymd(d);
    let g=groups.find(g=>g.k===k);if(!g){if(groups.length>=4)break;g={k,d,items:[]};groups.push(g)}g.items.push(x)}
  if(!groups.length){el.innerHTML=`<div class="nx-lab">Próximos</div><p class="nx-empty">Nada agendado nos próximos 90 dias.${mode==='google'&&!upAt?' (carregando…)':''}</p>`;return}
  const row=x=>`<button class="nx-row" data-id="${esc(x.id)}" style="--c:${CATS[x.cat].c}"><i></i><b>${x.allDay?'Dia todo':hm(x.s)}</b><span>${esc(x.title)}${x.loc?' · '+esc(x.loc):''}</span>${x.pending?'<em>na fila</em>':''}</button>`;
  const [g0,...rest]=groups,[a,b]=dayLabel(g0.d);
  el.innerHTML=`<div class="nx-lab">Próximo dia de agenda</div><button class="nx-day" data-d="${g0.k}">${esc(a)}<small>${esc(b)} · ${g0.items.length} ${g0.items.length>1?'compromissos':'compromisso'}</small></button>
    ${g0.items.map(row).join('')}
    ${rest.length?`<div class="nx-more">${rest.map(g=>{const [a,b]=dayLabel(g.d);return `<button class="nx-h" data-d="${g.k}">${esc(a)} · ${esc(b)}</button>${g.items.map(row).join('')}`}).join('')}</div>`:''}`;
}
function evsOn(d){const a=d,b=addD(d,1);return events.filter(x=>x.s<b&&(x.e>a||(+x.e===+x.s&&x.s>=a))).filter(x=>!hidden[x.cat]).sort((x,y)=>(y.allDay-x.allDay)||(x.s-y.s))}
const nameOf=m=>people.find(p=>p.email===m)?.nome||m;

/* ---------- desenho ---------- */
function renderWeek(){
  const t=ymd(today());let h=`<button class="nav" id="wp" aria-label="Semana anterior">‹</button>`;
  for(let i=0;i<7;i++){const d=addD(wk,i),k=ymd(d);const cs=[...new Set(evsOn(d).map(x=>x.cat))];
    h+=`<button class="day${k===t?' today':''}${k===ymd(sel)?' sel':''}" data-d="${k}" aria-label="${WDL[d.getDay()]} ${d.getDate()}"><small>${WD[d.getDay()]}</small><strong>${d.getDate()}</strong><span class="dots">${cs.map(c=>`<i style="--c:${CATS[c].c}"></i>`).join('')}</span></button>`}
  $('week').innerHTML=h+`<button class="nav" id="wn" aria-label="Próxima semana">›</button>`;
  const e=addD(wk,6);$('sub').textContent=`${wk.getDate()} ${MES[wk.getMonth()]} a ${e.getDate()} ${MES[e.getMonth()]} de ${e.getFullYear()}`;
}
function renderChips(){$('chips').innerHTML=Object.entries(CATS).map(([k,c])=>`<button class="chip" data-c="${k}" style="--c:${c.c}" aria-pressed="${!hidden[k]}">${c.n}</button>`).join('')}
function renderList(){
  let h='';const t=ymd(today());
  for(let i=0;i<7;i++){const d=addD(wk,i),k=ymd(d),L=evsOn(d);
    h+=`<div class="dh${k===ymd(sel)?' isel':''}" id="d-${k}"><h2>${WDL[d.getDay()]}, ${d.getDate()} ${MES[d.getMonth()]}</h2><span>${k===t?'hoje · ':''}${L.length?L.length+(L.length>1?' compromissos':' compromisso'):''}</span></div>`;
    h+=L.length?L.map(x=>{const C=CATS[x.cat];const sub=[x.loc,x.kv['Montagem às']?'montagem '+x.kv['Montagem às']:'',x.guests.length?'com '+x.guests.map(nameOf).join(', '):''].filter(Boolean).join(' · ');
      return `<button class="ev" data-id="${esc(x.id)}" style="--c:${C.c}"><div class="tm">${x.allDay?'Dia<small>inteiro</small>':hm(x.s)+`<small>até ${hm(x.e)}</small>`}</div><div class="bd"><span class="tag">${C.n}${x.priv?' · particular':''}${x.rec?' · repete':''}</span>${x.pending?` <span class="tag pend">· ${mode==='demo'?'só neste aparelho':'aguardando envio'}</span>`:''}<h3>${esc(x.title)}</h3>${sub?`<p>${esc(sub)}</p>`:''}</div></button>`}).join(''):`<div class="free">Livre</div>`}
  $('list').innerHTML=h;
}
function render(){renderWeek();renderChips();renderList()}

/* ---------- barra de sincronização ---------- */
async function updSync(){
  const ops=await obAll().catch(()=>[]);const n=ops.length;const s=$('sync');let cls='',txt='',btn='';
  const errs=(await kvGet('errors').catch(()=>null))||[];
  if(mode==='demo'){cls='wait';txt='Modo teste: o que marcar fica só neste aparelho.';btn='<button class="btn" id="sLogin">Entrar com Google</button>'}
  else if(needAuth){cls='wait';txt=n?`${n} ${n>1?'compromissos aguardando':'compromisso aguardando'} — reconecta no próximo toque`:'Reconecta ao Google no próximo toque';btn='<button class="btn" id="sLogin">Sincronizar</button>'}
  else if(netDown||(!navigator.onLine)){cls='wait';txt=n?`Sem internet · ${n} ${n>1?'compromissos':'compromisso'} na fila, vão sozinhos quando a conexão voltar`:'Sem internet · mostrando a última versão salva'+(fetchedAt?' ('+hm(new Date(fetchedAt))+')':'')}
  else if(n){cls='wait';txt=`Enviando ${n}…`}
  else txt='Tudo no Google Agenda'+(fetchedAt?' · atualizado às '+hm(new Date(fetchedAt)):'');
  if(errs.length){cls='err';txt=`O Google recusou: ${errs.map(e=>(e.title?e.title+' — ':'')+e.msg).join('; ')}`;btn='<button class="btn" id="sErrOk">Ok</button>'}
  s.className='sync '+cls;s.innerHTML=`<i></i><span>${esc(txt)}</span>${btn}`;
}

/* ---------- Google: login e leitura ---------- */
function loadGis(){return new Promise((ok,no)=>{if(window.google?.accounts?.oauth2)return ok();const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=ok;s.onerror=no;document.head.appendChild(s)})}
async function initGis(){
  if(!CID||tc)return;
  try{await loadGis();tc=google.accounts.oauth2.initTokenClient({client_id:CID,scope:SCOPES,callback:onToken,error_callback:e=>{const m=$('lgMsg');m.textContent=e?.type==='popup_closed'?'A janela do Google foi fechada antes de terminar.':'Não deu para entrar: '+(e?.message||e?.type||'erro');m.className='msg on'}})}catch(e){}
}
let tokenExp=0,renewing=false;
function signIn(prompt){
  // Com a conta já lembrada e as permissões já dadas, o Google só pisca e fecha: não pede e-mail.
  const opts={prompt:prompt??'',include_granted_scopes:true};if(account)opts.login_hint=account;
  renewing=true;setTimeout(()=>{renewing=false},15000);
  if(!tc){initGis().then(()=>tc&&tc.requestAccessToken(opts));return}
  tc.requestAccessToken(opts);
}
async function onToken(r){
  renewing=false;
  if(r.error){const m=$('lgMsg');m.textContent='Não deu para entrar: '+r.error;m.className='msg on';return}
  tokenExp=Date.now()+(+r.expires_in||3600)*1000;
  await kvSet('token',{access:r.access_token,exp:tokenExp});
  needAuth=false;mode='google';LS.set('ag.mode','google');showApp();
  if(!account){try{const j=await api('/users/me/calendarList/primary');account=j.id;LS.set('ag.account',account)}catch(e){}}
  await trySync();await loadWeek();
}
async function api(path,params){
  const t=await kvGet('token');if(!t||t.exp<Date.now()+30000)throw{code:'auth'};
  let r;try{r=await fetch(AG_API+path+(params?'?'+new URLSearchParams(params):''),{headers:{Authorization:'Bearer '+t.access}})}catch(e){throw{code:'offline'}}
  if(r.status===401){tokenExp=0;throw{code:'auth'}}if(!r.ok)throw{code:'http',status:r.status};return r.json();
}
let loadSeq=0;
async function loadWeek(){
  const key=`wk:${cal}:${ymd(wk)}`,seq=++loadSeq;
  const c=await kvGet(key).catch(()=>null),u=await kvGet('up:'+cal).catch(()=>null);if(seq!==loadSeq)return;
  server=c?c.items:[];fetchedAt=c?c.at:0;upRaw=u?u.items:[];upAt=u?u.at:0;await refreshView();
  if(mode!=='google')return;
  try{const [j,up]=await Promise.all([
      api(`/calendars/${encodeURIComponent(cal)}/events`,{timeMin:wk.toISOString(),timeMax:addD(wk,7).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'250'}),
      api(`/calendars/${encodeURIComponent(cal)}/events`,{timeMin:new Date().toISOString(),timeMax:addD(today(),90).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'40'})]);
    if(seq!==loadSeq)return;server=j.items||[];upRaw=up.items||[];fetchedAt=upAt=Date.now();netDown=false;
    await kvSet(key,{items:server,at:fetchedAt});await kvSet('up:'+cal,{items:upRaw,at:upAt});await refreshView()}
  catch(e){if(e.code==='auth')needAuth=true;else if(e.code==='offline')netDown=true;updSync()}
}
let upAt=0;
async function trySync(){
  if(mode!=='google'){updSync();return}
  const r=await flushOutbox();
  if(r.status==='auth')needAuth=true;else if(r.status==='offline')netDown=true;else if(r.status==='ok')netDown=false;
  if(r.status==='auth'||r.status==='offline'){try{const reg=await navigator.serviceWorker?.ready;await reg?.sync?.register('outbox')}catch(e){}}
  if(r.sent)await loadWeek();else updSync();
}
async function enqueue(op){
  op.cal=cal;
  if(op.op!=='create'&&String(op.id).startsWith('tmp-')){
    const ops=await obAll();const c=ops.find(o=>o.op==='create'&&o.tmpId===op.id);
    if(c){if(op.op==='delete')await obDel(c.k);else{Object.assign(c.body,op.body);c.title=op.title;await obPut(c)}await refreshView();trySync();return}
  }
  await obAdd(op);await refreshView();trySync();
}
function goWeek(d){const n=startOfWeek(d);const ch=+n!==+wk;wk=n;if(ch)loadWeek();else render()}

/* ---------- pessoas ---------- */
const savePeople=()=>LS.set('ag.people',people);
const defaultsFor=c=>people.filter(p=>(p.areas||[]).includes(c)).map(p=>p.email);
function pplChips(selected,id){
  const el=$(id);if(!people.length){el.innerHTML=`<span class="note">Ninguém cadastrado. Em <b>Ajustes</b> você adiciona família e equipe.</span>`;return}
  el.innerHTML=people.map(p=>`<button type="button" class="pp" data-m="${esc(p.email)}" aria-pressed="${selected.includes(p.email)}">${esc(p.nome)}<small>${p.grupo==='eq'?'equipe':'família'}</small></button>`).join('');
}
const pickedIn=id=>[...$(id).querySelectorAll('.pp[aria-pressed=true]')].map(b=>b.dataset.m);
function renderPeople(){
  $('pList').innerHTML=people.length?people.map(p=>`<div class="prow"><div><b>${esc(p.nome)}</b> <span>· ${p.grupo==='eq'?'equipe':'família'} · ${esc(p.email)}</span></div><button type="button" class="btn dang" data-rm="${esc(p.id)}">Remover</button>
    <div class="ar"><span class="note" style="align-self:center">Vai junto em:</span>${Object.entries(CATS).filter(([k])=>k!=='out').map(([k,c])=>`<button type="button" class="pp" data-pa="${esc(p.id)}" data-c="${k}" aria-pressed="${(p.areas||[]).includes(k)}">${c.n}</button>`).join('')}</div></div>`).join('')
    :`<p class="note">Nenhuma pessoa ainda.</p>`;
}
function addPerson(ev){
  ev.preventDefault();const nome=$('pNome').value.trim(),email=$('pMail').value.trim().toLowerCase(),grupo=$('pGrupo').value,m=$('pMsg');
  if(!nome||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){m.textContent='Confira o nome e o e-mail.';m.className='msg on';return}
  if(people.some(p=>p.email===email)){m.textContent='Esse e-mail já está na lista.';m.className='msg on';return}
  people.push({id:'p'+Date.now().toString(36),nome,email,grupo,areas:grupo==='fam'?['fam']:[]});people.sort((a,b)=>a.nome.localeCompare(b.nome));savePeople();
  $('pNome').value='';$('pMail').value='';m.className='msg';renderPeople();render();$('pNome').focus();
}
async function openCfg(){
  renderPeople();$('pMsg').className='msg';$('cAcc').textContent=mode==='demo'?'Modo teste, sem conta.':(account?'Conectado como '+account:'Conectado ao Google.');
  $('bOut').textContent=mode==='demo'?'Sair do modo teste':'Sair';$('cfg').classList.add('on');
  const s=$('cCal');s.value=cal;
  if(mode==='google'){try{const j=await api('/users/me/calendarList',{minAccessRole:'writer'});const items=j.items||[];
    s.innerHTML=items.map(c=>`<option value="${esc(c.id)}">${esc(c.primary?'Minha agenda ('+c.id+')':(c.summaryOverride||c.summary||c.id))}</option>`).join('');s.value=items.some(c=>c.id===cal)?cal:(items.find(c=>c.primary)?.id||'primary');LS.set('ag.calList',items.map(c=>({id:c.id,primary:!!c.primary,summary:c.summary})))}catch(e){}}
}

/* ---------- entrada rápida (lida no próprio celular, funciona sem internet) ---------- */
const KW={drone:/\b(drone|aplica\w*|pulveriz\w*|soja|milho|arroz|trigo|fumo|pastagem|lavoura|hectare\w*|\d+\s*ha|fungicida|herbicida|inseticida|dessec\w*)\b/,
 cons:/\b(consultorio|clinica|dentista|odonto\w*|autoclave|compressor|cadeira|sugador|raio.?x|fotopolimeriz\w*|dra?\.?)\b/,
 som:/\b(casamento|aniversario|formatura|baile|festa|evento|show|som|sonoriza\w*|debutante|15 anos|bodas|confraterniza\w*)\b/,
 fam:/\b(familia|escola|medico|consulta|almoco|janta|jantar|filh[oa]s?|esposa|mae|pai|vo|missa|viagem)\b/};
function localParse(txt){
  let n=norm(' '+txt.trim()+' '),d=null,ini=null,fim=null,guests=[],m;const T=today();
  people.forEach(p=>{const nm=norm(p.nome).split(' ')[0];if(nm&&new RegExp('\\b'+nm.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b').test(n)){guests.push(p.email);n=n.replace(new RegExp('\\b(com |e )?'+nm+'\\b','g'),' ')}});
  n=n.replace(/\bcom\s*$/,' ');
  if(m=n.match(/\b(?:dia\s*)?(\d{1,2})[\/\-. ](\d{1,2})(?:[\/\-. ](\d{2,4}))?\b/)){let y=m[3]?+m[3]:T.getFullYear();if(y<100)y+=2000;d=new Date(y,+m[2]-1,+m[1]);if(!m[3]&&d<T)d.setFullYear(y+1);n=n.replace(m[0],' § ')}
  else if(m=n.match(/\b(?:dia\s*)?(\d{1,2})\s*de\s*([a-zç]+)(?:\s*de\s*(\d{4}))?/)){const mi=MESF.findIndex(x=>norm(x).startsWith(m[2].slice(0,3)));if(mi>=0){let y=m[3]?+m[3]:T.getFullYear();d=new Date(y,mi,+m[1]);if(!m[3]&&d<T)d.setFullYear(y+1);n=n.replace(m[0],' § ')}}
  else if(m=n.match(/\bdepois de amanha\b/)){d=addD(T,2);n=n.replace(m[0],' § ')}
  else if(m=n.match(/\bamanha\b/)){d=addD(T,1);n=n.replace(m[0],' § ')}
  else if(m=n.match(/\bhoje\b/)){d=T;n=n.replace(m[0],' § ')}
  else if(m=n.match(/\b(?:(?:na|no|nesta|neste|proxima|proximo)\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira)?\b/)){const wi=['domingo','segunda','terca','quarta','quinta','sexta','sabado'].indexOf(m[1]);d=addD(T,(wi-T.getDay()+7)%7||7);n=n.replace(m[0],' § ')}
  else if(m=n.match(/\bdia\s*(\d{1,2})\b/)){d=new Date(T.getFullYear(),T.getMonth(),+m[1]);if(d<T)d.setMonth(d.getMonth()+1);n=n.replace(m[0],' § ')}
  const H=s=>{const x=s.match(/(\d{1,2})(?:[:h](\d{2}))?/);return p2(Math.min(+x[1],23))+':'+p2(+(x[2]||0))};
  if(m=n.match(/\b(?:das|de)\s*(\d{1,2}(?:[:h]\d{2})?)\s*h?\s*(?:as|a|ate)\s*(\d{1,2}(?:[:h]\d{2})?)\s*h?\b/)){ini=H(m[1]);fim=H(m[2]);n=n.replace(m[0],' § ')}
  else if(m=n.match(/\b(?:as|a partir das)?\s*(\d{1,2})(?::(\d{2})|h(\d{2})?)\b/)){ini=H(m[1]+':'+(m[2]||m[3]||'00'));n=n.replace(m[0],' § ')}
  else if(m=n.match(/\b(?:as|a partir das)\s+(\d{1,2})\b/)){ini=H(m[1]);n=n.replace(m[0],' § ')}
  const pm=x=>x&&+x.slice(0,2)<12?p2(+x.slice(0,2)+12)+x.slice(2):x;
  if(/\b(da|de)\s+(noite|tarde)\b/.test(n)){ini=pm(ini);if(fim&&fim<ini)fim=pm(fim)}
  n=n.replace(/\b(da|de)\s+(noite|tarde|manha)\b/g,' ');
  let c='out';for(const k of ['drone','cons','som','fam'])if(KW[k].test(n)){c=k;break}
  const vals={};
  if(m=n.match(/(\d+(?:[.,]\d+)?)\s*(?:ha|hectares?)\b/)){vals.area=m[1].replace(',','.');n=n.replace(m[0],' ')}
  // o que vem antes da data/hora é o título; o que vem depois é o local ("casamento dia 14 11 2027 tatek")
  const orig=txt.trim(),cl=s=>s.replace(/§/g,' ').replace(/\s+/g,' ').trim();
  const whole=cl(n),cut=n.indexOf('§'),before=cut<0?whole:cl(n.slice(0,cut)),after=cut<0?'':cl(n.slice(cut));
  let loc='',title;const lm=whole.match(/\b(?:em|no|na|local)\s+(.+)$/);
  if(lm){loc=lm[1].trim();title=whole.slice(0,lm.index).trim()}else if(before){title=before;loc=after}else{title=after}
  const ow=orig.split(/\s+/);const fix=s=>s?s.replace(/\s+/g,' ').trim().split(' ').map(w=>ow.find(o=>norm(o)===w)||w).join(' '):'';
  title=fix(title.replace(/\b(dia|as|em|no|na)\s*$/,''));loc=fix(loc);
  title=title.charAt(0).toUpperCase()+title.slice(1);loc=loc.replace(/^./,x=>x.toUpperCase());
  const tipos={casamento:'Casamento',aniversario:'Aniversário',formatura:'Formatura',baile:'Baile'};
  if(c==='som')for(const k in tipos)if(norm(title).includes(k))vals.tipo=tipos[k];
  if(c==='drone')for(const k of ['Soja','Milho','Arroz','Trigo','Pastagem','Fumo'])if(norm(title+' '+loc).includes(norm(k)))vals.cultura=k;
  vals.cliente=title||'Compromisso';
  return {cat:c,vals,date:d?ymd(d):null,ini,fim,loc,guests};
}
function quick(ev){
  ev?.preventDefault();const txt=$('qIn').value.trim();if(!txt){$('qIn').focus();return}
  const d=localParse(txt);if(!d.date)d.date=ymd(sel);
  if(d.ini&&!d.fim){const [h,m]=d.ini.split(':').map(Number);d.fim=p2(Math.min(h+(d.cat==='som'?5:2),23))+':'+p2(m)}
  Object.assign(d,{allDay:!d.ini,guests:[...new Set([...defaultsFor(d.cat),...d.guests])],obs:'',priv:false,aviso:'',rep:''});
  draft=d;showPreview();
}
const endDate=d=>d.fim<=d.ini?ymd(addD(pdate(d.date),1)):d.date;
function whenTxt(d){const D=pdate(d.date);return `${WDL[D.getDay()]}, ${D.getDate()} de ${MESF[D.getMonth()]} de ${D.getFullYear()} · `+(d.allDay?'dia inteiro':`${d.ini} às ${d.fim}${d.fim<=d.ini?' do dia seguinte':''}`)}
function showPreview(){
  const d=draft,C=CATS[d.cat],p=$('qPrev');p.className='prev on';p.style.setProperty('--c',C.c);
  const extra=[d.vals.area?d.vals.area+' ha':'',d.vals.cultura&&!C.t(d.vals).includes(d.vals.cultura)?d.vals.cultura:''].filter(Boolean).join(' · ');
  p.innerHTML=`<span class="tag" style="--c:${C.c}">${C.n}</span><h3>${esc(C.t(d.vals))}</h3><div class="when">${esc(whenTxt(d))}</div>${d.loc?`<p>${esc(d.loc)}</p>`:''}${extra?`<p>${esc(extra)}</p>`:''}
   <label style="margin-top:12px">Avisar quem? (recebe convite no Google Agenda)</label><div class="ppl" id="qPpl"></div>
   <div class="msg" id="qMsg"></div>
   <div class="foot"><span class="acts"><button type="button" class="btn" id="qAdj">Ajustar</button><button type="button" class="btn" id="qX">Cancelar</button></span><button type="button" class="btn pri" id="qOk">Confirmar</button></div>`;
  pplChips(d.guests,'qPpl');updOk();
}
function updOk(){const b=$('qOk');if(!b)return;const n=pickedIn('qPpl').length;b.textContent=n?`Marcar e avisar ${n} ${n>1?'pessoas':'pessoa'}`:'Marcar na agenda'}
function body(d,isNew){
  const C=CATS[d.cat],lines=[`Área: ${C.n}`];
  C.f.forEach(([k,l])=>{const v=String(d.vals[k]??'').trim();if(v)lines.push(`${l}: ${v}`)});
  if(d.obs)lines.push(`Obs: ${d.obs}`);lines.push('','#agenda-'+d.cat);
  const b={summary:C.t(d.vals),description:lines.join('\n'),location:d.loc||'',colorId:C.color,visibility:d.priv?'private':'default',
    attendees:d.guests.map(m=>({email:m,displayName:nameOf(m)})),guestsCanModify:false,guestsCanInviteOthers:false};
  if(d.allDay){b.start={date:d.date};b.end={date:ymd(addD(pdate(d.date),1))}}
  else{b.start={dateTime:`${d.date}T${d.ini}:00`,timeZone:TZ};b.end={dateTime:`${endDate(d)}T${d.fim}:00`,timeZone:TZ}}
  if(d.aviso==='0')b.reminders={useDefault:false,overrides:[]};else if(d.aviso)b.reminders={useDefault:false,overrides:[{method:'popup',minutes:+d.aviso}]};else if(isNew)b.reminders={useDefault:true};
  if(isNew&&d.rep)b.recurrence=['RRULE:FREQ='+d.rep];
  return b;
}
function conflicts(d,skipId){if(d.allDay)return[];const s=new Date(`${d.date}T${d.ini}:00`),e=new Date(`${endDate(d)}T${d.fim}:00`);return events.filter(x=>!x.allDay&&x.id!==skipId&&x.s<e&&x.e>s)}
const newOp=d=>({op:'create',tmpId:'tmp-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),title:CATS[d.cat].t(d.vals),body:body(d,true)});
let qForce=false;
async function confirmQuick(){
  const d=draft;d.guests=pickedIn('qPpl');const m=$('qMsg');
  const hit=conflicts(d);if(hit.length&&!qForce){m.innerHTML='Choque de horário com: <b>'+hit.map(x=>esc(x.title)).join(', ')+'</b>. Toque de novo para marcar mesmo assim.';m.className='msg on';qForce=true;return}
  qForce=false;await enqueue(newOp(d));lastSaved=d;
  const p=$('qPrev');p.className='prev on saved';
  p.innerHTML=`<span class="tag" style="--c:var(--ok)">${mode==='demo'?'Marcado (modo teste)':navigator.onLine?'Marcado':'Marcado — vai para o Google quando tiver internet'}</span><h3>${esc(CATS[d.cat].t(d.vals))}</h3><div class="when">${esc(whenTxt(d))}</div>${d.guests.length?`<p>Convite para ${esc(d.guests.map(nameOf).join(', '))}.</p>`:''}<div class="foot"><button type="button" class="btn" id="qWa">Mandar no WhatsApp</button><button type="button" class="btn" id="qNew">Marcar outro</button></div>`;
  $('qIn').value='';sel=pdate(d.date);goWeek(sel);
}
const waTxt=(title,when,loc)=>`*${title}*\n${when}${loc?'\n'+loc:''}`;

/* ---------- formulário completo ---------- */
function renderCats(){$('cats').innerHTML=Object.entries(CATS).map(([k,c])=>`<button type="button" class="cat" data-c="${k}" style="--c:${c.c}" aria-pressed="${k===cat}">${c.n}</button>`).join('')}
function renderFx(vals={}){
  $('fx').innerHTML=CATS[cat].f.map(([k,l,t])=>{const v=esc(vals[k]||'');
    if(t.startsWith('sel:')){const opts=t.slice(4).split(',');if(vals[k]&&!opts.includes(vals[k]))opts.push(vals[k]);
      return `<label for="x-${k}">${l}</label><select id="x-${k}"><option value="">—</option>${opts.map(o=>`<option${o===vals[k]?' selected':''}>${esc(o)}</option>`).join('')}</select>`}
    return `<label for="x-${k}">${l}</label><input id="x-${k}" type="${t}" value="${v}"${t==='number'?' inputmode="decimal" step="any" min="0"':''}${k==='cliente'?' required':''}>`}).join('');
}
function openForm(src){
  editing=src&&src.id?src:null;const d=src&&!src.id?src:null;$('fMsg').className='msg';force=false;
  $('shT').textContent=editing?'Editar compromisso':'Novo compromisso';$('fSave').textContent=editing?'Salvar alterações':'Salvar';
  cat=editing?editing.cat:d?d.cat:'drone';renderCats();
  let vals={};if(editing){CATS[cat].f.forEach(([k,l])=>{if(editing.kv[l])vals[k]=editing.kv[l]});if(!vals.cliente)vals.cliente=editing.title.replace(/^(Drone|Consultório|Som) · /,'').split(' — ')[0]}else if(d)vals={...d.vals};
  renderFx(vals);
  const set=(dt,dia,a,b,loc,obs,priv)=>{$('fData').value=dt;$('fDia').checked=dia;$('fIni').value=a;$('fFim').value=b;$('fLocal').value=loc;$('fObs').value=obs;$('fPriv').checked=priv};
  if(editing)set(ymd(editing.s),editing.allDay,editing.allDay?'08:00':hm(editing.s),editing.allDay?'10:00':hm(editing.e),editing.loc,editing.kv['Obs']||'',editing.priv);
  else if(d)set(d.date,d.allDay,d.ini||'08:00',d.fim||'10:00',d.loc||'','',false);
  else set(ymd(sel),false,'08:00','10:00','','',false);
  pplChips(editing?editing.guests:d?d.guests:defaultsFor(cat),'fPpl');
  $('fAviso').value='';$('fRep').value='';$('fRep').disabled=!!editing;syncDia();$('sh').classList.add('on');
}
function syncDia(){const on=$('fDia').checked;$('fIni').disabled=on;$('fFim').disabled=on}
function closeSheets(){document.querySelectorAll('.sheet').forEach(s=>s.classList.remove('on'))}
let force=false;
async function save(ev){
  ev.preventDefault();const m=$('fMsg');
  const vals={};CATS[cat].f.forEach(([k])=>vals[k]=$('x-'+k).value.trim());
  const d={cat,vals,date:$('fData').value,allDay:$('fDia').checked,ini:$('fIni').value||'08:00',fim:$('fFim').value||'10:00',loc:$('fLocal').value.trim(),obs:$('fObs').value.trim(),priv:$('fPriv').checked,aviso:$('fAviso').value,rep:editing?'':$('fRep').value,guests:pickedIn('fPpl')};
  if(!d.date)return;
  if(!d.allDay&&d.fim===d.ini){m.textContent='O fim precisa ser diferente do início (se passar da meia-noite, ponha a hora do dia seguinte).';m.className='msg on';return}
  const hit=conflicts(d,editing?.id);if(hit.length&&!force){m.innerHTML='Choque de horário com: <b>'+hit.map(x=>esc(x.title)+' ('+hm(x.s)+'–'+hm(x.e)+')').join(', ')+'</b>. Toque em salvar de novo para marcar mesmo assim.';m.className='msg on';force=true;return}
  force=false;
  if(editing)await enqueue({op:'patch',id:editing.id,title:CATS[d.cat].t(d.vals),body:body(d,false)});else await enqueue(newOp(d));
  sel=pdate(d.date);closeSheets();$('qPrev').className='prev';goWeek(sel);
}

/* ---------- detalhe ---------- */
let cur=null,delArm=false;
function openDetail(x){
  cur=x;delArm=false;$('dtDel').textContent='Excluir';$('dtMsg').className='msg';const C=CATS[x.cat];
  $('dtTag').textContent=C.n;$('dtTag').style.setProperty('--c',C.c);$('dtT').textContent=x.title;
  const rows=[['Quando',`${WDL[x.s.getDay()]}, ${x.s.getDate()} ${MES[x.s.getMonth()]} ${x.s.getFullYear()} · `+(x.allDay?'dia inteiro':`${hm(x.s)} às ${hm(x.e)}`)],['Local',x.loc],['Convidados',x.guests.map(nameOf).join(', ')]];
  Object.entries(x.kv).forEach(([k,v])=>{if(k!=='Área')rows.push([k,v])});if(x.priv)rows.push(['Visível','só você (outros veem “ocupado”)']);
  if(x.pending)rows.push(['Situação',mode==='demo'?'Só neste aparelho (modo teste)':'Aguardando internet para enviar ao Google']);
  $('dtKv').innerHTML=rows.filter(r=>r[1]).map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('dtEdit').hidden=x.rec;$('dtDel').hidden=x.rec;if(x.rec){const m=$('dtMsg');m.textContent='Compromisso que se repete: edite ou exclua a série pelo app Google Agenda.';m.className='msg on'}
  $('dt').classList.add('on');
}
async function del(){
  if(!delArm){delArm=true;$('dtDel').textContent=cur.guests.length?'Toque de novo (avisa os convidados)':'Toque de novo para excluir';return}
  await enqueue({op:'delete',id:cur.id,title:cur.title,notify:cur.guests.length>0});closeSheets();
}

/* ---------- compartilhar ---------- */
async function shareText(t,b,label){
  if(navigator.share){try{await navigator.share({text:t});return}catch(e){if(e?.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(t);b.textContent='Copiado ✓'}catch(_){b.textContent='Não deu para copiar'}setTimeout(()=>b.textContent=label,2200);
}
function weekText(){
  const e=addD(wk,6);let t=`*Agenda da semana* (${wk.getDate()}/${wk.getMonth()+1} a ${e.getDate()}/${e.getMonth()+1})\n`;
  for(let i=0;i<7;i++){const d=addD(wk,i),L=evsOn(d);if(!L.length)continue;
    t+=`\n*${WDL[d.getDay()]} ${d.getDate()}/${d.getMonth()+1}*\n`;L.forEach(x=>{t+=`${x.allDay?'Dia todo':hm(x.s)+'–'+hm(x.e)}  ${x.priv?'Ocupado':x.title}${x.loc&&!x.priv?' ('+x.loc+')':''}\n`})}
  return t;
}

/* ---------- voz (Chrome do celular) ---------- */
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;let rec=null;
if(SR){$('qMic').hidden=false;$('qMic').onclick=()=>{
  if(rec){rec.stop();return}
  rec=new SR();rec.lang='pt-BR';rec.interimResults=true;rec.continuous=false;const base=$('qIn').value.trim();
  rec.onresult=e=>{let t='';for(const r of e.results)t+=r[0].transcript;$('qIn').value=(base+' '+t).trim()};
  rec.onend=()=>{$('qMic').classList.remove('on');rec=null;if($('qIn').value.trim())quick()};
  rec.onerror=e=>{if(e.error==='not-allowed'){$('qMic').hidden=true}else if(e.error==='network'){$('qPrev').className='prev on';$('qPrev').textContent='Sem internet o reconhecimento de voz não funciona; use o microfone do teclado ou digite.'}};
  $('qMic').classList.add('on');try{rec.start()}catch(e){rec=null;$('qMic').classList.remove('on')}
}}

/* ---------- telas ---------- */
function showApp(){$('login').hidden=true;$('app').hidden=false}
function showLogin(){$('app').hidden=true;$('login').hidden=false;
  if(!CID){$('bLogin').disabled=true;$('lgNote').textContent='Falta colocar o ID do Google no arquivo config.js (veja o LEIAME). Enquanto isso, dá para usar o modo teste.'}else initGis()}

/* ---------- cliques ---------- */
// Conexão vencida (dura 1 h): o primeiro toque em qualquer lugar do app já renova, sem pedir e-mail.
document.addEventListener('click',ev=>{
  if(mode!=='google'||renewing||!navigator.onLine||!tc)return;
  if(ev.target.closest('#sLogin,#bOut'))return;
  if(tokenExp<Date.now()+60000)signIn('');
},true);
document.addEventListener('click',ev=>{
  const t=ev.target.closest('button');if(!t)return;
  if(t.id==='wp')goWeek(addD(wk,-7));else if(t.id==='wn')goWeek(addD(wk,7));
  else if(t.dataset.d){const k=t.dataset.d;sel=pdate(k);goWeek(sel);render();setTimeout(()=>$('d-'+k)?.scrollIntoView({behavior:'smooth',block:'start'}),300)}
  else if(t.classList.contains('chip')){hidden[t.dataset.c]=!hidden[t.dataset.c];LS.set('ag.hidden',hidden);render()}
  else if(t.classList.contains('cat')){cat=t.dataset.c;renderCats();renderFx({cliente:$('x-cliente')?.value||''});if(!editing)pplChips(defaultsFor(cat),'fPpl');force=false}
  else if(t.dataset.pa){const p=people.find(x=>x.id===t.dataset.pa);if(!p)return;const a=new Set(p.areas||[]);a.has(t.dataset.c)?a.delete(t.dataset.c):a.add(t.dataset.c);p.areas=[...a];savePeople();t.setAttribute('aria-pressed',a.has(t.dataset.c))}
  else if(t.dataset.rm){if(t.dataset.arm){people=people.filter(p=>p.id!==t.dataset.rm);savePeople();renderPeople()}else{t.dataset.arm=1;t.textContent='Confirmar'}}
  else if(t.classList.contains('pp')&&t.dataset.m){t.setAttribute('aria-pressed',t.getAttribute('aria-pressed')!=='true');updOk();qForce=false}
  else if(t.classList.contains('ev')||t.classList.contains('nx-row')){const x=events.find(e=>e.id===t.dataset.id)||upcoming.find(e=>e.id===t.dataset.id);if(x)openDetail(x)}
  else if(t.id==='qOk')confirmQuick();
  else if(t.id==='qAdj'){draft.guests=pickedIn('qPpl');openForm(draft)}
  else if(t.id==='qX'||t.id==='qNew'){$('qPrev').className='prev';qForce=false;$('qIn').focus()}
  else if(t.id==='qWa'&&lastSaved){const d=lastSaved;shareText(waTxt(CATS[d.cat].t(d.vals),whenTxt(d),d.loc),t,'Mandar no WhatsApp')}
  else if(t.id==='sLogin')signIn(mode==='demo'?'consent':'');
  else if(t.id==='sErrOk'){kvSet('errors',[]).then(updSync)}
});
$('qf').onsubmit=quick;
$('fab').onclick=()=>openForm();$('bHoje').onclick=()=>{sel=today();goWeek(sel)};
if(navigator.share)$('bCopy').textContent='Enviar semana';
$('bCopy').onclick=e=>shareText(weekText(),e.currentTarget,navigator.share?'Enviar semana':'Copiar semana');
$('bCfg').onclick=openCfg;$('pf').onsubmit=addPerson;$('cClose').onclick=closeSheets;
$('cCal').onchange=e=>{cal=e.target.value;LS.set('ag.cal',cal);loadWeek()};
$('bOut').onclick=async()=>{const n=(await obAll()).length;if(n&&mode==='google'&&!$('bOut').dataset.arm){$('bOut').dataset.arm=1;$('bOut').textContent=`Ainda há ${n} na fila — tocar de novo sai mesmo assim`;return}
  try{const t=await kvGet('token');if(t&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(t.access,()=>{})}catch(e){}
  await kvSet('token',null);mode=null;LS.set('ag.mode',null);closeSheets();showLogin()};
$('form').onsubmit=save;$('fCancel').onclick=closeSheets;$('fDia').onchange=syncDia;
['fData','fIni','fFim'].forEach(i=>$(i).addEventListener('change',()=>{force=false;$('fMsg').className='msg'}));
$('fIni').addEventListener('change',()=>{const a=$('fIni').value,b=$('fFim').value;if(a&&(!b||b<=a)){const [h,m]=a.split(':').map(Number);$('fFim').value=p2(Math.min(h+2,23))+':'+p2(m)}});
$('dtClose').onclick=closeSheets;$('dtEdit').onclick=()=>{const x=cur;closeSheets();openForm(x)};$('dtDel').onclick=del;
$('dtWa').onclick=e=>{const x=cur;shareText(waTxt(x.title,`${WDL[x.s.getDay()]}, ${x.s.getDate()}/${x.s.getMonth()+1}/${x.s.getFullYear()} · `+(x.allDay?'dia inteiro':`${hm(x.s)} às ${hm(x.e)}`),x.loc),e.currentTarget,'Copiar p/ WhatsApp')};
document.querySelectorAll('.sheet').forEach(s=>s.addEventListener('click',e=>{if(e.target===s)closeSheets()}));
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeSheets()});
$('bLogin').onclick=()=>signIn('consent');
$('bDemo').onclick=()=>{mode='demo';LS.set('ag.mode','demo');showApp();loadWeek()};

/* ---------- instalar, rede e segundo plano ---------- */
let installEv=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEv=e;$('inst').hidden=false});
$('bInst').onclick=async()=>{if(!installEv)return;installEv.prompt();await installEv.userChoice.catch(()=>{});installEv=null;$('inst').hidden=true};
addEventListener('online',()=>{netDown=false;trySync();loadWeek()});
addEventListener('offline',()=>{netDown=true;updSync()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&mode){trySync();loadWeek()}});
if('serviceWorker' in navigator&&location.protocol!=='file:'){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
  navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='synced'){if(e.data.sent)loadWeek();else updSync()}});
}

/* ---------- início ---------- */
if(mode){showApp();
  kvGet('token').then(t=>{tokenExp=t&&t.exp||0;if(mode==='google'&&tokenExp<Date.now()+60000){needAuth=true;updSync()}}).catch(()=>{});
  loadWeek().then(()=>trySync());if(mode==='google')initGis()}else showLogin();
window.__agTest=localParse;
}
