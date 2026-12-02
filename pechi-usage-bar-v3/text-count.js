function startChatCounter(report, allowed) {
  let lastDraft="", lastRoute="", lastComposer=null, cached=new WeakMap(), pending=0, conversation=0, draft=0, ready=false;
  const plainText = { disallowedSpecial: new Set() };
  const role = '[data-message-author-role="user"],[data-message-author-role="assistant"]';
  const turns = '[data-testid^="conversation-turn-"]';
  const editors = '#prompt-textarea,[data-testid="composer-text-input"],form textarea,form [contenteditable="true"].ProseMirror,main [contenteditable="true"][role="textbox"]';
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
  function getDraft() {
    if (!lastComposer?.isConnected || !rendered(lastComposer)) {
      lastComposer = [...document.querySelectorAll(editors)].find(e => !e.disabled && rendered(e));
    }
    const value = lastComposer?.value ?? lastComposer?.innerText ?? "";
    // An empty ProseMirror paragraph contains a layout-only trailing <br>.
    const normalized = lastComposer?.isContentEditable && !lastComposer.textContent ? "" : value;
    if (normalized !== lastDraft) { lastDraft = normalized; draft = tokenize(normalized); }
  }
  function refresh() {
    pending = 0;
    if (!allowed()) return;
    if (location.pathname !== lastRoute) {
      cached = new WeakMap();
      lastComposer = null;
      lastRoute = location.pathname;
    }
    const main = document.querySelector("main") || document.querySelector('[role="main"]') || document.body;
    let roots = [...main.querySelectorAll(role)].filter(el => !el.parentElement.closest(role) && rendered(el));
    if (!roots.length) roots = [...main.querySelectorAll(turns)].filter(rendered);
    conversation = 0;
    for (const el of roots) {
      if (!cached.has(el)) cached.set(el, tokenize(messageText(el)));
      conversation += cached.get(el);
    }
    getDraft();
    const isChatRoute = /(?:^|\/)c\/[^/]+/.test(location.pathname);
    ready = roots.length > 0 || Boolean(lastComposer && !isChatRoute);
    report(ready ? conversation + draft : null);
  }
  function schedule() {
    if (!pending) pending = setTimeout(refresh, 160);
  }
  const watcher = new MutationObserver(records => {
    for (const record of records) {
      const el = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      if (!el) continue;
      const item = el.closest(role) || el.closest(turns);
      if (item) cached.delete(item);
    }
    schedule();
  });
  watcher.observe(document.body, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:["hidden","inert","aria-hidden","data-message-author-role","data-testid"] });
  document.addEventListener("input", event => {
    if (event.target?.closest?.(editors)) schedule();
  }, true);
  window.addEventListener("pageshow", schedule);
  window.addEventListener("popstate", schedule);
  window.navigation?.addEventListener("navigatesuccess", schedule);
  refresh();
}
