const usageURL = "https://chatgpt.com/settings/usage?tab=overview";
const storage = chrome.storage.session;
const updatePeriod = 5*60*1000;
let sequence = Promise.resolve();
const isUsage = address => {
  try {
    const u = new URL(address);
    return u.origin==="https://chatgpt.com" && u.pathname.replace(/\/$/,"")==="/settings/usage" && [null,"overview"].includes(u.searchParams.get("tab"));
  } catch { return false; }
};
async function state() {
  const {snapshot, job, issue, attempted} = await storage.get(["snapshot","job","issue","attempted"]);
  return {snapshot:snapshot || null,busy:Boolean(job),issue:issue || "",attempted:attempted || 0};
}
async function broadcast() {
  const packet = {type:"changed",state:await state()};
  const tabs = await chrome.tabs.query({url:"https://chatgpt.com/*"});
  await Promise.all(tabs.map(t=>chrome.tabs.sendMessage(t.id,packet).catch(()=>{})));
}
async function finish(job, issue="") {
  await storage.remove("job");
  await storage.set({issue});
  await chrome.alarms.clear("quota-timeout");
  if (job) {
    const t = await chrome.tabs.get(job.id).catch(()=>null);
    if (t && !t.active && isUsage(t.url)) await chrome.tabs.remove(job.id).catch(()=>{});
  }
  await broadcast();
}
async function sync(force) {
  const now=Date.now();
  let {job,snapshot,attempted,issue}=await storage.get(["job","snapshot","attempted","issue"]);
  if (job && now-job.started>60000) { await finish(job,"公式画面の読み込み待ち"); job=null; }
  if (job || (!force && issue) || (now-(attempted || 0)<(force?3500:60000)) || (!force && snapshot && now-snapshot.checked<updatePeriod)) return state();
  await storage.set({attempted:now,issue:""});
  let tab;
  try {
    tab=await chrome.tabs.create({url:"about:blank",active:false});
    await storage.set({job:{id:tab.id,started:now}});
    await chrome.alarms.create("quota-timeout",{when:now+45000});
    await chrome.tabs.update(tab.id,{url:usageURL});
    await broadcast();
  } catch {
    if(tab) {
      const t=await chrome.tabs.get(tab.id).catch(()=>null);
      if(t && !t.active && t.url==="about:blank") await chrome.tabs.remove(tab.id).catch(()=>{});
    }
    await finish(null,"公式画面を開けませんでした");
  }
  return state();
}
async function handle(msg,sender) {
  if (sender.id!==chrome.runtime.id || sender.frameId!==0 || !sender.url?.startsWith("https://chatgpt.com/")) return;
  if (msg.type==="state") return state();
  if (msg.type==="sync") return sync(msg.force===true);
  if (msg.type!=="official" || !isUsage(sender.url)) return;
  const windows={};
  for (const k of ["five","week"]) {
    const v=msg.result?.windows?.[k];
    if (!v || !Number.isFinite(v.left) || v.left<0 || v.left>100) continue;
    windows[k]={left:v.left,at:Number.isFinite(v.at)?v.at:null,approximate:v.approximate===true};
  }
  if(!windows.five && !windows.week) return;
  const {job}=await storage.get("job");
  await storage.set({snapshot:{windows,excludes:msg.result.excludes===true,checked:Date.now()},issue:""});
  if (job?.id===sender.tab.id) await finish(job);
  else await broadcast();
  return {ok:true};
}
function queue(operation) {
  const next=sequence.then(operation);
  sequence=next.catch(()=>{});
  return next;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  queue(()=>handle(msg,sender)).then(reply,()=>reply({error:true}));
  return true;
});
chrome.alarms.onAlarm.addListener(a=>{
  if (a.name==="quota-timeout") queue(async()=>{
    const {job}=await storage.get("job");
    if(job) await finish(job,"公式画面で利用枠を確認できませんでした");
  });
});
chrome.tabs.onRemoved.addListener(id=>queue(async()=>{
  const {job}=await storage.get("job");
  if(job?.id===id) await finish(null,"公式画面の読み込みが中断されました");
}));
