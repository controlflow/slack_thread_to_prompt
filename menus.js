(function () {
  "use strict";
  if (globalThis.__slackPromptMenusInstalled) return;
  globalThis.__slackPromptMenusInstalled = true;
  const menuSelector = '[role="menu"], .c-menu__items';
  const commandSelector = '[data-slack-prompt-command]';
  const itemSelector = '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], .c-menu_item__button';
  const visible = (node) => node.getClientRects().length > 0 && !node.closest('[hidden], [aria-hidden="true"]');
  let context = null;
  let scheduled = false;
  function setContext(next) {
    context?.cleanup?.();
    context = next;
    if (next) schedule();
  }
  function panelFor(target) {
    const direct = target.closest(SlackThread.PANELS);
    if (direct) return direct;
    const shell = target.closest('.p-flexpane, .p-view_contents--secondary, [role="dialog"]');
    if (!shell) return null;
    try { return SlackThread.findPanel(shell, location.href); } catch { return null; }
  }
  function remember(event) {
    const target = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!target || target.closest(menuSelector) || target.closest('#slack-thread-copy-extension, #slack-raw-message-copy-extension')) return;
    if (event.type === "keydown" && !["Enter", " ", "ContextMenu", "F10"].includes(event.key)) return;
    const trigger = target.closest('button, [role="button"], [aria-haspopup="menu"]');
    const description = trigger ? [trigger.getAttribute("data-qa"), trigger.getAttribute("aria-label"), trigger.getAttribute("title")].join(" ") : "";
    const menuTrigger = trigger && (["menu", "true"].includes(trigger.getAttribute("aria-haspopup")) || /more.*action|action.*menu|overflow|дополнительн.*действия/i.test(description));
    const contextual = event.type === "contextmenu" || (event.type === "keydown" && (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)));
    if (!contextual && !menuTrigger) { setContext(null); return; }
    const row = target.closest(SlackThread.ROWS);
    const panel = panelFor(target);
    if (!row && !panel) { setContext(null); return; }
    if (context?.trigger === trigger && context.row === row && context.href === location.href && (!context.menu || context.menu.isConnected) && Date.now() - context.created < 500) return;
    setContext({ row, panel, trigger, message: row ? SlackThread.extract(row, { requireTimestamp: false }) : null, href: location.href, created: Date.now(), menu: null });
  }
  function closeMenu(menu) {
    // Ask Slack to dismiss its own menu, rather than removing React-owned nodes.
    menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true }));
  }
  function command(menu, captured, label, name, run) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.setAttribute("data-slack-prompt-command", name);
    button.className = "c-menu_item__button";
    button.textContent = label;
    button.tabIndex = 0;
    button.style.cssText = "display:flex;box-sizing:border-box;width:100%;border:0;background:transparent;color:inherit;padding:9px 24px;text-align:left;font:inherit;cursor:pointer;";
    const highlight = () => { button.style.background = "var(--sk_highlight_accent, #542469)"; button.style.color = "white"; };
    const unhighlight = () => { button.style.background = "transparent"; button.style.color = "inherit"; };
    button.addEventListener("mouseenter", highlight);
    button.addEventListener("mouseleave", unhighlight);
    button.addEventListener("focus", highlight);
    button.addEventListener("blur", unhighlight);
    button.addEventListener("click", (event) => {
      event.preventDefault(); event.stopPropagation();
      if (context !== captured || location.href !== captured.href) { SlackThreadCopy.notice("The menu is out of date. Reopen it and try again."); return; }
      closeMenu(menu);
      void Promise.resolve().then(run).catch((error) => SlackThreadCopy.notice(error.message));
    });
    return button;
  }
  function install(menu, captured) {
    captured.menu = menu;
    const items = Array.from(menu.querySelectorAll(itemSelector));
    const copy = items.find((item) => /^(?:copy (?:message|text)|скопировать (?:сообщение|текст))(?:\s|$)/i.test(item.textContent.trim()) && !/\blink\b|ссылк/i.test(item.textContent));
    const added = [];
    if (captured.message) {
      const raw = command(menu, captured, "Copy Raw Message", "raw", () => SlackThreadCopy.copyRaw(captured.message));
      const anchor = copy?.closest(".c-menu_item") || copy;
      if (anchor && menu.contains(anchor)) anchor.after(raw);
      else (menu.querySelector(".c-menu__items") || menu).append(raw);
      added.push(raw);
    }
    if (captured.panel) {
      const prompt = command(menu, captured, "Create Prompt", "prompt", async () => {
        if (!captured.panel.isConnected) throw new Error("The thread was closed. Reopen its menu and try again.");
        const template = await SlackPromptSettings.load();
        if (location.href !== captured.href || !captured.panel.isConnected) throw new Error("The thread changed. Reopen its menu and try again.");
        SlackThreadCopy.begin({ template }, captured.panel);
      });
      (menu.querySelector(".c-menu__items") || menu).append(prompt);
      added.push(prompt);
    }
    const navigate = (event) => {
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      const all = Array.from(menu.querySelectorAll(itemSelector)).filter((item) => visible(item) && !item.disabled && item.getAttribute("aria-disabled") !== "true");
      const current = event.target.closest(itemSelector);
      const index = all.indexOf(current);
      if (index < 0 || !all.length) return;
      const next = all[(index + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length];
      if (current.matches(commandSelector) || next.matches(commandSelector)) { event.preventDefault(); event.stopPropagation(); next.focus(); }
    };
    menu.addEventListener("keydown", navigate, true);
    captured.cleanup = () => { added.forEach((node) => node.remove()); menu.removeEventListener("keydown", navigate, true); };
  }
  function refresh() {
    scheduled = false;
    if (!context) return;
    if (context.href !== location.href || (context.menu && !context.menu.isConnected)) { setContext(null); return; }
    if (context.menu) return;
    const candidates = Array.from(document.querySelectorAll(menuSelector)).filter(visible);
    // Portalled menu wrappers and their inner items container represent one menu.
    const menus = candidates.filter((node) => !candidates.some((other) => other !== node && other.contains(node)));
    const controlled = context.trigger?.getAttribute("aria-controls");
    const linked = controlled && menus.find((menu) => menu.id === controlled || menu.querySelector(`[id="${CSS.escape(controlled)}"]`));
    const copyMenu = menus.find((menu) => Array.from(menu.querySelectorAll(itemSelector)).some((item) => /^copy message(?:\s|$)/i.test(item.textContent.trim())));
    const menu = linked || copyMenu || (menus.length === 1 ? menus[0] : null);
    if (menu) install(menu, context);
  }
  function schedule() {
    if (!scheduled) { scheduled = true; queueMicrotask(refresh); }
  }
  for (const type of ["pointerdown", "click", "contextmenu", "keydown"]) document.addEventListener(type, remember, true);
  new MutationObserver(() => { if (context) schedule(); }).observe(document.documentElement, { subtree: true, childList: true });
})();
