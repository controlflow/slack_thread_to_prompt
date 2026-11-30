/* Dependency-free Chromium test runner. Uses an isolated temporary browser profile. */
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function main() {
  const root = path.resolve(__dirname, '..');
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'clipboardWrite', 'storage']);
  assert.ok(!manifest.host_permissions);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://*.slack.com/*']);
  assert.deepEqual(manifest.content_scripts[0].js, ['settings.js', 'mrkdwn.js', 'thread.js', 'content.js', 'menus.js']);
  const candidates = [process.env.CHROME_PATH, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean);
  let executable;
  for (const file of candidates) { try { await fs.access(file); executable = file; break; } catch {} }
  if (!executable) throw new Error('Set CHROME_PATH to a Chromium browser executable.');
  const server = http.createServer(async (req, res) => {
    try {
      const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
      if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
      const data = await fs.readFile(file);
      res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript;charset=utf-8' : file.endsWith('.css') ? 'text/css' : 'text/html;charset=utf-8');
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'slack-thread-copy-test-'));
  const browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let socket;
  try {
    let port;
    for (let attempt = 0; attempt < 150; attempt++) {
      try { port = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); break; } catch { await delay(100); }
    }
    if (!port) throw new Error('Browser debugging port was not created.');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = targets.find((item) => item.type === 'page');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let nextId = 0;
    const pending = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id && pending.has(message.id)) { const { resolve, reject } = pending.get(message.id); pending.delete(message.id); message.error ? reject(new Error(message.error.message)) : resolve(message.result); }
    };
    const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    // Model extension-local storage on fixture pages; data survives document reloads.
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
      globalThis.chrome ||= {};
      chrome.storage = { local: {
        get: async () => JSON.parse(sessionStorage.getItem('test-extension-storage') || '{}'),
        set: async (values) => { const data = JSON.parse(sessionStorage.getItem('test-extension-storage') || '{}'); Object.assign(data, values); sessionStorage.setItem('test-extension-storage', JSON.stringify(data)); },
        remove: async (key) => { const data = JSON.parse(sessionStorage.getItem('test-extension-storage') || '{}'); delete data[key]; sessionStorage.setItem('test-extension-storage', JSON.stringify(data)); }
      } };
    ` });
    const address = `http://127.0.0.1:${server.address().port}/tests/browser.html`;
    await cdp('Page.navigate', { url: address });
    let report;
    for (let attempt = 0; attempt < 180; attempt++) {
      await delay(500);
      const result = await cdp('Runtime.evaluate', { expression: 'window.__testResult', returnByValue: true });
      report = result.result.value;
      if (report) break;
    }
    if (!report) {
      const diagnostic = await cdp('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true });
      throw new Error('Tests timed out: ' + diagnostic.result.value);
    }
    for (const name of report.passed) console.log('PASS ' + name);
    for (const failure of report.failed) console.error('FAIL ' + failure.name + '\n' + failure.error);
    console.log(`${report.passed.length} passed, ${report.failed.length} failed. Browser: ${path.basename(executable)}`);
    assert.equal(report.failed.length, 0, 'Browser tests failed');
    // Verify the actual popup layout also loads without an external resource or inline script.
    await cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/popup.html` });
    await delay(300);
    const popup = await cdp('Runtime.evaluate', { expression: '({ title: document.querySelector("h1").textContent, button: document.querySelector("#start").textContent, inline: !!document.querySelector("script:not([src])"), lang: document.documentElement.lang, template: document.querySelector("#template").value, optional: !document.querySelector("#template").required, placeholder: document.querySelector("#template").placeholder, authors: !!document.querySelector("#authors"), source: !!document.querySelector("#source"), text: document.body.innerText, statusHidden: document.querySelector("#status").hidden })', returnByValue: true });
    assert.equal(popup.result.value.title, 'Slack Thread to Prompt');
    assert.equal(popup.result.value.button, 'Create Prompt');
    assert.equal(popup.result.value.inline, false);
    assert.equal(popup.result.value.lang, 'en');
    assert.equal(popup.result.value.template, '');
    assert.equal(popup.result.value.optional, true);
    assert.ok(popup.result.value.placeholder.includes('%body%'));
    assert.equal(popup.result.value.authors, false);
    assert.equal(popup.result.value.source, false);
    assert.equal(popup.result.value.statusHidden, true);
    assert.ok(!/The whole thread|One clipboard|Runs locally|Slack token|Include author/.test(popup.result.value.text));
    console.log('PASS Popup loads with external scripts (Manifest V3 CSP)');
    await cdp('Runtime.evaluate', { expression: `document.querySelector('#template').value = 'Review this thread:\\n%body%\\nKeep context'; document.querySelector('#template').dispatchEvent(new Event('input'));` });
    await cdp('Page.reload');
    await delay(300);
    const restored = await cdp('Runtime.evaluate', { expression: `document.querySelector('#template').value`, returnByValue: true });
    assert.equal(restored.result.value, 'Review this thread:\n%body%\nKeep context');
    console.log('PASS Popup remembers prompt template across launches');
    const sent = await cdp('Runtime.evaluate', { expression: `(async () => {
      window.close = () => { window.__popupClosed = true; };
      chrome.tabs = { query: async () => [{ id: 11, url: 'https://app.slack.com/client/T/C' }], sendMessage: async (tab, message) => { window.__request = { tab, message }; return { ok: true }; } };
      chrome.scripting = { executeScript: async (request) => { window.__injection = request; } };
      document.querySelector('#start').click();
      await new Promise(resolve => setTimeout(resolve, 50));
      return { request: window.__request, injection: window.__injection, closed: window.__popupClosed };
    })()`, awaitPromise: true, returnByValue: true });
    assert.deepEqual(sent.result.value.request.message.options, { template: 'Review this thread:\n%body%\nKeep context' });
    assert.equal(sent.result.value.injection.target.tabId, 11);
    assert.equal(sent.result.value.closed, true);
    console.log('PASS Popup passes only the prompt template to collection');
    await cdp('Runtime.evaluate', { expression: `(async () => { await chrome.storage.local.remove('promptTemplate'); localStorage.removeItem('slack-thread-copy:template'); localStorage.setItem('slack-thread-copy:prefix', 'Old prefix'); })()`, awaitPromise: true });
    await cdp('Page.reload');
    await delay(300);
    const migrated = await cdp('Runtime.evaluate', { expression: `document.querySelector('#template').value`, returnByValue: true });
    assert.equal(migrated.result.value, 'Old prefix\n\n%body%');
    await cdp('Runtime.evaluate', { expression: `document.querySelector('#template').value = ''; document.querySelector('#template').dispatchEvent(new Event('input'));` });
    await cdp('Page.reload');
    await delay(300);
    const cleared = await cdp('Runtime.evaluate', { expression: `document.querySelector('#template').value`, returnByValue: true });
    assert.equal(cleared.result.value, '');
    console.log('PASS Previous prefix migrates once; clearing the template persists');
  } finally {
    socket?.close();
    browser.kill();
    await new Promise((resolve) => server.close(resolve));
    // Delete only the specific temporary profile that this runner created.
    const resolved = path.resolve(profile);
    if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('slack-thread-copy-test-')) {
      for (let retry = 0; retry < 10; retry++) { try { await fs.rm(resolved, { recursive: true, force: true }); break; } catch { await delay(250); } }
    }
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
