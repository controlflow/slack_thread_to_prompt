(function () {
  "use strict";
  if (globalThis.__slackThreadCopyInstalled) return;
  globalThis.__slackThreadCopyInstalled = true;
  let current = null;
  function createPanel(id = "slack-thread-copy-extension", title = "Slack Thread to Prompt") {
    const host = document.createElement("div");
    host.id = id;
    host.style.cssText = "all:initial;position:fixed;right:20px;bottom:20px;z-index:2147483647;";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        :host { color-scheme:light; } * { box-sizing:border-box; }
        section { width:min(440px,calc(100vw - 40px)); padding:22px; border:1px solid #ddd3e2; border-radius:16px; background:#faf8f5; color:#211b2d; box-shadow:0 12px 60px #211b2d33; font:14px/1.5 system-ui,sans-serif; }
        header { display:flex;align-items:center;justify-content:space-between;gap:12px; } h2 { font-size:18px;margin:0;letter-spacing:-.4px; }
        p { margin:10px 0; } #detail { color:#716779; font-size:12px; }
        button { border:0;border-radius:8px;padding:10px 14px;background:#542469;color:white;font:600 13px system-ui;cursor:pointer; }
        button:disabled { opacity:.5;cursor:default; } button.secondary { background:#e9e2ed;color:#493253; }
        button:focus-visible,textarea:focus-visible { outline:3px solid #b487c7;outline-offset:2px; }
        #close { background:transparent;color:#716779;font-size:20px;padding:0 5px; }
        #warnings { background:#fff0ce;border:1px solid #e3c378;border-radius:8px;padding:10px 12px;font-size:12px;white-space:pre-line;max-height:130px;overflow:auto; }
        textarea { width:100%;height:180px;resize:vertical;max-height:40vh;border:1px solid #d7cddd;border-radius:8px;background:white;padding:10px;color:#32253a;font:12px/1.5 ui-monospace,monospace; }
        footer { display:flex;gap:8px;flex-wrap:wrap;margin-top:12px; } [hidden] { display:none!important; }
      </style>
      <section role="region" aria-label="Slack Thread to Prompt" lang="en">
        <header><h2>Slack Thread to Prompt</h2><button id="close" aria-label="Close">×</button></header>
        <p id="status" role="status" aria-live="polite">Collecting thread…</p>
        <p id="detail">Keep this thread open while collecting. Long threads may take a few minutes.</p>
        <p id="warnings" hidden></p>
        <textarea id="preview" aria-label="Copied thread text" spellcheck="false" readonly hidden></textarea>
        <footer><button id="cancel" class="secondary">Stop</button><button id="copy" hidden>Copy again</button></footer>
      </section>`;
    document.documentElement.append(host);
    shadow.querySelector("h2").textContent = title;
    return { host, get: (id) => shadow.getElementById(id) };
  }
  async function start(options, panel) {
    const ui = createPanel();
    const abort = new AbortController();
    const job = { ui, abort, running: true };
    current = job;
    ui.get("cancel").onclick = () => { abort.abort(); ui.get("status").textContent = "Stopping collection…"; };
    ui.get("close").onclick = () => { abort.abort(); ui.host.remove(); };
    try {
      const result = await SlackThread.collect(panel, {
        signal: abort.signal,
        onProgress: (count, replies) => {
          const text = `Collected ${count}${replies === null ? "" : ` / ${replies + 1}`} messages…`;
          if (ui.get("status").textContent !== text) ui.get("status").textContent = text;
        }
      });
      if (!ui.host.isConnected) return;
      ui.get("cancel").hidden = true;
      ui.get("status").textContent = result.messages.length ? `Collected ${result.messages.length} messages.` : "No messages found.";
      ui.get("detail").textContent = "The preview contains the thread inserted into your prompt template, or just the thread if no template is set.";
      if (result.warnings.length) {
        ui.get("warnings").hidden = false;
        ui.get("warnings").textContent = result.warnings.join("\n\n");
      }
      if (!result.messages.length) return;
      const text = SlackMrkdwn.formatThread(result.messages, { template: options.template });
      ui.get("preview").value = text;
      for (const id of ["preview", "copy"]) ui.get(id).hidden = false;
      const copy = async (automatic = false) => {
        if (!ui.host.isConnected) return;
        try {
          await navigator.clipboard.writeText(text);
          ui.get("status").textContent = `Copied ${result.messages.length} messages.${result.warnings.length ? " Check the warnings below." : ""}`;
          ui.get("copy").textContent = "Copy again";
        } catch {
          ui.get("copy").textContent = "Copy";
          if (automatic) {
            ui.get("status").textContent = "Ready. Automatic clipboard access was blocked. Click Copy to try again.";
          } else {
            ui.get("preview").focus(); ui.get("preview").select();
            ui.get("status").textContent = "Clipboard unavailable. Text selected: press Ctrl+C (⌘C on Mac).";
          }
        }
      };
      ui.get("copy").onclick = () => copy();
      if (!result.interrupted && !abort.signal.aborted) await copy(true);
      else {
        ui.get("status").textContent = `Collection interrupted. ${result.messages.length} messages are available to copy manually.`;
        ui.get("copy").textContent = "Copy collected text";
      }
    } catch (error) {
      ui.get("status").textContent = error.message;
      ui.get("cancel").hidden = true;
    } finally {
      job.running = false;
    }
  }
  function begin(options = {}, panel = SlackThread.findPanel(document, location.href)) {
    if (current?.running) throw new Error("Collection is already running. Wait for it to finish or stop it in the page panel.");
    current?.ui.host.remove();
    void start(options, panel);
  }
  function notice(text) {
    document.getElementById("slack-prompt-notice")?.remove();
    const host = document.createElement("div");
    host.id = "slack-prompt-notice";
    host.style.cssText = "position:fixed;right:24px;bottom:24px;z-index:2147483647";
    const shadow = host.attachShadow({ mode: "closed" });
    const message = document.createElement("div");
    message.setAttribute("role", "status");
    message.style.cssText = "padding:12px 18px;border-radius:10px;background:#542469;color:white;font:14px system-ui;box-shadow:0 4px 24px #0003;max-width:400px";
    message.textContent = text;
    shadow.append(message);
    document.documentElement.append(host);
    setTimeout(() => host.remove(), 5000);
  }
  async function copyRaw(message) {
    if (!message?.text) throw new Error("No readable message text found. Reopen the message menu and try again.");
    let copied = false;
    try { await navigator.clipboard.writeText(message.text); copied = true; } catch { /* Show a manual copy fallback. */ }
    if (copied && !message.truncated) { notice("Raw message copied."); return; }
    document.getElementById("slack-raw-message-copy-extension")?.remove();
    const ui = createPanel("slack-raw-message-copy-extension", "Copy Raw Message");
    ui.get("cancel").hidden = true;
    ui.get("detail").hidden = true;
    ui.get("preview").hidden = false;
    ui.get("preview").value = message.text;
    ui.get("status").textContent = copied ? "Raw message copied." : "Clipboard access was blocked. Click Copy to try again.";
    if (message.truncated) {
      ui.get("warnings").hidden = false;
      ui.get("warnings").textContent = "This message is collapsed. Expand See more and copy it again to verify that the full text is included.";
    }
    ui.get("copy").hidden = false;
    ui.get("copy").textContent = "Copy";
    ui.get("copy").onclick = async () => {
      try { await navigator.clipboard.writeText(message.text); ui.get("status").textContent = "Raw message copied."; }
      catch { ui.get("preview").focus(); ui.get("preview").select(); ui.get("status").textContent = "Text selected: press Ctrl+C (⌘C on Mac)."; }
    };
    ui.get("close").onclick = () => ui.host.remove();
  }
  globalThis.SlackThreadCopy = { begin, copyRaw, notice };
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type !== "slack-thread-copy:start" || sender.id !== chrome.runtime.id) return;
    try {
      begin(message.options || {});
      respond({ ok: true });
    } catch (error) { respond({ ok: false, error: error.message }); }
  });
})();
