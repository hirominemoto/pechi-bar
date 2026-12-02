// Read only the two plan limit cards in the official Usage overview.
function readPlanWindows(main, now = Date.now()) {
  const norm = s => (s || "").normalize("NFKC").replace(/\u00a0/g, " ");
  const five = /5\s*(?:時間|[-‐‑ ]?hours?\b|[- ]?hr\b)/i;
  const weekly = /週(?:間|ごと|次)|weekly|week(?:ly)? (?:usage |rate )?limit/i;
  const limit = /利用上限|利用枠|使用上限|プランの制限|limit|allowance/i;
  function resetFrom(card, txt) {
    for (const el of card.querySelectorAll("time[datetime],[title]")) {
      const raw = norm(el.getAttribute("datetime") || el.title);
      const jp = raw.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日.*?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(JST|GMT|UTC)?/);
      let ts;
      if (jp) {
        const [, y,m,d,h,min,sec="0",zone] = jp;
        ts = zone ? Date.UTC(+y,+m-1,+d,+h,+min,+sec) - (zone==="JST"?32400000:0) : new Date(+y,+m-1,+d,+h,+min,+sec).getTime();
      } else if (/\d{4}/.test(raw) && /\d:\d{2}/.test(raw)) {
        ts = Date.parse(raw.replace(/\bJST\b/g,"GMT+0900"));
      }
      if (Number.isFinite(ts)) return {at:ts, approximate:false};
    }
    const line = txt.split("\n").find(s => /リセット|reset/i.test(s)) || "";
    let duration = 0, matched = false;
    for (const hit of line.matchAll(/(\d+)\s*(日|時間|分|秒|days?\b|hours?\b|minutes?\b|seconds?\b|[dhms]\b)/gi)) {
      const unit = hit[2].toLowerCase();
      duration += Number(hit[1]) * (/^(日|d)/.test(unit)?86400:/^(時間|h)/.test(unit)?3600:/^(分|m)/.test(unit)?60:1);
      matched = true;
    }
    return matched ? {at:now+duration*1000,approximate:true} : {at:null,approximate:false};
  }
  const windows = {};
  for (const bar of main.querySelectorAll('progress,[role="progressbar"],[role="meter"]')) {
    let el = bar.parentElement;
    while (el && el !== main) {
      if (el.querySelectorAll('progress,[role="progressbar"],[role="meter"]').length !== 1) break;
      const txt = norm(el.innerText);
      const headings = txt.split("\n").filter(line=>limit.test(line) && !/リセット|reset/i.test(line));
      const kind = headings.some(h=>five.test(h)) ? "five" : headings.some(h=>weekly.test(h)) ? "week" : null;
      if (kind) {
        const remain = txt.match(/(?:残り|remaining|left)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i) ||
          txt.match(/(\d+(?:\.\d+)?)\s*%\s*(?:left|remaining|残り)/i);
        const used = txt.match(/(?:消費済み|使用済み|used)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*%/i) ||
          txt.match(/(\d+(?:\.\d+)?)\s*%\s*(?:used|使用済み|を使用)/i);
        let left = remain ? +remain[1] : used ? 100-Number(used[1]) : NaN;
        if (!Number.isFinite(left) && /remaining|残り/i.test(bar.getAttribute("aria-label") || "") && bar.matches("progress[value]") && bar.max>0) left = 100*bar.value/bar.max;
        if (left>=0 && left<=100 && !windows[kind]) windows[kind] = {left:Math.round(left*10)/10,...resetFrom(el,txt)};
        break;
      }
      el = el.parentElement;
    }
  }
  if (!windows.five && !windows.week) return null;
  const info = norm(main.innerText);
  const excludes = /Chat\s*での会話は含まれません|(?:does(?:n.t| not) include|excludes?) (?:regular )?Chat (?:conversations|usage)|Chat conversations (?:are not|aren.t) included/i.test(info);
  return { windows, excludes, checked:now };
}

(() => {
  let last = "", onUsage = false;
  function inspect() {
    const eligible = location.pathname.replace(/\/$/,"") === "/settings/usage" &&
      [null,"overview"].includes(new URL(location.href).searchParams.get("tab"));
    if (!eligible) { last=""; onUsage=false; return; }
    const main = document.querySelector("main");
    if (!main) return;
    const result = readPlanWindows(main);
    if (!result) return;
    // Rounded relative labels must not create a new snapshot every polling tick.
    const sig = JSON.stringify([result.excludes,Object.entries(result.windows).map(([key,v])=>[key,v.left,v.approximate?null:v.at])]);
    if (!onUsage || sig!==last) {
      onUsage=true; last=sig;
      chrome.runtime.sendMessage({type:"official",result}).catch(()=>{ last=""; });
    }
  }
  inspect(); setInterval(inspect,1500);
  window.addEventListener("pageshow",inspect);
})();
