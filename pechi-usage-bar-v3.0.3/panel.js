(() => {
  "use strict";
  if (document.getElementById("pechi-quota-panel")) return;
  const host = document.createElement("aside");
  host.id = "pechi-quota-panel";
  const root = host.attachShadow({mode:"open"});
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS_TEXT);
  root.adoptedStyleSheets = [sheet];
  root.innerHTML = VIEW_TEXT;
  const $ = id => root.getElementById(id);
  const allowed = () => location.pathname === "/" || /^\/(?:c|g|work|w|project|projects)(?:\/|$)/.test(location.pathname);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const dates = new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
  const fmt = n => Number(n.toFixed(1)).toLocaleString("ja-JP");
  const short = n => n >= 1e8 ? fmt(n/1e8)+"億" : n >= 1e4 ? fmt(n/1e4)+"万" : n.toLocaleString("ja-JP");
  let state = {snapshot:null,busy:false,issue:""}, total = null, limit = 1000000, compact = false;
  let chatIssue = "";
  let position = null, drag = null, ratio = 0, active = false;
  function countdown(at) {
    const m = Math.ceil((at-Date.now())/60000);
    if (m <= 0) return "更新待ち";
    const h = Math.floor(m/60), d = Math.floor(h/24);
    if (d) return d+"日"+h%24+"時間";
    return h ? h+"時間"+m%60+"分" : m+"分";
  }
  function renderChat() {
    const pct = total===null ? 0 : total/limit*100;
    ratio = Math.min(100,pct)/100;
    $("chat-pct").textContent = total===null ? "—" : (pct>0 && pct<0.1 ? "<0.1" : fmt(pct))+"%";
    $("tokens").textContent = "推定 "+(total===null?"—":short(total))+" / "+short(limit);
    const hint = "会話と下書きの推定 "+(total===null?"未取得":total.toLocaleString("ja-JP"))+" トークン。手動の目安 "+limit.toLocaleString("ja-JP")+" トークン。";
    const detail = chatIssue ? hint + " " + chatIssue : hint;
    $("tokens").title = $("walkway").title = detail;
    $("walkway").setAttribute("aria-valuetext",detail);
    if (total===null) $("walkway").removeAttribute("aria-valuenow"); else $("walkway").setAttribute("aria-valuenow",ratio*100);
    $("fill").style.width = $("marker").style.left = ratio*100+"%";
    if (reduced.matches) paint();
  }
  function renderQuota() {
    const now = Date.now(), snap = state.snapshot, detail = [], small = [];
    for (const [key,name] of [["five","5時間"],["week","週"]]) {
      const v = snap?.windows?.[key], ended = v?.at && v.at<=now, valid = v && !ended;
      const left = valid ? fmt(v.left)+"%" : "—";
      const next = v?.at ? (v.approximate?"約":"")+countdown(v.at) : "時刻未取得";
      const missed = ended?"期間終了・更新待ち":state.busy?"取得中":state.issue?"再取得が必要":"未取得";
      const info = valid ? "使用"+fmt(100-v.left)+"% · あと"+next : missed;
      $(key+"-left").textContent = left;
      $(key+"-info").textContent = valid && !v.at ? "使用"+fmt(100-v.left)+"% · 時刻未取得" : info;
      const exact = v?.at ? dates.format(v.at)+(v.approximate?"頃":"")+" JST" : "未取得";
      $(key).title = name+"枠　残り"+left+"　リセット "+exact;
      detail.push(name+"枠のリセット　"+exact);
      small.push(name+" 残"+left);
    }
    $("details").textContent = detail.join(" ／ ");
    $("mini-text").textContent = small.join(" ｜ ");
    $("scope").textContent = snap?.excludes ? "5時間・週間はWork・Codex等の共通枠です。通常のChatは対象外です。" : "5時間・週間の値は公式の「使用状況」から取得します。";
    $("stamp").textContent = state.busy?"同期中…":state.issue?"更新を確認":snap?"更新 "+dates.format(snap.checked).split(" ").pop():"未取得";
    $("stamp").title = state.issue || "ChatGPTを表示中、約5分ごとに同期します。";
    $("sync").disabled = state.busy;
    const stale = snap && (now-snap.checked>6*60000 || state.issue);
    root.querySelector(".quotas").classList.toggle("stale",Boolean(stale));
    for (const key of ["five","week"]) if(stale) $(key+"-info").textContent="前回 "+$(key+"-info").textContent;
  }
  function accept(s) {
    if (s && "snapshot" in s) { state=s; renderQuota(); }
  }
  async function sync(force=false) {
    if (!active || document.hidden) return;
    try { accept(await chrome.runtime.sendMessage({type:"sync",force})); }
    catch { state={...state,busy:false,issue:"拡張機能を再読み込みしてください"}; renderQuota(); }
  }
  let bitmap=null, loading=null, timer=0, x=NaN, direction=1, lastTick=0, pauseUntil=0;
  async function loadPet() {
    if (!loading) loading=(async()=>{
      const bytes=Uint8Array.from(atob(pechiFrames),ch=>ch.charCodeAt(0));
      bitmap=await createImageBitmap(new Blob([bytes],{type:"image/png"}));
      paint();
    })();
    return loading;
  }
  function paint() {
    clearTimeout(timer);
    if (!bitmap || !active || compact || document.hidden) return;
    const t=performance.now(), canvas=$("pet"), width=$("walkway").clientWidth, size=canvas.clientWidth;
    const end=Math.max(0,width-size), center=Math.max(0,Math.min(end,ratio*width-size/2));
    const radius=Math.min(24,end*.32), lo=Math.max(0,center-radius), hi=Math.min(end,center+radius);
    if(!Number.isFinite(x)) x=center;
    const dt=Math.min(0.1,Math.max(0,(t-lastTick)/1000)); lastTick=t;
    let moving=false;
    if(reduced.matches || end<2) x=center;
    else {
      x=Math.max(0,Math.min(end,x));
      if(x<lo-1) {direction=1;pauseUntil=0;} else if(x>hi+1) {direction=-1;pauseUntil=0;}
      if(t>=pauseUntil) {
        const dest=direction===1?hi:lo;
        const delta=dest-x, step=Math.min(Math.abs(delta),dt*20);
        if(step>.01) {x+=Math.sign(delta)*step;moving=true;}
        if(Math.abs(delta)<=step+.05) {direction*=-1;pauseUntil=t+540;moving=false;}
      }
    }
    canvas.style.transform="translateX("+x.toFixed(2)+"px)";
    let frame;
    if(reduced.matches) frame=0;
    else if(moving) frame=(direction===1?6:14)+Math.min(7,Math.floor((t%1060)/120));
    else {const idle=[280,390,500,640,780,1100];frame=idle.findIndex(end=>t%1100<end);}
    const ctx=canvas.getContext("2d");
    ctx.clearRect(0,0,96,104);ctx.drawImage(bitmap,frame*96,0,96,104,0,0,96,104);
    if(!reduced.matches) timer=setTimeout(paint,40);
  }
  function keepPosition() {
    if (!position || !active) return;
    const r=host.getBoundingClientRect();
    const left=Math.max(4,Math.min(position.x,innerWidth-r.width-4)), top=Math.max(4,Math.min(position.y,innerHeight-r.height-4));
    host.style.setProperty("--pechi-left",left+"px");host.style.setProperty("--pechi-right","auto");host.style.setProperty("--pechi-top",top+"px");
  }
  const save = obj => chrome.storage.local.set(obj).catch(()=>{});
  function setOptions(open) {
    $("options").hidden=!open;$("settings").setAttribute("aria-expanded",String(open));
    if(open){$("options").classList.toggle("above",host.getBoundingClientRect().bottom+200>innerHeight && host.getBoundingClientRect().top>200);$("goal").value=limit;}
  }
  function setFold(value) {
    compact=value;$("strip").hidden=compact;$("mini").hidden=!compact;setOptions(false);keepPosition();paint();
  }
  $("fold").onclick=()=>{setFold(true);save({pechiStripFolded:true});$("mini").focus();};
  $("mini").onclick=()=>{setFold(false);save({pechiStripFolded:false});$("fold").focus();};
  $("settings").onclick=()=>setOptions($("options").hidden);
  root.addEventListener("keydown",e=>{if(e.key==="Escape" && !$("options").hidden){setOptions(false);$("settings").focus();}});
  $("limit-form").onsubmit=e=>{e.preventDefault();const n=$("goal").valueAsNumber;if(Number.isInteger(n)&&n>=1&&n<=1e9){limit=n;save({pechiStripGoal:n});renderChat();setOptions(false);}};
  $("sync").onclick=()=>sync(true);
  const grip=$("grip");
  grip.onpointerdown=e=>{if(e.button!==0)return;const r=host.getBoundingClientRect();drag={dx:e.clientX-r.left,dy:e.clientY-r.top};grip.setPointerCapture(e.pointerId);};
  grip.onpointermove=e=>{if(drag){position={x:e.clientX-drag.dx,y:e.clientY-drag.dy};keepPosition();}};
  grip.onlostpointercapture=()=>{if(drag&&position)save({pechiStripPosition:position});drag=null;};
  grip.ondblclick=()=>{position=null;["--pechi-left","--pechi-right","--pechi-top"].forEach(k=>host.style.removeProperty(k));save({pechiStripPosition:null});};
  grip.onkeydown=e=>{const d={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[e.key];if(!d)return;e.preventDefault();const r=host.getBoundingClientRect();position={x:r.left+d[0],y:r.top+d[1]};keepPosition();save({pechiStripPosition:position});};
  function route() {
    const on=allowed();if(on===active)return;active=on;
    if(on){document.documentElement.append(host);keepPosition();renderChat();renderQuota();loadPet().then(paint).catch(()=>{});sync();}
    else {host.remove();clearTimeout(timer);}
  }
  chrome.runtime.onMessage.addListener(msg=>{if(msg.type==="changed")accept(msg.state);});
  chrome.storage.local.get(["pechiStripGoal","pechiStripPosition","pechiStripFolded"]).then(p=>{
    if(Number.isInteger(p.pechiStripGoal)&&p.pechiStripGoal>=1&&p.pechiStripGoal<=1e9)limit=p.pechiStripGoal;
    if(Number.isFinite(p.pechiStripPosition?.x)&&Number.isFinite(p.pechiStripPosition?.y))position=p.pechiStripPosition;
    setFold(p.pechiStripFolded===true);renderChat();
  }).catch(()=>{});
  window.addEventListener("resize",()=>{keepPosition();paint();});
  reduced.addEventListener("change",paint);
  window.navigation?.addEventListener("navigatesuccess",route);window.addEventListener("popstate",route);
  document.addEventListener("visibilitychange",()=>{paint();if(!document.hidden)sync();});
  route();
  startChatCounter((value, issue = "") => {
    if (value === total && issue === chatIssue) return;
    total = value;
    chatIssue = issue;
    renderChat();
  }, allowed);
  setInterval(()=>{route();if(active&&!document.hidden){renderQuota();sync();}},30000);
})();
