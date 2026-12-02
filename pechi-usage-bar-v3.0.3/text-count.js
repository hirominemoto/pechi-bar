function startChatCounter(report, allowed) {
  let fallbackText="", fallbackTokens=0, lastDraft="", lastRoute="", lastComposer=null, cached=new WeakMap(), pending=0, draft=0;
  const plainText = { disallowedSpecial: new Set() };
  const role = '[data-message-author-role="user"],[data-message-author-role="assistant"]';
  // 2026-12: ChatGPT now renders each message as a bare <article> inside <main> with no role markers.
  const turns = '[data-testid^="conversation-turn-"],[id^="conversation-turn-"],[data-turn="user"],[data-turn="assistant"],main article';
  const messages = role + "," + turns;
  const editors = '#prompt-textarea,#mobile-composer-prompt,[data-testid="composer-text-input"],form textarea,form [contenteditable="true"].ProseMirror,main [contenteditable="true"][role="textbox"]';
  const controls = 'button,[role="button"],[role="toolbar"],[hidden],[aria-hidden="true"],script,style,svg,canvas,textarea,.sr-only,[inert]';
  const tokenize = value => value ? globalThis.GPTTokenizer_o200k_base.countTokens(value, plainText) : 0;
  function rendered(node) {
    return !node.closest('[hidden],[inert],[aria-hidden="true"]') && node.getClientRects().length !== 0;
  }
  function cleanText(node) {
    // Fast path for ordinary paragraphs. Walk complex blocks to omit copy buttons and code toolbars.
    if (!node.querySelector(controls) && !node.querySelector("pre")) return node.innerText ?? node.textContent ?? "";
    const pieces = [];
    const newline = () => { if (pieces.length && !pieces[pieces.length - 1].endsWith("\n")) pieces.push("\n"); };
    function visit(el) {
      if (el.nodeType === Node.TEXT_NODE) { if (el.data) pieces.push(el.data); return; }
      if (el.nodeType !== Node.ELEMENT_NODE || el.matches(controls) || getComputedStyle(el).display === "none") return;
      if (el.tagName === "BR") { pieces.push("\n"); return; }
      if (el.tagName === "PRE" && el.querySelector("code")) {
        newline(); pieces.push(el.querySelector("code").innerText); newline(); return;
      }
      const block = /^(P|DIV|LI|TR|TD|TH|H[1-6]|PRE|BLOCKQUOTE)$/.test(el.tagName);
      if (block) newline();
      for (const child of el.childNodes) visit(child);
      if (block) newline();
    }
    visit(node);
    return pieces.join("").replace(/^\n+|\n+$/g, "");
  }
  function messageText(node) {
    const isUser = node.dataset.messageAuthorRole === "user" || node.dataset.turn === "user";
    const selector = isUser ? ".whitespace-pre-wrap" : ".markdown,[data-message-content]";
    const blocks = [...node.querySelectorAll(selector)].filter(el =>
      rendered(el) && !el.parentElement.closest(selector));
    return blocks.length ? blocks.map(cleanText).join("\n") : cleanText(node);
  }
  function messageRoots(scope) {
    const outermost = [...scope.querySelectorAll(messages)].filter(el =>
      rendered(el) && !el.parentElement.closest(messages));
    return outermost.flatMap(el => {
      if (el.matches(role)) return [el];
      const authors = [...el.querySelectorAll(role)].filter(author =>
        rendered(author) && !author.parentElement.closest(role));
      return authors.length ? authors : [el];
    });
  }
  function getDraft() {
    if (!lastComposer?.isConnected || !rendered(lastComposer)) {
      lastComposer = [...document.querySelectorAll(editors)].find(e => !e.disabled && rendered(e));
    }
    const value = lastComposer?.value ?? lastComposer?.innerText ?? "";
    // An empty ProseMirror paragraph contains a layout-only trailing <br>.
    const normalized = lastComposer?.isContentEditable && !lastComposer.textContent ? "" : value;
    if (normalized !== lastDraft) { draft = tokenize(normalized); lastDraft = normalized; }
  }
  function refresh() {
    pending = 0;
    if (!allowed()) {
      report(null);
      return;
    }
    if (location.pathname !== lastRoute) {
      cached = new WeakMap();
      lastComposer = null;
      lastRoute = location.pathname;
    }
    const main = document.querySelector("main") || document.querySelector('[role="main"]') || document.body;
    let roots = messageRoots(main);
    if (!roots.length && main !== document.body) roots = messageRoots(document.body);
    const isChatRoute = /(?:^|\/)c\/[^/]+/.test(location.pathname);
    let conversation = 0;
    try {
      for (const el of roots) {
        if (!cached.has(el)) cached.set(el, tokenize(messageText(el)));
        conversation += cached.get(el);
      }
      getDraft();
    } catch {
      report(null, "トークンの計算に失敗しました。");
      return;
    }
    // Fallback: ChatGPT's DOM keeps changing. If no message markers are found on a
    // conversation page, estimate from all visible text in <main> (minus the draft).
    if (!roots.length && isChatRoute && main !== document.body) {
      let whole = "";
      try {
        whole = main.innerText || "";
        const typed = lastComposer?.isContentEditable && main.contains(lastComposer) ? (lastComposer.innerText || "") : "";
        if (typed) whole = whole.replace(typed, "");
        whole = whole.trim();
        if (whole !== fallbackText) { fallbackText = whole; fallbackTokens = tokenize(whole); }
      } catch {
        report(null, "トークンの計算に失敗しました。");
        return;
      }
      if (fallbackTokens > 0) { report(fallbackTokens + draft); return; }
    }
    if (roots.length || (lastComposer && !isChatRoute)) {
      report(conversation + draft);
    } else {
      report(null, "会話本文を検出できません。");
    }
  }
  function schedule() {
    if (!pending) pending = setTimeout(refresh, 160);
  }
  const watcher = new MutationObserver(records => {
    for (const record of records) {
      const el = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      if (!el) continue;
      for (let item = el.closest(messages); item; item = item.parentElement?.closest(messages)) {
        cached.delete(item);
      }
    }
    schedule();
  });
  watcher.observe(document.body, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:["hidden","inert","aria-hidden","data-message-author-role","data-testid","data-turn","id"] });
  document.addEventListener("input", event => {
    if (event.target?.closest?.(editors)) schedule();
  }, true);
  window.addEventListener("pageshow", schedule);
  window.addEventListener("popstate", schedule);
  window.navigation?.addEventListener("navigatesuccess", schedule);
  refresh();
}
