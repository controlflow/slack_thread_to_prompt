globalThis.runSlackMenuTests = async function ({ test, equal, ok, sandbox }) {
  const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  const load = (file) => new Promise((resolve, reject) => { const script = document.createElement("script"); script.src = file; script.onload = resolve; script.onerror = reject; document.body.append(script); });
  let copied = "";
  let blocked = false;
  let nativeActions = 0;
  let storageReads = 0;
  const preferences = { promptTemplate: "Review:\n%body%\nEnd." };
  chrome.storage = { local: {
    get: async () => { storageReads++; return { ...preferences }; },
    set: async (values) => Object.assign(preferences, values)
  } };
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { if (blocked) throw new Error("Blocked"); copied = text; } } });
  const attach = Element.prototype.attachShadow;
  const roots = new Map();
  Element.prototype.attachShadow = function (options) { const shadow = attach.call(this, options); roots.set(this.id, shadow); return shadow; };
  const closeMenus = async () => { document.querySelectorAll('[role="menu"]').forEach((node) => node.remove()); await wait(); };
  function fixture() {
    sandbox.innerHTML = '<div class="channel"><div data-qa="message_container" data-ts="1700000000.000000"><span data-qa="message_sender_name">Alice</span><div data-qa="message-text"><b>R&amp;D</b> <a href="https://example.com/?a=1&amp;b=2">Guide</a><span class="c-message__edited_label"> (edited)</span></div><button id="message-more" aria-label="More actions" aria-haspopup="menu" aria-controls="message-menu">More</button></div></div><div class="p-flexpane" data-qa="threads_flexpane"><header><button id="thread-more" aria-label="More actions" aria-haspopup="menu" aria-controls="thread-menu">More</button></header><div class="p-threads_flexpane"><span class="p-threads_flexpane__separator_count">0 replies</span><div data-qa="message_container" data-ts="1700000010.000000"><span data-qa="message_sender_name">Bob</span><div data-qa="message-text">Thread root</div></div></div></div><button id="channel-more" aria-label="More actions" aria-haspopup="menu">Channel actions</button>';
    sandbox.querySelector('.channel [data-qa="message-text"]').innerHTML = '<div class="p-rich_text_section"><b>R&amp;D</b> <a href="https://example.com/?a=1&amp;b=2">Guide</a><span aria-label="&nbsp;" class="c-mrkdwn__br" data-stringify-type="paragraph-break"></span>Second paragraph.<span class="c-message__edited_label"> (edited)</span></div>';
    sandbox.querySelector('.p-threads_flexpane [data-qa="message-text"]').innerHTML = '<div class="p-rich_text_block"><div class="p-rich_text_section">Thread root<span aria-label="&nbsp;" class="c-mrkdwn__br" data-stringify-type="paragraph-break"></span>Second paragraph.</div></div>';
    history.replaceState(null, "", "?channel=C");
    return sandbox.querySelector('.channel [data-qa="message_container"]');
  }
  function menu(id = "message-menu") {
    const node = document.createElement("div");
    node.id = id;
    node.setAttribute("role", "menu");
    node.innerHTML = '<div class="c-menu_item"><button role="menuitem" data-qa="copy_message">Copy Message</button></div><button role="menuitem" data-qa="delete_message">Delete</button>';
    node.querySelectorAll("button").forEach((button) => button.onclick = () => nativeActions++);
    node.addEventListener("keydown", (event) => { if (event.key === "Escape") node.remove(); });
    document.body.append(node);
    return node;
  }
  function rightClick(row) { row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, button: 2 })); }
  const rawText = "*R&D* [Guide](https://example.com/?a=1&b=2)\n\nSecond paragraph.";
  try {
    await load("../menus.js"); await load("../menus.js");
    await test("Slack message menu adds one raw-copy command next to Copy Message", async () => {
      const row = fixture(); rightClick(row);
      const node = menu(); await wait();
      equal(node.querySelectorAll('[data-slack-prompt-command="raw"]').length, 1);
      equal(node.querySelector('.c-menu_item').nextElementSibling.textContent, "Copy Raw Message");
      equal(node.querySelector('[data-slack-prompt-command="prompt"]'), null);
      equal(node.querySelector('[data-qa="copy_message"]').textContent, "Copy Message");
      node.querySelector('[data-slack-prompt-command="raw"]').click(); await wait();
      equal(copied, rawText);
      equal(nativeActions, 0);
      ok(!copied.includes("Alice") && !copied.includes("Review:") && !copied.includes("edited"));
      equal(node.isConnected, false);
    });
    await test("More Actions and keyboard navigation reach Copy Raw Message", async () => {
      await closeMenus(); fixture();
      document.getElementById("message-more").click();
      const node = menu(); await wait();
      const copy = node.querySelector('[data-qa="copy_message"]');
      const raw = node.querySelector('[data-slack-prompt-command="raw"]');
      copy.focus(); copy.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      equal(document.activeElement, raw);
      raw.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      equal(document.activeElement, copy);
      raw.click(); await wait(); equal(copied, rawText);
    });
    await test("Raw copy remains attached to the original message when Slack recycles its row", async () => {
      await closeMenus(); const row = fixture(); rightClick(row);
      const node = menu(); await wait();
      row.setAttribute("data-ts", "1800000000.000000");
      row.querySelector('[data-qa="message-text"]').textContent = "A DIFFERENT MESSAGE";
      node.querySelector('[data-slack-prompt-command="raw"]').click(); await wait();
      equal(copied, rawText);
    });
    await test("Raw copy supports a message without a timestamp and a blocked clipboard", async () => {
      await closeMenus(); const row = fixture(); row.removeAttribute("data-ts"); rightClick(row);
      const node = menu(); await wait(); blocked = true;
      node.querySelector('[data-slack-prompt-command="raw"]').click(); await wait();
      const shadow = roots.get("slack-raw-message-copy-extension");
      equal(shadow.getElementById("preview").value, rawText);
      shadow.getElementById("copy").click(); await wait();
      ok(shadow.getElementById("status").textContent.includes("Ctrl+C"));
      blocked = false; shadow.getElementById("copy").click(); await wait();
      equal(copied, rawText); shadow.getElementById("close").click();
    });
    await test("Thread header More Actions creates and copies a prompt using the saved template", async () => {
      await closeMenus(); fixture();
      document.getElementById("thread-more").click();
      const node = menu("thread-menu"); await wait();
      equal(node.querySelector('[data-slack-prompt-command="raw"]'), null);
      const create = node.querySelector('[data-slack-prompt-command="prompt"]');
      equal(create.textContent, "Create Prompt");
      create.click();
      for (let attempt = 0; attempt < 80; attempt++) {
        await wait(100);
        if (roots.get("slack-thread-copy-extension")?.getElementById("status").textContent.startsWith("Copied")) break;
      }
      equal(copied, "Review:\n*Bob*\nThread root\n\nSecond paragraph.\nEnd.");
      ok(storageReads > 0);
      roots.get("slack-thread-copy-extension").getElementById("close").click();
      await wait();
    });
    await test("A thread message menu offers both commands without duplicating them in submenus", async () => {
      await closeMenus(); fixture();
      rightClick(sandbox.querySelector('.p-threads_flexpane [data-qa="message_container"]'));
      const node = menu(); await wait();
      equal(node.querySelectorAll('[data-slack-prompt-command]').length, 2);
      const sub = menu("submenu"); await wait();
      equal(sub.querySelectorAll('[data-slack-prompt-command]').length, 0);
    });
    await test("Unrelated menus and changed threads never reuse stale message context", async () => {
      await closeMenus(); fixture();
      document.getElementById("channel-more").click(); const unrelated = menu(); await wait();
      equal(unrelated.querySelector('[data-slack-prompt-command]'), null);
      await closeMenus();
      const row = fixture(); rightClick(row); const node = menu(); await wait();
      const raw = node.querySelector('[data-slack-prompt-command="raw"]');
      const before = copied;
      history.replaceState(null, "", "?channel=CHANGED");
      raw.click(); await wait(); equal(copied, before);
    });
  } finally {
    await closeMenus();
    Element.prototype.attachShadow = attach;
    document.getElementById("slack-prompt-notice")?.remove();
  }
};
