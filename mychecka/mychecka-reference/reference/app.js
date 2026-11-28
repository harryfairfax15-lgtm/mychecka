{
/* ---------- helpers ---------- */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gbp=n=>'£'+Math.round(+n||0).toLocaleString('en-GB');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const NOW=()=>Date.now(),HR=36e5,DAY=24*HR;
const rid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const clone=o=>JSON.parse(JSON.stringify(o));
const ls={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};

const PLANS={starter:{name:'Starter',price:0,rate:.06,cap:250},pro:{name:'Pro',price:29,rate:.035,cap:150},elite:{name:'Elite',price:79,rate:.02,cap:100}};
const tradeFee=(amt,p)=>Math.min(amt*PLANS[p].rate,PLANS[p].cap);
const custFee=t=>Math.min(t*.015,49);
const TRADES=['Plumber','Electrician','Roofer','Painter & decorator','Handyman'];
const MS=[['Start and materials',.2],['Midway check',.4],['Sign-off',.4]];
const SCHEMES=['NICEIC','ELECSA','NAPIT','Stroma','Another approved scheme'];
const FOUND=100;

/* ---------- state ---------- */
let db=null,user=null,uid=null,mode='local',A=null,LOGGED=false;
let C={jobs:{},bids:{},trades:{},msgs:{},meta:{}};
const S={view:ls.get('mc.view','customer'),cur:ls.get('mc.cur',null),f:{q:'',trade:'',sort:'new'},calc:{w:4,v:1200,l:4,p:20},
 wiz:null,files:{},step:0,errs:{},draft:{},rs:5,ro:false,loading:true,stale:false,owner:false,atab:'up',msgTo:null};
const ME=()=>LOGGED?uid:null;

/* ---------- data layer: shared database when available, this device otherwise ---------- */
const chains={};
function chain(key,fn){chains[key]=(chains[key]||Promise.resolve()).then(fn).catch(fail)}
function fail(e){const c=e&&e.code;
 if(c==='invalid_argument'){S.ro=true;toast("You can look around, but you can't save changes here. Ask the page owner for Contributor access.")}
 else if(c==='quota_exceeded')toast('The test database is full. Delete some test jobs first.');
 else toast("Couldn't save that change. Check your connection and try again.");schedule()}
function saveLocal(){ls.set('mc.data',C)}
function put(col,id,data){C[col]={...C[col],[id]:data};if(mode==='shared')chain(col+'/'+id,()=>db.collection(col).doc(id).set(data));else saveLocal()}
function drop(col,id){const m={...C[col]};delete m[id];C[col]=m;if(mode==='shared')chain(col+'/'+id,()=>db.collection(col).doc(id).delete());else saveLocal()}
function edit(col,id,fn){const d=clone(C[col][id]);fn(d);put(col,id,d);return d}
function saveAccount(a){A=a;if(mode==='shared')chain('acct',()=>db.doc('data/users/'+uid+'/account').set(a));
 else{const accs=ls.get('mc.accounts',{});accs[a.email]=a;ls.set('mc.accounts',accs);ls.set('mc.session',a.email)}}
async function hash(s){try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('mc:'+s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch(e){return 'p'+s.length+s.split('').reduce((a,c)=>(a*31+c.charCodeAt(0))|0,7)}}

let loadTimer=null;
function subscribe(){const got=new Set();const cols=['jobs','bids','trades','msgs','meta'];
 loadTimer=setTimeout(()=>{if(S.loading){S.loading=false;S.stale=true;schedule()}},10000);
 cols.forEach(col=>db.collection(col).onSnapshot(snap=>{const m={};snap.docs.forEach(d=>{m[d.id]=d.data()});C[col]=m;
  if(!snap.metadata.fromCache)got.add(col);if(got.size===cols.length){S.loading=false;S.stale=false;clearTimeout(loadTimer)}schedule()},
  err=>{S.loading=false;S.stale=true;clearTimeout(loadTimer);schedule()}));
 db.doc('data/users/'+uid+'/account').onSnapshot(s=>{A=s.exists?clone(s.data()):null;LOGGED=!!A&&!ls.get('mc.out',false);schedule()},()=>{})}
async function loadLocal(){let d=ls.get('mc.data',null);
 if(!d){try{const r=await fetch('sample.json');d=await r.json()}catch(e){d={jobs:{},bids:{},trades:{},msgs:{},meta:{}}}ls.set('mc.data',d)}
 C={jobs:{},bids:{},trades:{},msgs:{},meta:{},...d};
 const em=ls.get('mc.session',null),accs=ls.get('mc.accounts',{});if(em&&accs[em]){A=accs[em];uid=A.uid;LOGGED=true}
 S.loading=false;S.owner=true;render()}
async function boot(){render();let ok=false;
 try{if(window.claude&&window.claude.use){const [d,u]=await Promise.all([window.claude.use('db'),window.claude.use('user')]);
  if(d&&u){const id=await u.id();if(id){db=d;user=u;uid=id;ok=true;try{S.owner=!!(await u.isOwner())}catch(e){}}}}}catch(e){}
 if(ok){mode='shared';subscribe();schedule()}else{mode='local';await loadLocal()}}

/* ---------- derived data ---------- */
const job=id=>C.jobs[id];
const bidsOf=jid=>Object.values(C.bids).filter(b=>b.job===jid);
const myBid=jid=>ME()&&C.bids[jid+'__'+ME()];
const town=()=>(C.meta.config&&C.meta.config.town)||'Leeds';
const foundLeft=()=>Math.max(0,FOUND-Object.values(C.trades).filter(t=>t.founding).length);
const meT=()=>ME()&&C.trades[ME()];
const isTrade=()=>!!(meT()&&meT().active);
function reviewsOf(t){return Object.values(C.jobs).filter(j=>j.award&&j.award.t===t&&j.review).map(j=>j.review)}
function T(id){const t=C.trades[id]||{},rv=reviewsOf(id),bn=t.baseReviews||0,n=bn+rv.length,sum=(t.baseRating||0)*bn+rv.reduce((a,r)=>a+r.s,0);
 return{name:t.name||'Tradesperson',rating:n?Math.round(sum/n*10)/10:null,reviews:n,resp:t.resp||6,ver:t.ver||0,badges:t.badges||{},insCover:t.insCover||0,plan:t.plan||'starter',founding:!!t.founding,feeFreeUntil:t.feeFreeUntil||0,sample:!!t.sample}}
function feeFor(id,amt){const t=T(id);return t.feeFreeUntil>NOW()?0:tradeFee(amt,t.plan)}
const total=j=>j.award?j.award.price+(j.vars||[]).filter(v=>v.st==='ok').reduce((a,v)=>a+v.amt,0):0;
const msAmt=(j,i)=>{const base=j.award.price,extra=total(j)-base;return Math.round(base*MS[i][1]+(i===2?extra:0))};
function score(j,b){const t=T(b.t),[lo,hi]=j.budget;let p=40*clamp((hi*1.15-b.price)/(hi*1.15-lo*.8),0,1);const low=b.price<lo*.7;if(low)p=Math.max(0,p-22);
 const r=t.rating==null?12:30*clamp((t.rating-3.5)/1.5,0,1),s=15*(1-Math.min(t.resp,24)/24),v=15*t.ver/3;return{n:Math.round(p+r+s+v),low}}
const ranked=j=>bidsOf(j.id||'').map(b=>({...b,sc:score(j,b)})).sort((a,b)=>b.sc.n-a.sc.n);
const jobsList=()=>Object.entries(C.jobs).map(([id,j])=>({...j,id}));
const isOpen=j=>j.status==='open'&&j.ends>NOW();
function meter(j,price){const[lo,hi]=j.budget,mn=lo*.6,mx=hi*1.3,pc=x=>clamp((x-mn)/(mx-mn)*100,1,99);
 let lab='Within the fair range',c='ok';if(price<lo*.7){lab='Unusually low: check what is included';c='lo'}else if(price<lo){lab='Below the typical range'}else if(price>hi){lab='Above the typical range';c='hi'}
 return `<div class="meter" aria-hidden="true"><span class="fair" style="left:${pc(lo)}%;width:${pc(hi)-pc(lo)}%"></span><i style="left:${pc(price)}%"></i></div><div class="mlab ${c}">${lab}</div>`}
const left=t=>{const h=Math.floor((t-NOW())/HR);return h<=0?'Closed':h<24?`${h}h left`:`${Math.floor(h/24)}d ${h%24}h left`};
const ago=t=>{const h=Math.floor((NOW()-t)/HR);return h<1?'just now':h<24?`${h}h ago`:`${Math.floor(h/24)}d ago`};
const verTxt=n=>['Not yet verified','ID checked','ID and insurance','Fully verified'][n]||'Not yet verified';
const star='<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="#f5b400" d="m12 2 3 6.6 7.2.7-5.4 4.8 1.6 7.1L12 17.5 5.6 21.2l1.6-7.1L1.8 9.3 9 8.6Z"/></svg>';
const rateTxt=t=>t.rating==null?'New on MyChecka':`${star} ${t.rating} from ${t.reviews} paid job${t.reviews===1?'':'s'}`;
function badges(t){const b=t.badges||{},o=[];if(b.id)o.push('<span class="tag g">ID checked</span>');if(b.ins)o.push(`<span class="tag g">Insured${t.insCover?' £'+t.insCover+'m':''}</span>`);
 if(b.gas)o.push('<span class="tag g">Gas Safe registered</span>');if(b.elec)o.push(`<span class="tag g">${esc(b.elec)} registered</span>`);if(b.ch)o.push('<span class="tag g">Companies House listed</span>');if(b.tm)o.push('<span class="tag g">TrustMark</span>');
 if(t.founding)o.push('<span class="tag y">Founding Member</span>');return o.join('')||'<span class="tag r">Checks not complete</span>'}
function foundBox(){const l=foundLeft(),pct=(FOUND-l)/FOUND*100;return `<div class="found"><div class="n tn">${l}</div><p><b>of ${FOUND} Founding Member spots left in ${esc(town())}</b>. 0% fees for 90 days, then Pro locked at £19 a month for life.</p><div class="bar" aria-hidden="true"><span style="width:${pct}%"></span></div></div>`}

/* ---------- rendering ---------- */
const VIEWS=['home','jobs','post','job','pricing','dashboard','account','join'];
const route=()=>{const h=location.hash.slice(1);return VIEWS.includes(h)?h:'home'};
const typing=()=>{const a=document.activeElement;return a&&$('#app').contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&a.type!=='checkbox'&&a.type!=='radio'&&a.type!=='file'};
let pend=false,raf=0;
function schedule(){if(typing()){pend=true;return}cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>render())}
document.addEventListener('focusout',()=>setTimeout(()=>{if(pend&&!typing()){pend=false;render()}},120));
const ICO={home:'M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z',jobs:'M4 5h16v4H4zM4 11h16v4H4zM4 17h10v3H4z',post:'M12 4v16M4 12h16',dash:'M4 20V10M10 20V4M16 20v-7M22 20H2',acct:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c1-4.5 4-6.5 8-6.5s7 2 8 6.5'};
function chrome(){const r=route(),tr=S.view==='trade';
 const items=[['jobs',tr?'Find work':'Browse jobs'],['post','Post a job'],[tr?'dashboard':'pricing',tr?'Dashboard':'For trades'],[tr?'pricing':'dashboard',tr?'Plans':'My jobs']];
 $('#links').innerHTML=items.map(([k,l])=>`<a href="#${k}" class="${r===k||(r==='job'&&k==='jobs')?'on':''}">${l}</a>`).join('');
 const tb=[['home','Home',ICO.home],['jobs',tr?'Find work':'Jobs',ICO.jobs],['post','Post',ICO.post],['dashboard',tr?'Dashboard':'My jobs',ICO.dash],['account',LOGGED?'Account':'Log in',ICO.acct]];
 $('#tabbar').innerHTML=tb.map(([k,l,d])=>`<a href="#${k}" class="${r===k||(r==='job'&&k==='jobs')||(r==='join'&&k==='account')?'on':''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>${l}</a>`).join('');
 $('#r-customer').classList.toggle('on',!tr);$('#r-trade').classList.toggle('on',tr);
 const nm=LOGGED&&A?(A.name||'You'):'Log in';$('#acctbtn').innerHTML=`<span class="av">${LOGGED&&A?esc((A.name||'?').trim().charAt(0).toUpperCase()):'?'}</span><span class="nm">${esc(LOGGED?nm.split(' ')[0]:nm)}</span>`;
 $('#banner').innerHTML=S.loading&&mode==='shared'?'<div class="banner">Loading the latest jobs…</div>':S.stale?'<div class="banner r">Live jobs can\'t be reached right now, so what you see may be out of date.</div>':S.ro?'<div class="banner">You can look around, but saving is turned off for your access level on this page.</div>':'';
 $('#modeline').textContent=mode==='shared'?'Saving to the shared test database: everyone you share this page with sees the same jobs.':'Saving on this device only.'}
let last='';
function render(fresh){const r=route(),app=$('#app');
 const keep={},act=document.activeElement,aid=act&&app.contains(act)?act.id:null;let sel=null;
 if(!fresh&&r===last)app.querySelectorAll('input[id],textarea[id],select[id]').forEach(e=>{if(e.type==='file')return;keep[e.id]=(e.type==='checkbox'||e.type==='radio')?e.checked:e.value});
 if(aid&&act.selectionStart!=null)try{sel=[act.selectionStart,act.selectionEnd]}catch(e){}
 if(r==='job'&&!job(S.cur)&&!S.loading){const f=jobsList()[0];S.cur=f?f.id:null}
 app.innerHTML=r!=='job'||job(S.cur)?V[r]():S.loading?'<section class="band"><div class="wrap"><p class="mut">Loading the job…</p></div></section>':V.jobs();
 for(const id in keep){const e=document.getElementById(id);if(!e||e.type==='file')continue;if(e.type==='checkbox'||e.type==='radio')e.checked=keep[id];else e.value=keep[id]}
 if(aid){const e=document.getElementById(aid);if(e){e.focus();if(sel)try{e.setSelectionRange(sel[0],sel[1])}catch(x){}}}
 chrome();if(r==='pricing')calc();if(r==='jobs'||(r==='job'&&!job(S.cur)))list();if(r==='job')bidPreview();
 if(r!==last){window.scrollTo(0,0);last=r}}

const V={};
/* home */
const ICON={
 shield:'<svg viewBox="0 0 52 52" aria-hidden="true"><rect width="52" height="52" rx="14" fill="#0d2c8f"/><path d="M26 11 38 16v9c0 8-5 13-12 16-7-3-12-8-12-16v-9Z" fill="#ffd21f"/><path d="m20 26 4.5 4.5L33 22" fill="none" stroke="#0d2c8f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 lock:'<svg viewBox="0 0 52 52" aria-hidden="true"><rect width="52" height="52" rx="14" fill="#b93c1d"/><rect x="15" y="23" width="22" height="17" rx="3" fill="#fff"/><path d="M19 23v-4a7 7 0 0 1 14 0v4" fill="none" stroke="#fff" stroke-width="3.4"/><circle cx="26" cy="31" r="2.6" fill="#b93c1d"/></svg>',
 star:'<svg viewBox="0 0 52 52" aria-hidden="true"><rect width="52" height="52" rx="14" fill="#ffd21f"/><path fill="#121722" d="m26 12 4 8.7 9.5.9-7.1 6.3 2.1 9.3L26 32.4l-8.5 4.8 2.1-9.3-7.1-6.3 9.5-.9Z"/></svg>',
 badge:'<svg viewBox="0 0 52 52" aria-hidden="true"><rect width="52" height="52" rx="14" fill="#12804a"/><rect x="12" y="15" width="28" height="22" rx="3" fill="#fff"/><circle cx="20" cy="24" r="3.5" fill="#12804a"/><path d="M15 33c1-3 3-4.5 5-4.5s4 1.5 5 4.5" fill="#12804a"/><path d="M29 22h7M29 27h7M29 32h4" stroke="#12804a" stroke-width="2.4" stroke-linecap="round"/></svg>'};
function street(){let h='',x=10;const cols=['#c25a3c','#a9472e','#d07050','#b55238','#c86448','#9d4029'];
 for(let i=0;i<6;i++){const c=cols[i],j=i<4;h+=`<g transform="translate(${x},0)"><rect x="0" y="120" width="180" height="190" fill="${c}"/><rect x="0" y="120" width="6" height="190" fill="#fff" opacity=".18"/><rect x="150" y="120" width="30" height="190" fill="#000" opacity=".12"/>
 <path d="M-6 124 90 58l96 66Z" fill="#3b3330"/><path d="M90 58l96 66h-18Z" fill="#000" opacity=".25"/><rect x="124" y="64" width="20" height="40" fill="${c}"/><rect x="120" y="60" width="28" height="7" fill="#2a2523"/>
 <rect x="26" y="150" width="46" height="52" rx="3" fill="#ffe9a8"/><rect x="108" y="150" width="46" height="52" rx="3" fill="#ffe9a8"/><path d="M49 150v52M26 176h46M131 150v52M108 176h46" stroke="${c}" stroke-width="4"/>
 <rect x="26" y="232" width="50" height="78" rx="4" fill="#123fb8"/><circle cx="66" cy="272" r="3" fill="#ffd21f"/><rect x="104" y="234" width="52" height="46" rx="3" fill="#ffe9a8"/><path d="M104 260h52" stroke="${c}" stroke-width="4"/><rect x="-4" y="118" width="188" height="6" fill="#d9d4cc"/>
 ${j?`<g transform="translate(90,30)"><path d="M0 34C-14 18-16 12-16 4a16 16 0 0 1 32 0c0 8-2 14-16 30Z" fill="#ffd21f" stroke="#121722" stroke-width="2"/><path d="m-7 3 5 5 9-9" fill="none" stroke="#121722" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></g>`:''}</g>`;x+=196}
 return `<svg viewBox="0 0 1186 360" preserveAspectRatio="xMidYMax slice" role="img" aria-label="A terraced street where four neighbouring homes have joined one bundle"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb2ff"/><stop offset="1" stop-color="#d9e8ff"/></linearGradient></defs>
 <rect width="1186" height="360" fill="url(#sky)"/><path d="M0 150Q200 90 420 130T860 110T1186 130V360H0Z" fill="#b9cfee"/>${h}<rect y="310" width="1186" height="50" fill="#8d8a86"/><rect y="310" width="1186" height="6" fill="#bdb9b2"/>
 ${Array.from({length:12},(_,i)=>`<rect x="${i*104+20}" y="334" width="52" height="5" fill="#fff" opacity=".7"/>`).join('')}</svg>`}
function ticket(j,k){return `<a class="ticket" href="#job" data-act="open" data-j="${esc(j.id)}" style="text-decoration:none">
 <div class="hd"><span>${esc(j.trade)} · ${esc(j.area)}</span><span class="nw">${left(j.ends)}</span></div><h3>${esc(j.title)}</h3>
 ${ranked(j).slice(0,3).map((b,i)=>{const t=T(b.t);return `<div class="bidrow" style="--d:${.25+k*.15+i*.35}s"><div><b>${esc(t.name)}</b><div class="mut" style="font-size:13px">${t.rating==null?'New':star+' '+t.rating} · Value score ${b.sc.n}</div></div><div class="p tn">${gbp(b.price)}</div><div style="grid-column:1/-1">${meter(j,b.price)}</div></div>`}).join('')||'<p class="mut" style="margin:10px 0 0">Waiting for the first bid.</p>'}
 <div class="held"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 21 6v6c0 6-4 9.5-9 12-5-2.5-9-6-9-12V6Z" fill="currentColor"/></svg>Payment held in SafeHold when the customer accepts</div></a>`}
V.home=()=>{const show=jobsList().filter(isOpen).sort((a,b)=>bidsOf(b.id).length-bidsOf(a.id).length).slice(0,3);return `
<section class="hero band"><div class="wrap"><div class="top">
 <div><h1>Post a job. Local trades bid. Your money is held until it's done.</h1>
 <p class="lead">Every trade on MyChecka is checked, every price is locked once you accept it, and you release payment stage by stage. Tradespeople bid for free and only pay when they win and get paid.</p></div>
 <form class="quick" id="quickform"><div class="r"><div><label for="q-pc" style="color:#fff">Your postcode</label><input id="q-pc" placeholder="LS6 2AB" autocomplete="postal-code"></div>
 <div><label for="q-tr" style="color:#fff">What do you need?</label><select id="q-tr">${TRADES.map(t=>`<option>${t}</option>`).join('')}</select></div></div>
 <button class="btn y" type="submit">Post your job free</button>
 <small>Tradesperson? <a href="#join" style="color:#ffd21f;font-weight:700">Join free as a Founding Member</a>. ${foundLeft()} of ${FOUND} spots left in ${esc(town())}.</small></form></div>
 <div class="board" aria-label="Live job board">${show.length?show.map(ticket).join(''):`<div class="ticket" style="grid-column:1/-1"><h3>${S.loading?'Loading jobs…':'No open jobs yet'}</h3><p class="mut" style="margin:8px 0 0">${S.loading?'':'Be the first to post one.'}</p></div>`}</div>
 <p class="demo" style="color:#b9c6ef">Jobs marked as sample are there so you can try the site out.</p></div></section>
<section class="facts band"><div class="wrap">
 <div class="fact"><div class="n">£14.3bn</div><p>lost by UK homeowners to rogue builders in the last five years.</p><small>Federation of Master Builders</small></div>
 <div class="fact"><div class="n">37%</div><p>of UK adults have hired an unreliable or unqualified builder.</p><small>Federation of Master Builders</small></div>
 <div class="fact"><div class="n">42%</div><p>of homeowners say finding a trusted trade is what stops them doing repairs and improvements.</p><small>HomeOwners Alliance</small></div></div></section>
<section class="band" id="how"><div class="wrap"><div class="sec-h"><div><h2>How hiring works</h2><p class="mut">Four steps, and your money never goes straight into someone's pocket.</p></div><a class="btn b" href="#post">Post a job</a></div>
 <div class="steps"><div class="step"><div class="k">1</div><h3>Post it free</h3><p>Describe the job, add your budget range and postcode. Takes two minutes.</p></div>
 <div class="step"><div class="k">2</div><h3>Compare bids</h3><p>Bids are ranked by a Best Value score that weighs price, rating, response time and checks, not just the cheapest price.</p></div>
 <div class="step"><div class="k">3</div><h3>Lock the quote</h3><p>Accept a bid and the price is fixed. Any extras must be approved by you in the app first.</p></div>
 <div class="step"><div class="k">4</div><h3>Release stage by stage</h3><p>Your money sits in SafeHold and is released as each stage is done. Then you leave a verified review.</p></div></div></div></section>
<section class="band" style="padding-top:0"><div class="wrap feat">
 <div class="fbox">${ICON.shield}<div><h3>SafeHold payments</h3><p>You pay into a protected account held by our regulated payment partner. Trades see the money is there, and you only release it when each stage is done.</p></div></div>
 <div class="fbox">${ICON.lock}<div><h3>Locked Quote</h3><p>No surprise bills. If a trade finds extra work, they send a variation request with a price and a reason, and nothing changes until you approve it.</p></div></div>
 <div class="fbox">${ICON.star}<div><h3>Reviews from paid jobs only</h3><p>A review can only be left after a SafeHold payment, so every review comes from a real customer who actually paid.</p></div></div>
 <div class="fbox">${ICON.badge}<div><h3>Checked trades</h3><p>ID, public liability insurance, Gas Safe registration for gas work, competent person scheme registration for electricians, and Companies House records for limited companies.</p></div></div></div></section>
<section class="street band" id="bundles"><div class="wrap"><div><h2>Street Bundles: get the job done cheaper with your neighbours</h2>
 <p style="margin-top:14px">Gutters, fences, driveways, roof checks, EV chargers. Invite your neighbours to join the same job. Trades bid once for the whole street and save on travel, and every home gets a lower price.</p>
 <div class="bundle-eg"><div><div class="n">4</div><small>homes on Elm Road</small></div><div><div class="n">£95</div><small>each, down from about £120 solo</small></div><div><div class="n">1</div><small>visit, one invoice each</small></div></div>
 <p class="demo" style="color:#ffd9cc">Sample bundle.</p><a class="btn y" href="#post" data-act="bundle" style="margin-top:6px">Start a Street Bundle</a></div><div class="fig">${street()}</div></div></section>
<section class="band" id="trades"><div class="wrap"><div class="sec-h"><div><h2>For tradespeople: stop paying for dead leads</h2><p class="mut">Other platforms charge you for the chance of work. On MyChecka, bidding is free and you only pay a small fee on jobs you've won and been paid for.</p></div><a class="btn b" href="#join">Join as a trade</a></div>
 <div style="margin-bottom:20px">${foundBox()}</div>
 <div class="scroll"><table class="tbl"><thead><tr><th></th><th class="us">MyChecka</th><th>Checkatrade</th><th>MyBuilder</th><th>Bark</th></tr></thead><tbody>
 <tr><th>How you pay</th><td class="us">Free to bid. Fee only on jobs you've won and been paid for</td><td>Monthly membership, advertised from £59. Members report £100–£300 a month in total</td><td>Fee every time a customer shortlists you</td><td>Credits spent to contact each lead</td></tr>
 <tr><th>Pay if you don't win?</th><td class="us">Never</td><td>Yes, the membership</td><td>Yes</td><td>Yes</td></tr>
 <tr><th>Same lead sold to</th><td class="us">No lead fees, so it doesn't matter</td><td>Not stated</td><td>Up to 5 shortlisted trades</td><td>Up to 5 pros</td></tr>
 <tr><th>Customer payment protection</th><td class="us">SafeHold milestones on every job</td><td>Optional Checkatrade Pay</td><td>Not built in</td><td>Not built in</td></tr></tbody></table></div>
 <p class="demo">Competitor figures come from their own pages and member reports collected by Whito, checked July–September 2026. Prices change, so check them yourself.</p></div></section>
<section class="band" style="padding-top:0"><div class="wrap"><h2 style="margin-bottom:20px">Questions</h2>
 <details><summary>Does it cost anything to post a job?</summary><p>No. Posting is free. When you accept a bid, a SafeHold protection fee of 1.5% (never more than £49) covers secure payment handling and pays into the MyChecka Guarantee Fund.</p></details>
 <details><summary>How do you check tradespeople?</summary><p>Every trade uploads photo ID and public liability insurance with its expiry date. Gas work must be done by a Gas Safe registered engineer, so plumbers who do gas give their seven-digit Gas Safe licence number. Electricians can add their competent person scheme, such as NICEIC or NAPIT. Limited companies give their Companies House number. Each check shows as a badge.</p></details>
 <details><summary>What if the price changes once work starts?</summary><p>It can't change without you. The trade sends a variation request with the amount and the reason, and you approve or decline it in the app.</p></details>
 <details><summary>Do trades pay to bid?</summary><p>Never. They pay a success fee only when they win a job and your payment is released: 6% on Starter, 3.5% on Pro, 2% on Elite, with a cap on every job.</p></details>
 <details><summary>When do I get the trade's phone number?</summary><p>Contact details are shared once you accept a bid. Before that you message trades on the job page, so nobody gets your number unless you choose them.</p></details></div></section>
<section class="cta band"><div class="wrap"><h2>Got a job that needs doing?</h2><div style="display:flex;gap:10px;flex-wrap:wrap"><a class="btn y" href="#post">Post a job free</a><a class="btn w" href="#join">I'm a tradesperson</a></div></div></section>`};

/* jobs list */
V.jobs=()=>`<section class="page-h band"><div class="wrap"><h1>${S.view==='trade'?'Local jobs open for bids':'Jobs near you'}</h1>
<p>${S.view==='trade'?(isTrade()?`Bidding is always free. ${meT().feeFreeUntil>NOW()?'As a Founding Member you pay 0% on wins until '+new Date(meT().feeFreeUntil).toLocaleDateString('en-GB',{day:'numeric',month:'long'})+'.':`On ${PLANS[T(ME()).plan].name}, if you win you pay ${PLANS[T(ME()).plan].rate*100}% of the job, capped at ${gbp(PLANS[T(ME()).plan].cap)}.`}`:'Bidding is always free. Finish your trade sign-up to start bidding.'):'See what your neighbours are getting done and how trades are pricing it.'}</p></div></section>
<section class="band"><div class="wrap">
 <div class="filters"><div><label for="f-q">Search</label><input id="f-q" placeholder="Boiler, gutters, LS6…" value="${esc(S.f.q)}"></div>
 <div><label for="f-t">Trade</label><select id="f-t"><option value="">All trades</option>${TRADES.map(t=>`<option ${S.f.trade===t?'selected':''}>${t}</option>`).join('')}</select></div>
 <div><label for="f-s">Sort by</label><select id="f-s"><option value="new">Newest</option><option value="end">Closing soonest</option><option value="few">Fewest bids</option><option value="big">Biggest budget</option></select></div></div>
 <div class="jobs" id="joblist"></div></div></section>`;
function list(){const el=$('#joblist');if(!el)return;const s=$('#f-s');if(s)s.value=S.f.sort;const q=S.f.q.toLowerCase();
 let js=jobsList().filter(j=>isOpen(j)&&(!S.f.trade||j.trade===S.f.trade)&&(!q||(j.title+j.area+j.desc+j.trade).toLowerCase().includes(q)));
 const so={new:(a,b)=>b.at-a.at,end:(a,b)=>a.ends-b.ends,few:(a,b)=>bidsOf(a.id).length-bidsOf(b.id).length,big:(a,b)=>b.budget[1]-a.budget[1]}[S.f.sort];js.sort(so);
 el.innerHTML=js.length?js.map(j=>{const n=bidsOf(j.id).length;return `<a class="jcard" href="#job" data-act="open" data-j="${esc(j.id)}">
 <div class="meta"><span class="tag b">${esc(j.trade)}</span>${j.bundle?`<span class="tag y">Street Bundle · ${+j.bundle} homes</span>`:''}${j.owner===ME()?'<span class="tag">Your job</span>':''}${myBid(j.id)?'<span class="tag g">You bid</span>':''}${j.sample?'<span class="tag">Sample</span>':''}</div>
 <h3>${esc(j.title)}</h3><div class="mut" style="font-size:15px">${esc(j.area)} · posted ${ago(j.at)}</div><div style="font-weight:700">Budget ${gbp(j.budget[0])}–${gbp(j.budget[1])}</div>
 <div class="ft"><span>${n} bid${n===1?'':'s'}</span><span class="nw">${left(j.ends)}</span></div></a>`}).join(''):`<div class="empty">${S.loading?'Loading jobs…':'No open jobs match that. Try another trade or clear the search.'}</div>`}

/* job page */
V.job=()=>{const j={...job(S.cur),id:S.cur},mine=j.owner===ME(),rk=ranked(j),aw=j.award,open=isOpen(j);
 return `<section class="page-h band"><div class="wrap"><a href="#jobs" style="color:#ffd21f;font-weight:600;text-decoration:none">← All jobs</a>
 <h1 style="margin-top:12px">${esc(j.title)}</h1><p>${esc(j.trade)} · ${esc(j.area)} · budget ${gbp(j.budget[0])}–${gbp(j.budget[1])} · ${j.status==='open'?left(j.ends):j.status==='complete'?'Completed':'In progress'}${j.bundle?` · Street Bundle of ${+j.bundle} homes`:''}${j.sample?' · Sample job':''}</p></div></section>
 <section class="band"><div class="wrap grid2"><div>
 <div class="panel"><h3>About the job</h3><p style="margin-top:10px;white-space:pre-line">${esc(j.desc)}</p><p class="mut" style="margin:0;font-size:14px">${mine?'You posted this job.':'Posted by a homeowner.'} The address and phone number are shared only with the trade who wins the job.</p>
 ${mine&&open&&rk.length<3?`<div class="demo-box"><b>Test helper.</b> Want to see how bids look? <button class="btn g sm" data-act="demobids" style="margin-left:6px">Invite sample trades to bid</button></div>`:''}</div>
 <div style="margin-top:22px"><h2 style="font-size:28px;margin-bottom:14px">${rk.length} bid${rk.length===1?'':'s'}, ranked by Best Value</h2>
 ${rk.length?rk.map((b,i)=>{const t=T(b.t);const won=aw&&aw.t===b.t;return `<div class="bid ${i===0&&open||won?'top':''}">
  <div class="t"><div style="display:flex;gap:12px;align-items:center"><span class="score" title="Best Value score out of 100">${b.sc.n}</span><div><b>${esc(t.name)}${b.t===ME()?' (you)':''}</b><div class="mut" style="font-size:14px">${rateTxt(t)} · replies in about ${t.resp}h</div></div></div>
  <div style="text-align:right"><div class="price tn">${gbp(b.price)}</div><div class="mut" style="font-size:13px">Start: ${esc(b.start)}${b.edited?' · edited':''}</div></div></div>
  <div class="badges">${badges(t)}${i===0&&open?'<span class="tag b">Best value</span>':''}${won?'<span class="tag y">Hired</span>':''}${b.sc.low?'<span class="tag r">Price far below typical</span>':''}</div>
  ${meter(j,b.price)}<p style="margin:10px 0 0;font-size:15px">${esc(b.msg)}</p>
  ${mine&&S.view==='customer'&&j.status==='open'?`<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn b sm" data-act="accept" data-b="${esc(b.t)}">Accept this bid</button><button class="btn g sm" data-act="msgto" data-b="${esc(b.t)}">Message</button></div>`:''}</div>`}).join(''):'<div class="panel empty">No bids yet. Local trades have been alerted.</div>'}
 </div>${thread(j,mine)}</div><aside class="side">${side(j,mine)}</aside></div></section>`};

function thread(j,mine){const me=ME();if(!me)return'';const bidders=bidsOf(j.id).map(b=>b.t);
 if(!mine&&!myBid(j.id)&&!(j.award&&j.award.t===me))return'';
 const ms=Object.values(C.msgs).filter(m=>m.job===j.id&&(m.from===me||m.to===me)).sort((a,b)=>a.at-b.at);
 const nm=id=>id===me?'You':id===j.owner?'Customer':T(id).name;
 if(mine&&!bidders.length)return'';const to=mine?(bidders.includes(S.msgTo)?S.msgTo:bidders[0]):j.owner;
 return `<div class="panel" style="margin-top:22px" id="thread"><h3>Messages</h3><p class="mut" style="font-size:14px;margin:6px 0 0">Phone numbers and the address stay hidden until a bid is accepted.</p>
 <div class="msgs">${ms.map(m=>`<div class="m ${m.from===me?'mine':''}"><small>${esc(nm(m.from))}${mine?' to '+esc(nm(m.to)):''} · ${ago(m.at)}</small>${esc(m.text)}</div>`).join('')||'<p class="mut" style="margin:0">No messages yet.</p>'}</div>
 <form id="msgform" style="margin-top:12px">${mine?`<div class="field"><label for="m-to">To</label><select id="m-to">${bidders.map(b=>`<option value="${esc(b)}" ${b===to?'selected':''}>${esc(T(b).name)}</option>`).join('')}</select></div>`:''}
 <div class="field"><label for="m-t">${mine?'Your message':'Message the customer'}</label><textarea id="m-t" required style="min-height:80px" placeholder="${mine?'Does your price include taking the old one away?':'Ask about access, parking, or anything else you need to price it properly'}"></textarea></div>
 <button class="btn b sm" type="submit">Send</button></form></div>`}

function side(j,mine){const me=ME(),mb=myBid(j.id),open=isOpen(j);
 if(j.status==='open'){
  if(S.view==='trade'&&!mine){
   if(!LOGGED)return `<div class="panel"><h3>Bid on this job, free</h3><p style="margin-top:8px">Log in or join as a trade to bid.</p><a class="btn y" href="#join" style="width:100%">Join as a trade</a></div>`;
   if(!isTrade())return `<div class="panel"><h3>Finish your trade sign-up</h3><p style="margin-top:8px">Customers only see bids from checked trades. Add your ID and insurance to start bidding.</p><a class="btn y" href="#join" style="width:100%">Continue sign-up</a></div>`;
   if(!open)return `<div class="panel"><h3>Closed for bids</h3><p style="margin-top:8px">This job is no longer taking bids.</p></div>`;
   const pr=mb?mb.price:'';const rk=ranked(j),pos=mb?rk.findIndex(b=>b.t===me)+1:0;
   return `<div class="panel"><h3>${mb?'Your bid':'Place a bid, free'}</h3>${mb?`<p style="margin-top:8px">You're ranked <b>${pos} of ${rk.length}</b> on Best Value. Faster replies and full verification raise your score without cutting your price.</p>`:'<p class="mut" style="font-size:15px;margin-top:6px">Fixed price. The customer\'s money goes into SafeHold when they accept.</p>'}
   <form id="bidform"><div class="field"><label for="b-p">Your fixed price (£)</label><input id="b-p" type="number" inputmode="numeric" min="1" required value="${pr}" placeholder="${Math.round((j.budget[0]+j.budget[1])/2)}"></div><div id="bidprev"></div>
   <div class="field"><label for="b-s">Earliest start</label><select id="b-s">${['Tomorrow','This week','Next week','In 2 weeks','Next month'].map(o=>`<option ${(mb?mb.start:'Next week')===o?'selected':''}>${o}</option>`).join('')}</select></div>
   <div class="field"><label for="b-m">Message to the customer</label><textarea id="b-m" required placeholder="What's included, materials, guarantee…">${mb?esc(mb.msg):''}</textarea></div>
   <button class="btn y" type="submit" style="width:100%">${mb?'Update bid':'Submit bid for £0'}</button></form>
   ${mb?`<button class="btn g sm" data-act="withdraw" style="margin-top:10px">Withdraw bid</button>`:''}
   ${mb&&j.sample?`<div class="demo-box"><b>Test helper.</b> This is a sample job, so nobody real will accept. <button class="btn g sm" data-act="demoaccept" style="margin-top:8px">Have the sample customer accept my bid</button></div>`:''}</div>`}
  if(S.view==='customer'&&mine)return `<div class="panel"><h3>Choosing a trade</h3><p style="margin-top:8px">Compare the bids, message trades with questions, then accept one. The price is locked as soon as you do.</p>
   <div class="note y" style="margin-top:12px">Tip: a price far below the others often leaves things out. Ask what's included before you accept.</div>
   <div class="kv" style="margin-top:14px"><span>Bids received</span><span class="v">${bidsOf(j.id).length}</span><span>Closes</span><span class="v">${left(j.ends)}</span></div>
   <button class="btn g sm" data-act="deljob" style="margin-top:14px">Delete this job</button></div>`;
  return `<div class="panel"><h3>${S.view==='trade'?'This is your own job':'Want to bid on this?'}</h3><p style="margin-top:8px">${S.view==='trade'?'Switch to Customer to manage the bids.':'Switch to Trade at the top of the page to place a free bid.'}</p><button class="btn b" data-act="role" data-v="${S.view==='trade'?'customer':'trade'}">Switch to ${S.view==='trade'?'customer':'trade'}</button></div>`}
 const aw=j.award,tot=total(j),isT=aw.t===me&&S.view==='trade',isC=mine&&S.view==='customer';
 if(!isT&&!isC)return `<div class="panel"><h3>Job awarded</h3><p style="margin-top:8px">${esc(T(aw.t).name)} won this job.${aw.t===me||mine?` Switch to ${mine?'Customer':'Trade'} to manage it.`:''}</p></div>`;
 const held=j.funded?j.ms.reduce((a,s,i)=>a+(s==='held'?msAmt(j,i):0),0):0,pend=(j.vars||[]).filter(v=>v.st==='pend'),fee=feeFor(aw.t,tot);
 let h=`<div class="panel"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><h3>Locked Quote</h3><span class="tag ${j.status==='complete'?'g':'y'}">${j.status==='complete'?'Complete':'In progress'}</span></div>
 <div class="kv" style="margin-top:12px"><span>${isT?'Customer':'Trade'}</span><span class="v">${isT?'Homeowner':esc(T(aw.t).name)}</span><span>Agreed price</span><span class="v">${gbp(aw.price)}</span>
 ${(j.vars||[]).filter(v=>v.st==='ok').map(v=>`<span>Approved extra</span><span class="v">+${gbp(v.amt)}</span>`).join('')}
 ${isC?`<span>SafeHold protection (1.5%)</span><span class="v">${gbp(custFee(tot))}</span><span class="tot">You pay</span><span class="v tot">${gbp(tot+custFee(tot))}</span>`:`<span>Your fee${fee===0?' (Founding offer)':''}</span><span class="v">−${gbp(fee)}</span><span class="tot">You receive</span><span class="v tot">${gbp(tot-fee)}</span>`}</div>
 <p class="mut" style="font-size:14px;margin:10px 0 0">${isC?'Phone and address are now shared with your trade (not shown in this test version).':'The customer\'s address and phone number are now unlocked (not shown in this test version).'}</p></div>`;
 h+=`<div class="panel"><h3>SafeHold stages</h3>${!j.funded?`<p style="margin-top:8px">${isC?'Fund SafeHold so the trade can book you in. Nothing is released until you say so.':'Waiting for the customer to fund SafeHold.'}</p>${isC?`<button class="btn y" data-act="fund" style="width:100%">Fund ${gbp(tot+custFee(tot))} into SafeHold</button>`:''}`:`<p class="mut" style="font-size:15px;margin-top:6px">${gbp(held)} held right now.</p>`}
 ${MS.map(([n],i)=>{const st=j.funded?j.ms[i]:'due',a=msAmt(j,i),canRel=isC&&j.funded&&st==='held'&&(i===0||j.ms[i-1]==='released');return `<div class="ms"><span class="dot ${st==='released'?'rel':st==='held'?'held':''}">${st==='released'?'<svg width="14" height="14" viewBox="0 0 24 24"><path d="m5 12 5 5 9-10" fill="none" stroke="#fff" stroke-width="3.5"/></svg>':''}</span>
  <div><b>${n}</b><div class="mut" style="font-size:13px">${st==='released'?'Released':st==='held'?'Held in SafeHold':'Not funded'} · ${gbp(a)}</div></div>${canRel?`<button class="btn b sm" data-act="release" data-i="${i}">Release</button>`:'<span></span>'}</div>`}).join('')}
 ${isT&&j.sample&&j.funded&&j.status!=='complete'?`<div class="demo-box"><b>Test helper.</b> <button class="btn g sm" data-act="demorelease">Sample customer releases the next stage</button></div>`:''}</div>`;
 if(j.status!=='complete'){h+=`<div class="panel"><h3>Variations</h3>`+(pend.length?pend.map(v=>`<div class="note y" style="margin-top:10px"><b>+${gbp(v.amt)}</b> requested: ${esc(v.why)}${isC?`<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn b sm" data-act="vok" data-v="${esc(v.id)}">Approve</button><button class="btn g sm" data-act="vno" data-v="${esc(v.id)}">Decline</button></div>`:'<div class="mut" style="font-size:13px;margin-top:6px">Waiting for the customer.</div>'}</div>`).join(''):'<p class="mut" style="font-size:15px;margin-top:6px">No changes to the price.</p>')
  +(isT?`<form id="varform" style="margin-top:12px"><div class="row2"><div class="field"><label for="v-a">Extra cost (£)</label><input id="v-a" type="number" min="1" required></div><div class="field"><label for="v-w">Reason</label><input id="v-w" required placeholder="What you found"></div></div><button class="btn g sm" type="submit">Send variation request</button></form>`:'')+'</div>'}
 if(j.status==='complete'&&isC)h+=j.review?`<div class="panel"><h3>Your review</h3><div class="stars" style="margin:8px 0">${Array.from({length:j.review.s},()=>star).join('')}</div><p>${esc(j.review.t)}</p><span class="tag g">Verified paid job</span></div>`
  :`<div class="panel"><h3>Leave a verified review</h3><form id="revform"><div class="stars">${[1,2,3,4,5].map(n=>`<button type="button" data-act="star" data-n="${n}" aria-label="${n} stars"><svg viewBox="0 0 24 24"><path fill="${n<=S.rs?'#f5b400':'var(--line)'}" d="m12 2 3 6.6 7.2.7-5.4 4.8 1.6 7.1L12 17.5 5.6 21.2l1.6-7.1L1.8 9.3 9 8.6Z"/></svg></button>`).join('')}</div>
  <div class="field"><label for="rv-t">How did it go?</label><textarea id="rv-t" required></textarea></div><button class="btn y" type="submit">Post review</button></form></div>`;
 return h}
function bidPreview(){const el=$('#bidprev'),inp=$('#b-p');if(!el||!inp)return;const p=+inp.value,j=job(S.cur);if(!(p>0)){el.innerHTML='';return}
 const me=ME(),f=feeFor(me,p),pl=T(me).plan;
 el.innerHTML=`<div class="field">${meter(j,p)}<div class="kv" style="margin-top:10px"><span>Cost to bid</span><span class="v">£0</span><span>Fee if you win${f===0?' (Founding offer)':' ('+PLANS[pl].name+')'}</span><span class="v">${gbp(f)}</span><span class="tot">You'd receive</span><span class="v tot">${gbp(p-f)}</span></div></div>`}

/* post a job */
V.post=()=>{const d=S.draft;return `<section class="page-h band"><div class="wrap"><h1>Post a job</h1><p>Free to post. Checked local trades will bid, and you choose who to hire.</p></div></section>
<section class="band"><div class="wrap grid2"><form class="panel" id="postform">
 ${LOGGED?'':'<div class="note y" style="margin-bottom:16px">You\'ll create a free account when you post, so trades can reply and your job is saved.</div>'}
 <div class="row2"><div class="field"><label for="p-t">Trade</label><select id="p-t">${TRADES.map(t=>`<option ${d.trade===t?'selected':''}>${t}</option>`).join('')}</select></div>
 <div class="field"><label for="p-pc">Postcode</label><input id="p-pc" required value="${esc(d.pc||(A&&A.postcode)||'')}" placeholder="LS6 2AB" autocomplete="postal-code"></div></div>
 <div class="field"><label for="p-ti">Job title</label><input id="p-ti" required maxlength="80" value="${esc(d.title||'')}" placeholder="Replace a leaking kitchen tap"></div>
 <div class="field"><label for="p-d">Describe the job</label><textarea id="p-d" required placeholder="What's wrong, what you'd like done, how to get to it, anything already bought">${esc(d.desc||'')}</textarea></div>
 <div class="row2"><div class="field"><label for="p-lo">Budget from (£)</label><input id="p-lo" type="number" min="20" required value="${d.lo||200}"></div><div class="field"><label for="p-hi">Budget up to (£)</label><input id="p-hi" type="number" min="20" required value="${d.hi||450}"></div></div>
 <div class="field note"><label style="margin:0;display:flex;gap:10px;align-items:center"><input type="checkbox" id="p-b" ${d.bundle?'checked':''}> Make it a Street Bundle and invite neighbours</label>
 <div id="bwrap" style="margin-top:10px;${d.bundle?'':'display:none'}"><label for="p-h">Homes taking part (including yours)</label><input id="p-h" type="number" min="2" max="20" value="${d.homes||3}"></div></div>
 <button class="btn y" type="submit" style="width:100%">${LOGGED?'Post job free':'Continue: create account and post'}</button></form>
 <aside class="side"><div class="panel"><h3>What happens next</h3><div class="kv" style="margin-top:12px;grid-template-columns:minmax(0,1fr)">
 <span>1. Local checked trades are alerted straight away.</span><span>2. Bids arrive, ranked by Best Value, each with a fair-price check.</span><span>3. You accept one, and the price is locked.</span><span>4. Fund SafeHold and release it stage by stage.</span></div>
 <div class="note y" style="margin-top:14px">Your phone number and address stay private until you choose a trade.</div></div></aside></div></section>`};
function createJob(d){const id=rid('j');let lo=+d.lo,hi=+d.hi;if(hi<lo)[lo,hi]=[hi,lo];
 put('jobs',id,{owner:ME(),trade:d.trade,title:d.title,desc:d.desc,area:d.pc.toUpperCase(),budget:[lo,hi],at:NOW(),ends:NOW()+3*DAY,status:'open',bundle:d.bundle?Math.max(2,+d.homes||2):0,award:null,ms:null,funded:false,vars:[],review:null,sample:false});
 S.cur=id;ls.set('mc.cur',id);S.view='customer';ls.set('mc.view','customer');S.draft={};location.hash='job';render(true);toast('Job posted. Local trades are being alerted.')}

/* pricing */
V.pricing=()=>{const cur=isTrade()?T(ME()).plan:null;return `<section class="page-h band"><div class="wrap"><h1>Bid free. Pay only when you get paid.</h1><p>No lead fees, no credits, no fixed contract. Pick the plan that fits how much work you win.</p></div></section>
<section class="band"><div class="wrap"><div style="margin-bottom:20px">${foundBox()}</div>
 <div class="plans">${Object.entries(PLANS).map(([k,p])=>`<div class="plan ${k==='pro'?'hot':''}">
 <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap"><h3>${p.name}</h3>${k==='pro'?'<span class="tag b">Most popular</span>':''}${cur===k?'<span class="tag g">Your plan</span>':''}</div>
 <div class="pr">£${k==='pro'&&meT()&&meT().founding?19:p.price}<small> /month${k==='pro'&&meT()&&meT().founding?', Founding price':''}</small></div><div style="font-weight:700">${p.rate*100}% on won jobs, capped at ${gbp(p.cap)} per job</div>
 <ul>${({starter:['Unlimited free bids','SafeHold payments on every job','Verified profile and paid-job reviews'],pro:['Everything in Starter','4 Spotlight bids a month, pinned top','Win Streak bonuses','Payout within 24 hours of release','Trade supplier discounts'],elite:['Everything in Pro','Unlimited Spotlight bids','First look at Street Bundles','3 team seats','Free mini-website with your reviews']})[k].map(x=>`<li>${x}</li>`).join('')}</ul>
 <button class="btn ${k==='pro'?'b':'g'}" data-act="plan" data-v="${k}" ${cur===k?'disabled':''}>${cur===k?'Current plan':'Choose '+p.name}</button></div>`).join('')}</div></div></section>
<section class="band" style="padding-top:0"><div class="wrap grid2"><div class="panel"><h2 style="font-size:28px">What would you pay each month?</h2><div id="calcout" style="margin-top:18px"></div><p class="demo">Pay-per-lead estimate uses your own figures for lead price and leads bought per job won. Members report Checkatrade lead fees of about £5–£40.</p></div>
 <div class="panel"><div class="field"><label for="c-w">Jobs won per month: <span id="c-wv"></span></label><input type="range" id="c-w" min="1" max="20" value="${S.calc.w}"></div>
 <div class="field"><label for="c-v">Average job value (£)</label><input type="number" id="c-v" min="50" value="${S.calc.v}"></div>
 <div class="row2"><div class="field"><label for="c-l">Leads bought per job won</label><input type="number" id="c-l" min="1" value="${S.calc.l}"></div><div class="field"><label for="c-p">Price per lead (£)</label><input type="number" id="c-p" min="0" value="${S.calc.p}"></div></div></div></div></section>
<section class="band" style="padding-top:0"><div class="wrap"><h2 style="margin-bottom:18px">Bonuses that reward good work</h2><div class="steps">
 <div class="step"><div class="k">3</div><h3>Win Streak</h3><p>Win 3 jobs in a month and your next fee is halved. Win 5 and next month's plan is free.</p></div>
 <div class="step"><div class="k">10</div><h3>Five-Star Bonus</h3><p>£20 credit for every 10 five-star reviews from paid jobs.</p></div>
 <div class="step"><div class="k">£</div><h3>Refer a trade</h3><p>When a trade you invite wins their first job, you both get a month free.</p></div>
 <div class="step"><div class="k">%</div><h3>Partner perks</h3><p>Discounts at merchants, on van insurance, workwear and accounting software.</p></div></div></div></section>`};
function calc(){const o=$('#calcout');if(!o)return;const c=S.calc,v=Math.max(50,+c.v||0),w=c.w;$('#c-wv').textContent=w;
 const rows=[['Starter',w*tradeFee(v,'starter')],['Pro',29+w*tradeFee(v,'pro')],['Elite',79+w*tradeFee(v,'elite')],['Pay per lead',w*(+c.l||0)*(+c.p||0)]];
 const mx=Math.max(...rows.map(r=>r[1]),1),best=Math.min(...rows.slice(0,3).map(r=>r[1])),sav=tradeFee(v,'starter')-tradeFee(v,'pro'),be=sav>0?Math.ceil(29/sav):null;
 o.innerHTML=`<div class="bars">${rows.map(([n,x])=>`<div class="br"><span>${n}</span><div style="background:var(--soft);border-radius:7px"><div class="bar ${n==='Pay per lead'?'lead':x===best?'best':''}" style="width:${Math.max(2,x/mx*100)}%"></div></div><span class="v tn">${gbp(x)}</span></div>`).join('')}</div>
 <p style="margin-top:6px">With ${w} job${w>1?'s':''} a month at ${gbp(v)}, <b>${rows.find(r=>r[1]===best)[0]}</b> costs you least. ${be?`Pro pays for itself once you win <b>${be} job${be>1?'s':''}</b> a month.`:''}</p>`}

/* dashboards */
V.dashboard=()=>{const me=ME();
 if(!LOGGED)return `<section class="page-h band"><div class="wrap"><h1>${S.view==='trade'?'Your trade dashboard':'My jobs'}</h1><p>Log in to see your jobs, bids and payments.</p></div></section><section class="band"><div class="wrap"><a class="btn y" href="#account">Log in or sign up</a></div></section>`;
 if(S.view==='trade'){if(!isTrade())return `<section class="page-h band"><div class="wrap"><h1>Your trade dashboard</h1><p>Finish your trade sign-up to start bidding.</p></div></section><section class="band"><div class="wrap grid2"><div class="panel"><h3>Sign-up progress</h3>${wizSummary()}<a class="btn y" href="#join" style="margin-top:14px">Continue sign-up</a></div><div>${foundBox()}</div></div></section>`;
  const wins=jobsList().filter(j=>j.award&&j.award.t===me),relOf=j=>j.funded?j.ms.reduce((b,s,i)=>b+(s==='released'?msAmt(j,i):0),0):0;
  const rel=wins.reduce((a,j)=>a+relOf(j),0),fees=wins.reduce((a,j)=>a+feeFor(me,total(j))*(relOf(j)/total(j)),0);
  const bids=jobsList().filter(j=>isOpen(j)&&myBid(j.id)),n=wins.filter(j=>NOW()-(j.award.at||0)<30*DAY).length,t=T(me),tr=meT();
  return `<section class="page-h band"><div class="wrap"><h1>${esc(t.name)}</h1><p>${PLANS[t.plan].name} plan${t.founding?' · Founding Member':''}${t.feeFreeUntil>NOW()?' · 0% fees until '+new Date(t.feeFreeUntil).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'}):''}</p></div></section>
 <section class="band"><div class="wrap"><div class="kpis"><div class="kpi"><small>Jobs won, last 30 days</small><div class="n">${n}</div></div><div class="kpi"><small>Paid out to you</small><div class="n">${gbp(rel-fees)}</div></div>
 <div class="kpi"><small>Fees paid, all from wins</small><div class="n">${gbp(fees)}</div></div><div class="kpi"><small>Spent on leads</small><div class="n">£0</div></div></div>
 <div class="grid2"><div><div class="panel"><h3>Live bids</h3>${bids.length?`<div class="scroll" style="margin-top:12px;border:0"><table class="tbl"><thead><tr><th>Job</th><th>Your price</th><th>Rank</th><th>Closes</th></tr></thead><tbody>${bids.map(j=>{const rk=ranked(j),p=rk.findIndex(b=>b.t===me)+1;return `<tr><td><a href="#job" data-act="open" data-j="${esc(j.id)}">${esc(j.title)}</a></td><td class="nw tn">${gbp(myBid(j.id).price)}</td><td class="nw">${p} of ${rk.length}</td><td class="nw">${left(j.ends)}</td></tr>`}).join('')}</tbody></table></div>`:'<p class="mut" style="margin-top:8px">No live bids. <a href="#jobs">Find work</a></p>'}</div>
 <div class="panel"><h3>Jobs won</h3>${wins.length?wins.map(j=>`<div class="ms" style="grid-template-columns:minmax(0,1fr) auto"><div><a href="#job" data-act="open" data-j="${esc(j.id)}"><b>${esc(j.title)}</b></a><div class="mut" style="font-size:13px">${j.funded?j.ms.filter(s=>s==='released').length:0} of 3 stages released · ${gbp(total(j))}</div></div><span class="tag ${j.status==='complete'?'g':'y'}">${j.status==='complete'?'Complete':'In progress'}</span></div>`).join(''):'<p class="mut" style="margin-top:8px">Nothing won yet. Your first win shows here.</p>'}</div></div>
 <aside class="side"><div class="panel"><h3>Win Streak</h3><p class="mut" style="font-size:15px;margin-top:6px">${n>=3?'Next fee halved!':`${3-n} more win${3-n>1?'s':''} this month to halve your next fee.`}</p><div class="prog"><span style="width:${Math.min(100,n/3*100)}%"></span></div>
 <p class="mut" style="font-size:15px;margin-top:14px">${Math.max(0,5-n)} more for a free month.</p><div class="prog"><span style="width:${Math.min(100,n/5*100)}%;background:var(--yel)"></span></div></div>
 <div class="panel"><h3>Your checks</h3><div class="badgerow" style="margin-top:10px">${badges(t)}</div><div class="kv" style="margin-top:12px"><span>Verification</span><span class="v">${verTxt(t.ver)}</span>${tr.insExpiry?`<span>Insurance expires</span><span class="v">${new Date(tr.insExpiry).toLocaleDateString('en-GB')}</span>`:''}<span>Areas</span><span class="v">${esc((tr.areas||[]).join(', '))}</span></div>
 ${tr.insExpiry&&tr.insExpiry-NOW()<30*DAY?'<p class="warnt">Your insurance expires within 30 days. Upload the renewal to keep your badge.</p>':''}<a class="btn g sm" href="#join" style="margin-top:14px">Update details</a></div></aside></div></div></section>`}
 const mj=jobsList().filter(j=>j.owner===me).sort((a,b)=>b.at-a.at);
 return `<section class="page-h band"><div class="wrap"><h1>My jobs</h1><p>Everything you've posted, with what's held in SafeHold.</p></div></section>
 <section class="band"><div class="wrap"><div class="kpis"><div class="kpi"><small>Jobs posted</small><div class="n">${mj.length}</div></div><div class="kpi"><small>Held in SafeHold</small><div class="n">${gbp(mj.reduce((a,j)=>a+(j.funded&&j.ms?j.ms.reduce((b,s,i)=>b+(s==='held'?msAmt(j,i):0),0):0),0))}</div></div><div class="kpi"><small>Bids waiting</small><div class="n">${mj.filter(isOpen).reduce((a,j)=>a+bidsOf(j.id).length,0)}</div></div></div>
 <div class="jobs">${mj.map(j=>`<a class="jcard" href="#job" data-act="open" data-j="${esc(j.id)}"><div class="meta"><span class="tag b">${esc(j.trade)}</span><span class="tag ${j.status==='open'?'':j.status==='complete'?'g':'y'}">${j.status==='open'?(isOpen(j)?'Taking bids':'Closed'):j.status==='complete'?'Complete':'In progress'}</span></div><h3>${esc(j.title)}</h3><div class="mut">${esc(j.area)}</div><div class="ft"><span>${j.status==='open'?bidsOf(j.id).length+' bids':esc(T(j.award.t).name)}</span><span>${j.status==='open'?left(j.ends):gbp(total(j))}</span></div></a>`).join('')||'<div class="empty">You haven\'t posted a job yet.</div>'}</div>
 <a class="btn y" href="#post" style="margin-top:20px">Post a job</a></div></section>`};

/* ---------- accounts ---------- */
V.account=()=>{if(LOGGED&&A){const tr=meT();return `<section class="page-h band"><div class="wrap"><h1>Your account</h1><p>${esc(A.name)}${A.email?' · '+esc(A.email):''}</p></div></section>
<section class="band"><div class="wrap grid2"><form class="panel" id="profform"><h3>Your details</h3><div style="margin-top:14px">
 <div class="field"><label for="a-n">Full name</label><input id="a-n" required value="${esc(A.name)}" autocomplete="name"></div>
 <div class="row2"><div class="field"><label for="a-ph">Mobile</label><input id="a-ph" type="tel" value="${esc(A.phone||'')}" autocomplete="tel"></div><div class="field"><label for="a-pc">Postcode</label><input id="a-pc" value="${esc(A.postcode||'')}" autocomplete="postal-code"></div></div>
 <div class="field"><label for="a-e">Email</label><input id="a-e" type="email" value="${esc(A.email||'')}" ${mode==='local'?'readonly':''} autocomplete="email"></div>
 <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn b" type="submit">Save details</button><button class="btn g" type="button" data-act="logout">Log out</button></div></div></form>
 <aside class="side"><div class="panel"><h3>Trade profile</h3>${tr&&tr.active?`<div class="badgerow" style="margin-top:10px">${badges(T(ME()))}</div><div class="kv" style="margin-top:12px"><span>Business</span><span class="v">${esc(tr.name)}</span><span>Plan</span><span class="v">${PLANS[tr.plan||'starter'].name}</span><span>Verification</span><span class="v">${verTxt(tr.ver)}</span></div><a class="btn g sm" href="#join" style="margin-top:14px">Update trade details</a>`
 :`<p style="margin-top:8px">${A.tradeDraft?'You started signing up as a trade.':'Do you do trade work too? Bid on local jobs for free.'}</p>${A.tradeDraft?wizSummary():''}<a class="btn y" href="#join" style="margin-top:12px">${A.tradeDraft?'Continue trade sign-up':'Join as a trade'}</a>`}</div>
 <div class="panel"><h3>Where your data is saved</h3><p style="margin-top:8px"><span class="pill ${mode==='shared'?'':'loc'}"><i></i>${mode==='shared'?'Shared test database':'This device only'}</span></p><p class="mut" style="font-size:14px;margin:0">${mode==='shared'?'Jobs, bids, messages and reviews are shared with everyone who has this page. Your private details (phone, insurance policy, ID file names) are only visible to you.':'This browser is saving everything. Open the page signed in to Claude to use the shared database.'}</p></div>
 ${S.owner?`<form class="panel" id="townform"><h3>Launch town (owner only)</h3><div class="field" style="margin-top:12px"><label for="o-t">Town or city</label><input id="o-t" value="${esc(town())}" required></div><button class="btn g sm" type="submit">Save town</button></form>`:''}</aside></div></section>`}
 const shared=mode==='shared',known=shared&&A;
 return `<section class="page-h band"><div class="wrap"><h1>${S.atab==='up'?'Create your free account':'Log in'}</h1><p>Customers post jobs and pay through SafeHold. Tradespeople bid for free.</p></div></section>
<section class="band"><div class="wrap grid2"><div class="panel"><div class="tabbtns" role="tablist"><button data-act="atab" data-v="up" class="${S.atab==='up'?'on':''}" role="tab">Sign up</button><button data-act="atab" data-v="in" class="${S.atab==='in'?'on':''}" role="tab">Log in</button></div>
 ${S.atab==='up'?(known?`<p>You already have an account on this page as <b>${esc(A.name)}</b>.</p><button class="btn y" data-act="login">Log in as ${esc(A.name.split(' ')[0])}</button>`:`<form id="signup">
 <fieldset style="border:0;padding:0;margin:0 0 16px"><legend style="font-weight:600;font-size:14px;margin-bottom:8px">I want to</legend><div class="rcs">
 <label class="rc"><input type="radio" name="role" id="su-c" value="customer" ${S.join?'':'checked'}><span>Hire trades<small>Post jobs, compare bids</small></span></label>
 <label class="rc"><input type="radio" name="role" id="su-t" value="trade" ${S.join?'checked':''}><span>Find work<small>Bid on local jobs</small></span></label>
 <label class="rc"><input type="radio" name="role" id="su-b" value="both"><span>Both<small>One account</small></span></label></div></fieldset>
 <div class="field"><label for="su-n">Full name</label><input id="su-n" required autocomplete="name"></div>
 <div class="field"><label for="su-e">Email</label><input id="su-e" type="email" required autocomplete="email"></div>
 ${shared?'':'<div class="field"><label for="su-pw">Password (at least 8 characters)</label><input id="su-pw" type="password" minlength="8" required autocomplete="new-password"></div>'}
 <div class="row2"><div class="field"><label for="su-ph">Mobile</label><input id="su-ph" type="tel" required autocomplete="tel" placeholder="07700 900123"></div><div class="field"><label for="su-pc">Postcode</label><input id="su-pc" required autocomplete="postal-code" placeholder="LS6 2AB"></div></div>
 <div class="field"><label style="display:flex;gap:10px;align-items:flex-start;font-weight:500"><input type="checkbox" id="su-ok" required> I agree to the MyChecka terms and privacy policy (draft for this test version)</label></div>
 <div id="su-err"></div><button class="btn y" type="submit" style="width:100%">Create account</button></form>`)
 :(shared?(A?`<p>Signed in to Claude as the account that created <b>${esc(A.name)}</b>.</p><button class="btn y" data-act="login">Log in</button>`:'<p>No MyChecka account is linked to your Claude sign-in yet.</p><button class="btn y" data-act="atab" data-v="up">Create one</button>')
 :`<form id="login"><div class="field"><label for="li-e">Email</label><input id="li-e" type="email" required autocomplete="email"></div><div class="field"><label for="li-pw">Password</label><input id="li-pw" type="password" required autocomplete="current-password"></div><div id="li-err"></div><button class="btn y" type="submit" style="width:100%">Log in</button></form>`)}</div>
 <aside class="side"><div class="panel"><h3>Why sign up</h3><div class="kv" style="margin-top:12px;grid-template-columns:minmax(0,1fr)"><span>Your jobs, bids, messages and reviews are saved.</span><span>Your phone and address stay private until you choose a trade.</span><span>Trades get a checked profile with badges customers trust.</span></div>
 <p class="hint">${shared?'In this test version you sign in with your Claude account, so there is no password. The live site would use email and password, or a sign-in link sent by email.':'In this test version accounts are saved in this browser only.'}</p></div>${foundBox()}</aside></div></section>`};
async function signUp(){const role=(document.querySelector('input[name=role]:checked')||{}).value||'customer',name=$('#su-n').value.trim(),email=$('#su-e').value.trim().toLowerCase(),phone=$('#su-ph').value.trim(),pc=$('#su-pc').value.trim().toUpperCase();
 const err=m=>{$('#su-err').innerHTML=`<p class="err">${esc(m)}</p>`};
 if(!/^[A-Z]{1,2}[0-9][A-Z0-9]?\s?[0-9][A-Z]{2}$/.test(pc))return err('Enter a full UK postcode, like LS6 2AB.');
 if(!/^(\+447\d{9}|07\d{9})$/.test(phone.replace(/[\s()-]/g,'')))return err('Enter a UK mobile number, like 07700 900123.');
 const a={uid:uid||rid('u'),name,email,phone,postcode:pc,roles:{customer:role!=='trade',trade:role!=='customer'},created:NOW()};
 if(mode==='local'){const accs=ls.get('mc.accounts',{});if(accs[email])return err('There is already an account with that email. Log in instead.');a.pw=await hash($('#su-pw').value)}
 uid=a.uid;LOGGED=true;ls.del('mc.out');saveAccount(a);afterAuth(role!=='customer')}
function afterAuth(trade){toast(`Welcome, ${A.name.split(' ')[0]}.`);
 if(S.draft&&S.draft.pending){createJob(S.draft);return}
 if(trade){S.view='trade';ls.set('mc.view','trade');location.hash='join'}else location.hash=S.after||'dashboard';S.after=null;render(true)}
async function logIn(){const email=$('#li-e').value.trim().toLowerCase(),accs=ls.get('mc.accounts',{}),a=accs[email];
 if(!a||a.pw!==await hash($('#li-pw').value)){$('#li-err').innerHTML='<p class="err">That email and password don\'t match an account on this device.</p>';return}
 A=a;uid=a.uid;LOGGED=true;ls.set('mc.session',email);afterAuth(false)}

/* ---------- trade sign-up steps ---------- */
const STEPS=['Business details','Trades and areas','Photo ID','Insurance','Registrations','Companies House','Review and go live'];
function wiz(){if(!S.wiz)S.wiz={trades:[],cover:'2',idType:'Passport',structure:'Sole trader',doesGas:true,radius:'10',...((A&&A.tradeDraft)||{})};return S.wiz}
const areas=w=>(w.areas||'').toUpperCase().split(/[\s,;]+/).filter(x=>/^[A-Z]{1,2}[0-9][A-Z0-9]?$/.test(x));
const gasRel=w=>(w.trades||[]).includes('Plumber'),elecRel=w=>(w.trades||[]).includes('Electrician');
function stepState(i,w){w=w||wiz();const today=new Date().toISOString().slice(0,10);
 switch(i){case 0:return w.biz&&w.structure&&w.phone?'done':'todo';
 case 1:return(w.trades||[]).length&&areas(w).length?'done':'todo';
 case 2:return w.idFile&&w.idConfirm?'done':'todo';
 case 3:return w.insurer&&w.policy&&w.cover&&w.expiry&&w.expiry>today&&w.insFile?'done':'todo';
 case 4:{if(!gasRel(w)&&!elecRel(w))return w.tm?'done':'opt';if(gasRel(w)&&w.doesGas&&!/^\d{7}$/.test(w.gasNo||''))return 'todo';if(elecRel(w)&&!(w.scheme&&w.schemeNo))return gasRel(w)&&w.doesGas?'done':'opt';return 'done'}
 case 5:return w.structure!=='Limited company'?'skip':(/^([0-9]{8}|[A-Z]{2}[0-9]{6})$/.test((w.chNo||'').toUpperCase().replace(/\s/g,''))&&w.chName?'done':'todo');
 default:return readyToGo(w)?'done':'todo'}}
const readyToGo=w=>[0,1,2,3].every(i=>stepState(i,w)==='done')&&stepState(4,w)!=='todo'&&stepState(5,w)!=='todo';
function earned(w){const b={};if(stepState(2,w)==='done')b.id=true;if(stepState(3,w)==='done')b.ins=true;if(gasRel(w)&&w.doesGas&&/^\d{7}$/.test(w.gasNo||''))b.gas=true;if(elecRel(w)&&w.scheme&&w.schemeNo)b.elec=w.scheme;if(stepState(5,w)==='done')b.ch=true;if((w.tm||'').trim())b.tm=true;return b}
const verOf=b=>(b.id?1:0)+(b.ins?1:0)+(b.gas||b.elec||b.ch||b.tm?1:0);
const stLab={done:'Done',todo:'Needed',opt:'Optional',skip:'Not needed'};
const stepBadge=['','','ID checked','Insured','Gas Safe / competent person','Companies House listed',''];
function wizSummary(){const w=wiz();const n=[0,1,2,3,4,5].filter(i=>stepState(i,w)!=='todo').length;return `<div class="prog"><span style="width:${n/6*100}%"></span></div><p class="mut" style="font-size:14px;margin:4px 0 0">${n} of 6 steps complete</p>`}
V.join=()=>{if(!LOGGED){S.join=true;S.atab='up';return `<section class="page-h band"><div class="wrap"><h1>Join MyChecka as a trade</h1><p>Bid on local jobs for free. Only pay when you win and get paid.</p></div></section><section class="band"><div class="wrap grid2"><div class="panel"><h3>First, create your account</h3><p style="margin-top:8px">It takes a minute. Then we'll check your business details step by step.</p><a class="btn y" href="#account">Create account</a> <button class="btn g" data-act="atabin">I have an account</button></div>${foundBox()}</div></section>`}
 const w=wiz(),i=S.step,st=stepState(i,w),e=S.errs;
 return `<section class="page-h band"><div class="wrap"><h1>${meT()&&meT().active?'Update your trade details':'Join MyChecka as a trade'}</h1><p>Each check you complete earns a badge on your bids. Customers only see bids from trades with ID and insurance checked.</p></div></section>
<section class="band"><div class="wrap"><div style="margin-bottom:20px">${foundBox()}</div><div class="wizgrid">
 <nav class="stepper" aria-label="Sign-up steps">${STEPS.map((s,k)=>{const x=stepState(k,w);return `<button class="stp ${k===i?'on':''}" data-act="step" data-i="${k}" aria-current="${k===i?'step':'false'}"><span class="sd ${x}">${x==='done'?'✓':k+1}</span><span><b>${s}</b><small>${stLab[x]}${x==='done'&&stepBadge[k]?' · '+stepBadge[k]:''}</small></span></button>`}).join('')}</nav>
 <form class="panel" id="wizform" novalidate><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><h2 style="font-size:28px">${STEPS[i]}</h2><span class="tag ${st==='done'?'g':st==='todo'?'r':''}">${stLab[st]}</span></div><div style="margin-top:16px">${stepBody(i,w,e)}</div>
 <div style="display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;margin-top:8px">${i>0?'<button class="btn g" type="button" data-act="wprev">Back</button>':'<span></span>'}${i<6?'<button class="btn b" type="submit">Save and continue</button>':`<button class="btn y" type="submit" ${readyToGo(w)?'':'disabled'}>${meT()&&meT().active?'Save changes':'Finish and go live'}</button>`}</div></form></div></div></section>`};
const fv=(k,w)=>esc(w[k]||'');
function upl(key,w,label,accept){const f=w[key],p=S.files[key];return `<div class="field"><label for="w-${key}">${label}</label><div class="upl">${p&&p.url?`<img src="${p.url}" alt="Preview of ${esc(f.name)}">`:`<span class="ph">${f?(/pdf/.test(f.type)?'PDF':'FILE'):'None'}</span>`}<div>${f?`<b style="overflow-wrap:anywhere">${esc(f.name)}</b><div class="mut" style="font-size:13px">${Math.ceil(f.size/1024)} KB · submitted</div>`:'<div class="mut" style="font-size:14px">JPG, PNG or PDF, up to 10 MB</div>'}<input type="file" id="w-${key}" data-file="${key}" accept="${accept}"></div></div></div>`}
function stepBody(i,w,e){const er=k=>e[k]?`<p class="err">${esc(e[k])}</p>`:'';switch(i){
 case 0:return `<div class="field"><label for="w-biz">Business name</label><input id="w-biz" data-w="biz" value="${fv('biz',w)}" placeholder="Harbour Plumbing & Heating">${er('biz')}</div>
 <fieldset style="border:0;padding:0;margin:0 0 16px"><legend style="font-weight:600;font-size:14px;margin-bottom:8px">How is your business set up?</legend><div class="rcs">${['Sole trader','Partnership','Limited company'].map(s=>`<label class="rc"><input type="radio" name="structure" data-w="structure" value="${s}" ${w.structure===s?'checked':''}><span>${s}</span></label>`).join('')}</div></fieldset>
 <div class="row2"><div class="field"><label for="w-phone">Business phone</label><input id="w-phone" data-w="phone" type="tel" value="${fv('phone',w)||esc(A.phone||'')}">${er('phone')}</div><div class="field"><label for="w-years">Years trading</label><select id="w-years" data-w="years">${['Under 1','1–2','3–5','6–10','Over 10'].map(y=>`<option ${w.years===y?'selected':''}>${y}</option>`).join('')}</select></div></div>`;
 case 1:return `<div class="field"><span style="display:block;font-weight:600;font-size:14px;margin-bottom:8px">Trades you do</span><div class="chips">${TRADES.map(t=>`<label class="chk"><input type="checkbox" data-wt="${t}" ${(w.trades||[]).includes(t)?'checked':''}> ${t}</label>`).join('')}</div>${er('trades')}</div>
 <div class="field"><label for="w-areas">Postcode areas you cover</label><input id="w-areas" data-w="areas" value="${fv('areas',w)}" placeholder="LS6, LS7, LS8"><p class="hint">${areas(w).length?'Covering: '+areas(w).map(esc).join(', '):'Separate with commas. Use the first half of the postcode, like LS6.'}</p>${er('areas')}</div>
 <div class="field"><label for="w-radius">How far will you travel?</label><select id="w-radius" data-w="radius">${['5','10','20','30'].map(r=>`<option value="${r}" ${w.radius===r?'selected':''}>Up to ${r} miles</option>`).join('')}</select></div>`;
 case 2:return `<div class="field"><label for="w-idType">Type of photo ID</label><select id="w-idType" data-w="idType">${['Passport','UK driving licence','National identity card'].map(x=>`<option ${w.idType===x?'selected':''}>${x}</option>`).join('')}</select></div>
 ${upl('idFile',w,'Upload a clear photo of your ID','image/*,application/pdf')}${er('idFile')}
 <div class="field"><label style="display:flex;gap:10px;align-items:flex-start;font-weight:500"><input type="checkbox" data-wb="idConfirm" ${w.idConfirm?'checked':''}> The name on this ID matches the person running the business</label>${er('idConfirm')}</div>
 <div class="note">In the live version, ID is checked by a regulated identity-check provider. This test version doesn't keep your file. It only records the file name and size.</div>`;
 case 3:{const today=new Date().toISOString().slice(0,10),soon=w.expiry&&w.expiry>today&&(new Date(w.expiry)-NOW())<30*DAY;return `<div class="row2"><div class="field"><label for="w-insurer">Insurer</label><input id="w-insurer" data-w="insurer" value="${fv('insurer',w)}" placeholder="e.g. Hiscox">${er('insurer')}</div><div class="field"><label for="w-policy">Policy number</label><input id="w-policy" data-w="policy" value="${fv('policy',w)}">${er('policy')}</div></div>
 <div class="row2"><div class="field"><label for="w-cover">Public liability cover</label><select id="w-cover" data-w="cover">${['1','2','5','10'].map(c=>`<option value="${c}" ${w.cover===c?'selected':''}>£${c} million</option>`).join('')}</select></div><div class="field"><label for="w-expiry">Expiry date</label><input id="w-expiry" data-w="expiry" type="date" min="${today}" value="${fv('expiry',w)}">${er('expiry')}${soon?'<p class="warnt">This expires within 30 days. We\'ll remind you to upload the renewal.</p>':''}</div></div>
 ${upl('insFile',w,'Upload your insurance certificate','image/*,application/pdf')}${er('insFile')}
 <div class="note">Public liability insurance isn't a legal requirement, but customers expect it and MyChecka requires it. Most policies offer £1m, £2m or £5m of cover. We check the dates and remind you before it runs out.</div>`}
 case 4:{let h='';if(gasRel(w))h+=`<div class="panel" style="padding:16px;margin-bottom:14px"><h3>Gas work</h3><div class="field" style="margin-top:10px"><label style="display:flex;gap:10px;align-items:center;font-weight:500"><input type="checkbox" data-wb="doesGas" ${w.doesGas?'checked':''}> I do gas work (boilers, cookers, gas fires)</label></div>
 ${w.doesGas?`<div class="field"><label for="w-gasNo">Gas Safe licence number</label><input id="w-gasNo" data-w="gasNo" inputmode="numeric" maxlength="7" value="${fv('gasNo',w)}" placeholder="7 digits, from the front of your ID card">${er('gasNo')}</div><p class="hint" style="margin:0">By law, all gas work must be done by a Gas Safe registered engineer. We check your number against the Gas Safe Register.</p>`:'<p class="hint">Without a Gas Safe number you can\'t bid on jobs that involve gas.</p>'}</div>`;
 if(elecRel(w))h+=`<div class="panel" style="padding:16px;margin-bottom:14px"><h3>Electrical work</h3><div class="row2" style="margin-top:10px"><div class="field"><label for="w-scheme">Competent person scheme</label><select id="w-scheme" data-w="scheme"><option value="">Not registered</option>${SCHEMES.map(s=>`<option ${w.scheme===s?'selected':''}>${s}</option>`).join('')}</select></div><div class="field"><label for="w-schemeNo">Registration number</label><input id="w-schemeNo" data-w="schemeNo" value="${fv('schemeNo',w)}">${er('schemeNo')}</div></div>
 <p class="hint" style="margin:0">Being on a competent person scheme lets you self-certify notifiable work under Part P of the Building Regulations, so customers don't need building control.</p></div>`;
 h+=`<div class="field"><label for="w-tm">TrustMark licence number (optional)</label><input id="w-tm" data-w="tm" value="${fv('tm',w)}"></div>`;
 if(!gasRel(w)&&!elecRel(w))h='<p>Your trades don\'t need a legal registration. You can still add TrustMark if you have it.</p>'+h;return h}
 case 5:return w.structure!=='Limited company'?`<p>You're set up as a <b>${esc(w.structure)}</b>, so there's no Companies House number to check. You can skip this step.</p>`
 :`<div class="row2"><div class="field"><label for="w-chNo">Company number</label><input id="w-chNo" data-w="chNo" value="${fv('chNo',w)}" maxlength="8" placeholder="12345678 or SC123456">${er('chNo')}</div><div class="field"><label for="w-chName">Registered company name</label><input id="w-chName" data-w="chName" value="${fv('chName',w)}">${er('chName')}</div></div><p class="hint">Company numbers are 8 characters. We check the name and status against Companies House records.</p>`;
 default:{const b=earned(w);return `<div class="kv" style="grid-template-columns:minmax(0,1fr) auto">${STEPS.slice(0,6).map((s,k)=>`<span>${s}</span><span class="v"><span class="tag ${stepState(k,w)==='done'?'g':stepState(k,w)==='todo'?'r':''}">${stLab[stepState(k,w)]}</span></span>`).join('')}</div>
 <h3 style="margin-top:20px">Badges you'll show on every bid</h3><div class="badgerow" style="margin-top:10px">${badges({badges:b,insCover:+w.cover,founding:false})}</div>
 <p style="margin-top:14px">Verification level: <b>${verTxt(verOf(b))}</b>. ${verOf(b)<3?'Adding a registration or Companies House number takes you to fully verified, which raises your Best Value score.':''}</p>
 ${meT()&&meT().active?'':foundLeft()>0?`<div class="note y">You'll be Founding Member ${FOUND-foundLeft()+1} of ${FOUND} in ${esc(town())}: 0% fees for 90 days, then Pro at £19 a month for life.</div>`:'<div class="note">The Founding Member spots are all taken. You\'ll start on the free Starter plan.</div>'}
 ${readyToGo(w)?'':'<p class="err">Finish the steps marked "Needed" to go live.</p>'}
 <p class="hint">In this test version, badges show as soon as you submit. In the live version our team checks each document first.</p>`}}}
function validate(i,w){const e={},today=new Date().toISOString().slice(0,10);
 if(i===0){if(!w.biz)e.biz='Enter your business name.';if(!w.phone)e.phone='Enter a phone number customers can reach after they hire you.'}
 if(i===1){if(!(w.trades||[]).length)e.trades='Pick at least one trade.';if(!areas(w).length)e.areas='Add at least one postcode area, like LS6.'}
 if(i===2){if(!w.idFile)e.idFile='Upload a photo of your ID.';if(!w.idConfirm)e.idConfirm='Tick to confirm the name matches.'}
 if(i===3){if(!w.insurer)e.insurer='Enter your insurer.';if(!w.policy)e.policy='Enter your policy number.';if(!w.expiry)e.expiry='Enter the expiry date.';else if(w.expiry<=today)e.expiry='This policy has expired. Upload a current one.';if(!w.insFile)e.insFile='Upload your certificate.'}
 if(i===4){if(gasRel(w)&&w.doesGas&&!/^\d{7}$/.test(w.gasNo||''))e.gasNo='Gas Safe licence numbers are 7 digits.';if(elecRel(w)&&w.scheme&&!w.schemeNo)e.schemeNo='Add your registration number.'}
 if(i===5&&w.structure==='Limited company'){if(!/^([0-9]{8}|[A-Z]{2}[0-9]{6})$/.test((w.chNo||'').toUpperCase().replace(/\s/g,'')))e.chNo='That doesn\'t look like a Companies House number.';if(!w.chName)e.chName='Enter the registered name.'}
 return e}
function saveDraft(){const w=clone(wiz());saveAccount({...A,tradeDraft:w,roles:{...(A.roles||{}),trade:true}})}
function goLive(){const w=wiz();if(!readyToGo(w))return;const b=earned(w),old=meT()||{},first=!old.active,fl=foundLeft()>0;
 const t={name:w.biz,structure:w.structure,trades:w.trades,areas:areas(w),radius:+w.radius||10,resp:old.resp||4,ver:verOf(b),badges:b,insCover:+w.cover,insExpiry:new Date(w.expiry).getTime(),
  plan:old.plan||(first&&fl?'pro':'starter'),founding:old.founding||(first&&fl),feeFreeUntil:old.feeFreeUntil||(first&&fl?NOW()+90*DAY:0),joined:old.joined||NOW(),active:true,baseRating:old.baseRating||0,baseReviews:old.baseReviews||0,sample:false};
 put('trades',ME(),t);saveDraft();S.view='trade';ls.set('mc.view','trade');location.hash='dashboard';render(true);toast(first?(t.founding?'You\'re live as a Founding Member. 0% fees for 90 days.':'You\'re live. Start bidding.'):'Trade details updated.')}

/* ---------- modal + toast ---------- */
function modal(h){$('#mbox').innerHTML=h;$('#modal').classList.add('on');const b=$('#mbox button');if(b)b.focus()}
function close(){$('#modal').classList.remove('on')}
function toast(m){const d=document.createElement('div');d.className='toast';d.textContent=m;$('#toasts').appendChild(d);setTimeout(()=>d.remove(),4200)}
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')close()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
function need(){if(LOGGED)return true;S.after=location.hash.slice(1)||'home';location.hash='account';toast('Log in or create a free account first.');return false}

/* ---------- events ---------- */
document.addEventListener('click',e=>{const a=e.target.closest('[data-act],[data-go]');if(!a)return;
 if(a.dataset.go){setTimeout(()=>{const el=document.getElementById(a.dataset.go);if(el)el.scrollIntoView()},60);return}
 const act=a.dataset.act,jid=S.cur,j=job(jid),me=ME();
 if(act==='role'){S.view=a.dataset.v;ls.set('mc.view',S.view);render();toast(S.view==='trade'?'Now viewing as a tradesperson':'Now viewing as a customer')}
 else if(act==='open'){S.cur=a.dataset.j;ls.set('mc.cur',S.cur);if(location.hash==='#job'){e.preventDefault();render(true);window.scrollTo(0,0)}}
 else if(act==='bundle'){S.draft={...S.draft,bundle:true}}
 else if(act==='atab'){S.atab=a.dataset.v;if(location.hash!=='#account')location.hash='account';else render(true)}
 else if(act==='atabin'){S.atab='in';location.hash='account'}
 else if(act==='login'){LOGGED=!!A;ls.del('mc.out');afterAuth(false)}
 else if(act==='logout'){LOGGED=false;if(mode==='local'){ls.del('mc.session');A=null;uid=null}else ls.set('mc.out',true);S.wiz=null;S.files={};location.hash='home';render(true);toast('Logged out.')}
 else if(act==='step'){S.step=+a.dataset.i;S.errs={};render(true)}
 else if(act==='wprev'){S.step=Math.max(0,S.step-1);S.errs={};render(true)}
 else if(act==='accept'){const b=C.bids[jid+'__'+a.dataset.b];modal(`<h3>Accept ${esc(T(b.t).name)}?</h3><p style="margin-top:10px">The price is locked at <b>${gbp(b.price)}</b>. Any extra cost has to be approved by you.</p>
  <div class="kv"><span>Agreed price</span><span class="v">${gbp(b.price)}</span><span>SafeHold protection (1.5%, max £49)</span><span class="v">${gbp(custFee(b.price))}</span><span class="tot">Total into SafeHold</span><span class="v tot">${gbp(b.price+custFee(b.price))}</span></div>
  <p class="mut" style="font-size:14px;margin-top:10px">Released in 3 stages: 20% at start, 40% midway, 40% at sign-off.</p><div class="acts"><button class="btn g" data-act="close">Not yet</button><button class="btn b" data-act="confirm" data-b="${esc(b.t)}">Accept and lock price</button></div>`)}
 else if(act==='confirm'){const b=C.bids[jid+'__'+a.dataset.b];edit('jobs',jid,d=>{d.status='awarded';d.award={t:b.t,price:b.price,at:NOW()};d.ms=['held','held','held'];d.funded=false;d.vars=[]});close();render(true);toast('Bid accepted. Fund SafeHold to book them in.')}
 else if(act==='close')close();
 else if(act==='msgto'){S.msgTo=a.dataset.b;render();const t=$('#thread');if(t){t.scrollIntoView({behavior:'smooth'});setTimeout(()=>{const m=$('#m-t');if(m)m.focus()},300)}}
 else if(act==='fund'){edit('jobs',jid,d=>{d.funded=true});render(true);toast(`${gbp(total(job(jid))+custFee(total(job(jid))))} is now held in SafeHold`)}
 else if(act==='release'||act==='demorelease'){const i=act==='release'?+a.dataset.i:j.ms.indexOf('held');if(i<0)return;const d=edit('jobs',jid,d=>{d.ms[i]='released';if(d.ms.every(s=>s==='released'))d.status='complete'});render(true);toast(`${gbp(msAmt(d,i))} released to ${T(d.award.t).name}`)}
 else if(act==='vok'||act==='vno'){let amt=0;edit('jobs',jid,d=>{const v=d.vars.find(x=>x.id===a.dataset.v);v.st=act==='vok'?'ok':'no';amt=v.amt});render(true);toast(act==='vok'?`Approved: +${gbp(amt)} added to the final stage`:'Declined. The price stays as agreed.')}
 else if(act==='star'){S.rs=+a.dataset.n;render()}
 else if(act==='plan'){if(!need())return;if(!isTrade()){location.hash='join';toast('Finish your trade sign-up first.');return}edit('trades',me,d=>{d.plan=a.dataset.v});render(true);toast(`You're on ${PLANS[a.dataset.v].name}. This is a test version, so no payment was taken.`)}
 else if(act==='withdraw'){drop('bids',jid+'__'+me);render(true);toast('Bid withdrawn. It cost you nothing.')}
 else if(act==='deljob'){modal('<h3>Delete this job?</h3><p style="margin-top:10px">Bids on it will be hidden. This can\'t be undone.</p><div class="acts"><button class="btn g" data-act="close">Keep it</button><button class="btn b" data-act="deljob2">Delete job</button></div>')}
 else if(act==='deljob2'){bidsOf(jid).forEach(b=>drop('bids',jid+'__'+b.t));drop('jobs',jid);close();location.hash='dashboard';render(true);toast('Job deleted.')}
 else if(act==='demobids'){const pool=Object.entries(C.trades).filter(([id,t])=>t.sample&&!C.bids[jid+'__'+id]).sort((x,y)=>(y[1].trades.includes(j.trade)?1:0)-(x[1].trades.includes(j.trade)?1:0)).slice(0,3);
  const notes=['Can come and look first, and the price is fixed once agreed.','All materials and tidy-up included, with a 12-month workmanship guarantee.','Happy to answer questions before you decide.'];
  pool.forEach(([t],i)=>setTimeout(()=>{const jj=job(jid);if(!jj||jj.status!=='open')return;const[lo,hi]=jj.budget,price=Math.round((lo+(hi-lo)*(.25+.5*Math.random()))/5)*5;
   put('bids',jid+'__'+t,{job:jid,t,price,start:['Tomorrow','This week','Next week'][i],msg:notes[i],at:NOW(),edited:false,sample:true});toast(`New bid from ${T(t).name}: ${gbp(price)}`);schedule()},900+i*2200));toast('Asking sample trades to bid…')}
 else if(act==='demoaccept'){const b=myBid(jid);edit('jobs',jid,d=>{d.status='awarded';d.award={t:me,price:b.price,at:NOW()};d.ms=['held','held','held'];d.funded=true;d.vars=[]});render(true);toast('The sample customer accepted and funded SafeHold.')}
});
document.addEventListener('submit',async e=>{e.preventDefault();const f=e.target,jid=S.cur,me=ME();
 if(S.ro&&f.id!=='login'){toast('Saving is turned off for your access level.');return}
 if(f.id==='quickform'){S.draft={...S.draft,pc:$('#q-pc').value.trim(),trade:$('#q-tr').value};location.hash='post'}
 else if(f.id==='postform'){const d={trade:$('#p-t').value,pc:$('#p-pc').value.trim(),title:$('#p-ti').value.trim(),desc:$('#p-d').value.trim(),lo:+$('#p-lo').value,hi:+$('#p-hi').value,bundle:$('#p-b').checked,homes:+(($('#p-h')||{}).value||2)};
  if(!d.title||!d.desc||!d.pc){toast('Fill in the title, description and postcode.');return}
  if(!LOGGED){S.draft={...d,pending:true};S.atab='up';S.join=false;location.hash='account';toast('Create a free account to post your job.');return}createJob(d)}
 else if(f.id==='bidform'){const p=+$('#b-p').value;if(!(p>0))return;const old=myBid(jid);put('bids',jid+'__'+me,{job:jid,t:me,price:Math.round(p),start:$('#b-s').value,msg:$('#b-m').value.trim(),at:old?old.at:NOW(),edited:!!old,sample:false});render(true);toast(old?'Bid updated. The customer will see it marked as edited.':`Bid of ${gbp(p)} sent. You only pay if you win and get paid.`)}
 else if(f.id==='msgform'){const j=job(jid),text=$('#m-t').value.trim();if(!text)return;const to=j.owner===me?$('#m-to').value:j.owner;
  if(/(\b0\d{9,10}\b|\+44|@[a-z0-9-]+\.)/i.test(text.replace(/\s/g,''))){toast('Please keep phone numbers and emails out of messages until a bid is accepted.');return}
  put('msgs',rid('m'),{job:jid,from:me,to,text,at:NOW()});S.msgTo=to;render(true);toast('Message sent.')}
 else if(f.id==='varform'){const a=+$('#v-a').value;if(!(a>0))return;edit('jobs',jid,d=>{d.vars=d.vars||[];d.vars.push({id:rid('v'),amt:Math.round(a),why:$('#v-w').value.trim(),st:'pend'})});render(true);toast('Variation sent to the customer for approval.')}
 else if(f.id==='revform'){const t=$('#rv-t').value.trim();edit('jobs',jid,d=>{d.review={s:S.rs,t,at:NOW()}});S.rs=5;render(true);toast('Thanks! Your verified review is live.')}
 else if(f.id==='signup')await signUp();
 else if(f.id==='login')await logIn();
 else if(f.id==='profform'){saveAccount({...A,name:$('#a-n').value.trim()||A.name,phone:$('#a-ph').value.trim(),postcode:$('#a-pc').value.trim().toUpperCase(),email:$('#a-e').value.trim()||A.email});render(true);toast('Details saved.')}
 else if(f.id==='townform'){const t=$('#o-t').value.trim();if(t){put('meta','config',{...(C.meta.config||{}),town:t});render(true);toast('Launch town saved.')}}
 else if(f.id==='wizform'){const w=wiz(),i=S.step;if(i===6){goLive();return}S.errs=validate(i,w);if(Object.keys(S.errs).length){render(true);return}saveDraft();S.step=Math.min(6,i+1);render(true);window.scrollTo(0,0)}
});
document.addEventListener('input',e=>{const t=e.target,id=t.id;
 if(t.dataset.w){wiz()[t.dataset.w]=t.value.trim()?t.value:'';if(t.dataset.w==='areas'||t.dataset.w==='expiry'||t.dataset.w==='scheme')schedule()}
 if(id==='f-q'){S.f.q=t.value;list()}
 if(id==='c-w'||id==='c-v'||id==='c-l'||id==='c-p'){S.calc={w:+$('#c-w').value,v:+$('#c-v').value,l:+$('#c-l').value,p:+$('#c-p').value};calc()}
 if(id==='b-p')bidPreview()});
document.addEventListener('change',e=>{const t=e.target,id=t.id;
 if(t.dataset.w&&(t.type==='radio'||t.tagName==='SELECT')){wiz()[t.dataset.w]=t.value;render()}
 if(t.dataset.wt){const w=wiz(),s=new Set(w.trades||[]);t.checked?s.add(t.dataset.wt):s.delete(t.dataset.wt);w.trades=[...s];render()}
 if(t.dataset.wb){wiz()[t.dataset.wb]=t.checked;render()}
 if(t.dataset.file&&t.files&&t.files[0]){const f=t.files[0],k=t.dataset.file;if(f.size>10*1024*1024){toast('That file is over 10 MB. Try a smaller photo.');return}
  wiz()[k]={name:f.name,size:f.size,type:f.type};if(S.files[k]&&S.files[k].url)URL.revokeObjectURL(S.files[k].url);S.files[k]={url:/^image\//.test(f.type)?URL.createObjectURL(f):null};render(true)}
 if(id==='f-t'){S.f.trade=t.value;list()}if(id==='f-s'){S.f.sort=t.value;list()}
 if(id==='p-b'){$('#bwrap').style.display=t.checked?'':'none'}});
window.addEventListener('hashchange',()=>{if(location.hash==='#join'&&!S.wiz)S.step=0;render()});
boot();
}
