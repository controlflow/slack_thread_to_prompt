(async function () {
  "use strict";
  const report = { passed: [], failed: [] };
  const out = document.querySelector("#results");
  const sandbox = document.querySelector("#sandbox");
  const md = SlackMrkdwn;
  const thread = SlackThread;
  function equal(actual, expected) { if (actual !== expected) throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); }
  function ok(value, message = "Assertion failed") { if (!value) throw new Error(message); }
  function html(source) { const node = document.createElement("div"); node.innerHTML = source; return node; }
  async function test(name, run) {
    try { await run(); report.passed.push(name); } catch (error) { report.failed.push({ name, error: error.stack }); }
    out.textContent = JSON.stringify(report, null, 2);
  }
  await test("Slack inline formatting preserves literal text without HTML encoding", () => {
    equal(md.toMrkdwn(html('<p><strong>bold</strong> <em>italic</em> <del>gone</del> &lt;x&gt; &amp; y<br>new</p>')), '*bold* _italic_ ~gone~ <x> & y\nnew');
    equal(md.toMrkdwn(html('<p>R&amp;D &amp; A&amp;B; literal &amp;amp;</p>')), 'R&D & A&B; literal &amp;');
  });
  await test("Links use Markdown syntax and unsafe schemes are discarded", () => {
    equal(md.toMrkdwn(html('<a href="https://example.com/?a=1&amp;b=2">Site</a> <a href="javascript:alert(1)">unsafe</a>')), '[Site](https://example.com/?a=1&b=2) unsafe');
    equal(md.safeURL("data:text/html,bad"), "");
    equal(md.safeURL("/files/F1", "https://app.slack.com/client/T/C"), "https://app.slack.com/files/F1");
  });
  await test("Markdown links preserve URL parameters and escape brackets and parentheses", () => {
    equal(md.toMrkdwn(html('<a href="https://example.com/a(b)?x=1&amp;y=2">Guide [v2] | notes</a>')), '[Guide \\[v2\\] | notes](https://example.com/a%28b%29?x=1&y=2)');
    equal(md.toMrkdwn(html('<a href="https://example.com">https://example.com</a>')), '[https://example.com](https://example.com/)');
    equal(md.toMrkdwn(html('<a href="mailto:hello@example.com">Email</a>')), '[Email](mailto:hello@example.com)');
  });
  await test("Code preserves indentation, blank lines, ampersands and nested markup literals", () => {
    equal(md.toMrkdwn(html('<pre><code>  a &amp; b\n\n    &lt;x&gt;\n</code></pre>')), '```\n  a & b\n\n    <x>\n```');
    equal(md.toMrkdwn(html('<code>*literal* &lt;y&gt; &amp; z</code>')), '`*literal* <y> & z`');
  });
  await test("Ampersands survive in link labels and file names as plain characters", () => {
    equal(md.toMrkdwn(html('<a href="https://example.com/?x=1&amp;y=2">R&amp;D</a>')), '[R&D](https://example.com/?x=1&y=2)');
    const row = html('<div data-qa="message_container" data-ts="1700000000.000000"><a data-qa="file_name" href="https://files.slack.com/F1">R&amp;D.txt</a></div>').firstElementChild;
    equal(thread.extract(row).text, '[R&D.txt](https://files.slack.com/F1)');
  });
  await test("Lists, nested lists, quotes and paragraph boundaries", () => {
    equal(md.toMrkdwn(html('<p>intro</p><ul><li>one<ul><li>sub</li></ul></li><li>two</li></ul><blockquote>x<br>y</blockquote>')), 'intro\n\n- one\n  - sub\n- two\n\n> x\n> y');
    equal(md.toMrkdwn(html('<ol start="3"><li>third</li><li>fourth</li></ol>')), '3. third\n4. fourth');
  });
  await test("Separate paragraphs retain a blank line, while soft breaks remain single newlines", () => {
    equal(md.toMrkdwn(html('<p>First paragraph.</p><p>Second paragraph.</p>')), 'First paragraph.\n\nSecond paragraph.');
    equal(md.toMrkdwn(html('<p>First paragraph.</p>\n  <p>Second paragraph.</p>')), 'First paragraph.\n\nSecond paragraph.');
    equal(md.toMrkdwn(html('<p>First line.<br>Second line.</p><p>Next paragraph.</p>')), 'First line.\nSecond line.\n\nNext paragraph.');
    equal(md.toMrkdwn(html('<p>First paragraph.<br><br>Second paragraph.</p>')), 'First paragraph.\n\nSecond paragraph.');
  });
  await test("Slack's empty paragraph-break span separates paragraphs inside one rich-text section", () => {
    const source = '<div class="p-rich_text_section">First <code data-stringify-type="code" class="c-mrkdwn__code">IEquatable&lt;T&gt;</code> paragraph.<span aria-label="&nbsp;" class="c-mrkdwn__br" data-stringify-type="paragraph-break"></span>Second <code data-stringify-type="code" class="c-mrkdwn__code">a =&gt; b</code> paragraph.</div>';
    equal(md.toMrkdwn(html(source)), 'First `IEquatable<T>` paragraph.\n\nSecond `a => b` paragraph.');
    equal(md.toMrkdwn(html('<div class="p-rich_text_section">A<span class="c-mrkdwn__br" data-stringify-type="paragraph-break"></span><span class="c-mrkdwn__br" data-stringify-type="paragraph-break"></span>B</div>')), 'A\n\n\n\nB');
    const row = html('<div data-qa="message_container" data-ts="1700000000.000000"><span data-qa="message_sender_name">Alice</span><div data-qa="message-text">' + source + '</div></div>').firstElementChild;
    const message = thread.extract(row);
    equal(message.text, 'First `IEquatable<T>` paragraph.\n\nSecond `a => b` paragraph.');
    equal(md.formatThread([message], { template: 'Review:\n%body%' }), 'Review:\n*Alice*\nFirst `IEquatable<T>` paragraph.\n\nSecond `a => b` paragraph.');
  });
  await test("Slack rich-text sections preserve paragraphs across inline and nested wrappers", () => {
    equal(md.toMrkdwn(html('<div class="p-rich_text_block"><div class="p-rich_text_section">First <b>paragraph</b>.</div><div class="p-rich_text_section">Second &amp; final.</div></div>')), 'First *paragraph*.\n\nSecond & final.');
    equal(md.toMrkdwn(html('<span class="p-rich_text_section">First.</span><span class="p-rich_text_section">Second.</span>')), 'First.\n\nSecond.');
    equal(md.toMrkdwn(html('<div class="p-block_kit_renderer__block_wrapper"><div class="p-rich_text_block"><div class="p-rich_text_section">First.</div></div></div><div class="p-block_kit_renderer__block_wrapper"><div class="p-rich_text_block"><div class="p-rich_text_section">Second.</div></div></div>')), 'First.\n\nSecond.');
    equal(md.toMrkdwn(html('<div class="p-rich_text_section">Before.</div><pre><code>  a\n\n\n    b\n</code></pre><div class="p-rich_text_section">After.</div>')), 'Before.\n\n```\n  a\n\n\n    b\n```\nAfter.');
  });
  await test("Mentions, channels, broadcast mentions and emoji", () => {
    equal(md.toMrkdwn(html('<span data-user-id="U123">@Alice</span> <button class="c-channel_slug" data-channel-id="C123">#general</button> <span class="c-mrkdwn__broadcast">@here</span> <img aria-hidden="true" alt=":wave:">')), '<@U123> <#C123> <!here> :wave:');
    equal(md.toMrkdwn(html('<span role="button" data-stringify-type="mention" data-stringify-id="U456">@Bob</span> <button data-stringify-type="channel" data-stringify-id="C456">#other</button>')), '<@U456> <#C456>');
  });
  await test("Message actions and reaction buttons do not leak into export", () => {
    equal(md.toMrkdwn(html('<p>Text<button>Reply</button><span aria-hidden="true">decor</span><span role="button">React</span></p>')), 'Text');
  });
  await test("Slack edited badges are excluded without stripping authored text or code", () => {
    for (const attribute of ['class="c-message__edited_label"', 'class="c-message_kit__edited_label"', 'data-qa="message_edited"', 'data-qa="message_edited_label"', 'data-stringify-type="edited"']) {
      const row = html(`<div data-qa="message_container" data-ts="1700000000.000000"><span data-qa="message_sender_name">Alice</span><div data-qa="message-text"><p>R&amp;D (edited)</p><span ${attribute}>(edited)</span></div></div>`).firstElementChild;
      const message = thread.extract(row);
      equal(message.text, 'R&D (edited)');
      equal(md.formatThread([message]), '*Alice*\nR&D (edited)');
      ok(row.querySelector(`[${attribute.split('=')[0]}]`)); // Reading the message does not remove page nodes.
    }
    equal(md.toMrkdwn(html('<p>I edited this (edited)</p>')), 'I edited this (edited)');
    equal(md.toMrkdwn(html('<pre><code>  (edited) &amp; edited\n</code></pre>')), '```\n  (edited) & edited\n```');
  });
  await test("Stable timestamps from virtual-list wrappers and permalinks", () => {
    let node = html('<div data-item-key="1700000000.123"><div class="c-message_kit__message"><div data-qa="message-text">x</div></div></div>');
    equal(thread.timestamp(node.querySelector('.c-message_kit__message')), '1700000000.123000');
    node = html('<div data-qa="message_container"><a class="c-timestamp" href="https://x.slack.com/archives/C1/p1700000000123456">time</a></div>');
    equal(thread.timestamp(node.firstElementChild), '1700000000.123456');
    equal(thread.rootTimestamp('https://app.slack.com/client/T/C/thread/C-1700000000.123456'), '1700000000.123456');
    equal(thread.rootTimestamp('https://app.slack.com/client/T/C?thread_ts=1700000000.123456&cid=C'), '1700000000.123456');
  });
  await test("Nested message wrappers yield one message; files have safe links", () => {
    const panel = html('<div data-qa="message_container" data-ts="1700000000.000000"><div class="c-message_kit__message"><button data-qa="message_sender_name">Alice</button><div data-qa="message-text"><b>Hello</b></div><a data-qa="file_name" href="https://files.slack.com/F1">notes.txt</a></div></div>');
    equal(thread.ownRows(panel).length, 1);
    const message = thread.extract(thread.ownRows(panel)[0]);
    equal(message.author, 'Alice');
    equal(message.text, '*Hello*\n\n[notes.txt](https://files.slack.com/F1)');
  });
  await test("Completeness checks known root IDs, bottom and exact reply count", () => {
    const messages = [{ ts: '1700000000.000000', text: 'a' }, { ts: '1700000001.000000', text: 'b' }];
    equal(thread.completeness(messages, 1, messages[0].ts, true, '').length, 0);
    equal(thread.completeness(messages, 1, '', true, '').length, 0);
    ok(thread.completeness(messages, 2, messages[0].ts, true, '').length > 0);
    ok(thread.completeness(messages, null, messages[0].ts, true, '').length > 0);
    ok(thread.completeness(messages, 1, '1700000009.000000', true, '').length > 0);
    ok(thread.completeness(messages, 1, messages[0].ts, false, '').length > 0);
    equal(thread.replyCount(html('<span class="p-thread__reply_count">1.2K replies</span>')), null);
    equal(thread.replyCount(html('<span class="p-thread__reply_count">26 ответов</span>')), 26);
    equal(thread.replyCount(html('<span class="p-thread__reply_count">1,234 replies</span>')), 1234);
    equal(thread.replyCount(html('<span class="p-thread__reply_count">1.2 replies</span>')), null);
  });
  await test("Every message always includes its author without timestamps or a source header", () => {
    const messages = [{ ts: '1700000000.000000', time: '12:00', author: 'Alice & Bob', text: '*x*' }];
    equal(md.formatThread(messages, { sourceURL: 'https://app.slack.com/source' }), '*Alice & Bob*\n*x*');
    equal(md.formatThread(messages, { authors: false }), '*Alice & Bob*\n*x*');
    equal(md.formatThread([{ author: 'Alice', text: '*x*' }, { author: 'Alice', text: 'y' }, { author: 'Bob', text: 'z' }]), '*Alice*\n*x*\n\n\n*Alice*\ny\n\n\n*Bob*\nz');
    equal(md.formatThread([{ text: 'Missing name' }]), '*Unknown author*\nMissing name');
  });
  await test("Prompt template inserts the full thread and preserves surrounding text and indentation", () => {
    const messages = [{ author: 'Alice', text: 'Root\n  indented' }, { author: 'Bob', text: '```\n  reply\n\n    more\n```' }];
    equal(md.formatThread(messages, { template: 'Review this:\n  context\n%body%\nEnd.' }), 'Review this:\n  context\n*Alice*\nRoot\n  indented\n\n\n*Bob*\n```\n  reply\n\n    more\n```\nEnd.');
    equal(md.formatThread([{ author: 'Alice', text: 'Root' }], { template: '' }), '*Alice*\nRoot');
    equal(md.formatThread([{ author: 'Alice', text: 'Root' }], { template: '  \n' }), '*Alice*\nRoot');
    equal(md.formatThread([{ author: 'Alice', text: 'Root' }], { template: 'No placeholder' }), 'No placeholder\n\n*Alice*\nRoot');
  });
  await test("Template replacement preserves dollar sequences and does not recursively replace body text", () => {
    const body = "$& $` $' %body% & more";
    const attributed = '*Alice*\n' + body;
    equal(md.formatThread([{ author: 'Alice', text: body }], { template: 'Before %body% after %body%' }), 'Before ' + attributed + ' after ' + attributed);
  });
  function makeSidebarThread(attributes = 'data-qa="threads_flexpane"') {
    sandbox.innerHTML = `<div class="p-view_contents p-view_contents--primary"><div data-qa="message_container" data-ts="1600000000.000000"><div data-qa="message-text">CHANNEL MUST NOT LEAK</div></div></div>
      <div class="p-view_contents p-view_contents--secondary"><div ${attributes}>
        <span class="p-threads_flexpane__separator_count">1 reply</span>
        <div class="test-scroll"><div class="c-virtual_list__item" data-item-key="1700000000.000000"><div class="c-message_kit__message c-message_kit__thread_message--root" data-qa="message_container"><div data-qa="message-text">Root</div></div></div>
        <div class="c-virtual_list__item" data-item-key="1700000001.000000"><div class="c-message_kit__message" data-qa="message_container"><div data-qa="message-text">Reply</div></div></div></div>
      </div></div>`;
    history.replaceState(null, '', '?thread_ts=1700000000.000000');
    return sandbox.querySelector('.p-view_contents--secondary').firstElementChild;
  }
  await test("Sidebar regression: data-qa=threads_flexpane is recognized next to channel", () => {
    const panel = makeSidebarThread();
    equal(thread.findPanel(document, location.href), panel);
    equal(thread.ownRows(panel).length, 2);
    equal(thread.replyCount(panel), 1);
  });
  await test("Sidebar regression: p-threads_flexpane class works without data-qa", () => {
    const panel = makeSidebarThread('class="p-threads_flexpane"');
    equal(thread.findPanel(document, location.href), panel);
  });
  await test("Sidebar regression: nested wrapper keeps all thread messages and excludes channel", () => {
    const outer = makeSidebarThread();
    const inner = document.createElement('div');
    inner.className = 'p-threads_flexpane';
    inner.append(...outer.childNodes);
    outer.append(inner);
    equal(thread.findPanel(document, location.href), inner);
    ok(thread.ownRows(inner).every((row) => !row.textContent.includes('CHANNEL MUST NOT LEAK')));
  });
  await test("Semantic thread dialog is detected when class names change", () => {
    const panel = makeSidebarThread('role="dialog" aria-label="Thread in channel general"');
    equal(thread.findPanel(document, location.href), panel);
  });
  await test("A visible thread is preferred over a hidden stale panel", () => {
    const panel = makeSidebarThread();
    const stale = document.createElement('div');
    stale.className = 'p-threads_flexpane';
    stale.hidden = true;
    sandbox.append(stale);
    equal(thread.findPanel(document, location.href), panel);
  });
  await test("Channel details dialog is not mistaken for a thread", () => {
    makeSidebarThread('role="dialog" aria-label="Channel details"');
    let caught = false;
    try { thread.findPanel(document, location.href); } catch { caught = true; }
    ok(caught);
  });
  function makeVirtualThread(total = 27) {
    sandbox.innerHTML = '<div class="channel"><div data-qa="message_container" data-ts="1600000000.000000">CHANNEL MUST NOT LEAK</div></div><div class="p-thread"><div class="p-thread__reply_count">' + (total - 1) + ' replies</div><div class="test-scroll"><div class="spacer"></div><div class="layer" style="position:absolute;top:0;left:0;right:0"></div></div></div>';
    history.replaceState(null, '', '?thread_ts=1700000000.000000');
    const panel = sandbox.querySelector('.p-thread');
    const scroll = panel.querySelector('.test-scroll');
    const layer = panel.querySelector('.layer');
    let available = Math.min(16, total);
    let loading = false;
    const render = () => {
      panel.querySelector('.spacer').style.height = `${available * 120}px`;
      const first = Math.max(0, Math.floor(scroll.scrollTop / 120));
      const end = Math.min(available, first + 4);
      layer.style.transform = `translateY(${first * 120}px)`;
      layer.innerHTML = Array.from({ length: end - first }, (_, n) => {
        const i = first + n;
        return `<div class="message" data-qa="message_container" data-ts="${1700000000 + i}.000000" data-message-sender="U123">${i % 2 === 0 ? '<span data-qa="message_sender_name">Alice</span>' : ''}<div data-qa="message-text"><b>Message ${i}</b></div></div>`;
      }).join('');
      if (available < total && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 3 && !loading) {
        loading = true;
        const spinner = document.createElement('div'); spinner.setAttribute('role', 'progressbar'); spinner.textContent = 'Loading'; panel.append(spinner);
        setTimeout(() => { available = total; spinner.remove(); render(); }, 500);
      }
    };
    scroll.addEventListener('scroll', render);
    render(); scroll.scrollTop = 900; render();
    return { panel, scroll };
  }
  await test("Virtualized thread: all 27 messages, lazy page loading, no duplicates, restored scroll", async () => {
    const { panel, scroll } = makeVirtualThread();
    const original = scroll.scrollTop;
    equal(thread.findPanel(document, location.href), panel);
    equal(thread.findScroller(panel), scroll);
    const result = await thread.collect(panel);
    equal(result.messages.length, 27);
    equal(result.warnings.length, 0);
    equal(new Set(result.messages.map((m) => m.ts)).size, 27);
    equal(result.messages[0].text, '*Message 0*');
    equal(result.messages[26].text, '*Message 26*');
    ok(result.messages.every((m) => m.author === 'Alice'));
    ok(!JSON.stringify(result).includes('CHANNEL MUST NOT LEAK'));
    equal(scroll.scrollTop, original);
  });
  await test("Sidebar virtualized thread: panel discovery through collection stays inside replies", async () => {
    const { panel, scroll } = makeVirtualThread();
    panel.className = 'p-threads_flexpane';
    panel.querySelector('.p-thread__reply_count').className = 'p-threads_flexpane__separator_count';
    const outer = document.createElement('div');
    outer.className = 'p-flexpane';
    outer.setAttribute('data-qa', 'threads_flexpane');
    panel.replaceWith(outer);
    outer.append(panel);
    const original = scroll.scrollTop;
    const result = await thread.collect(thread.findPanel(document, location.href));
    equal(result.messages.length, 27);
    equal(result.warnings.length, 0);
    equal(result.messages[0].text, '*Message 0*');
    equal(result.messages[26].text, '*Message 26*');
    ok(!JSON.stringify(result).includes('CHANNEL MUST NOT LEAK'));
    equal(scroll.scrollTop, original);
  });
  await test("Cancellation returns marked partial export", async () => {
    const { panel } = makeVirtualThread();
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    const result = await thread.collect(panel, { signal: controller.signal });
    ok(result.messages.length > 0 && result.messages.length < 27);
    ok(result.interrupted);
    ok(result.warnings.some((w) => w.includes('stopped')));
  });
  await test("Switching threads cannot mix messages", async () => {
    const { panel } = makeVirtualThread();
    setTimeout(() => {
      history.replaceState(null, '', '?thread_ts=1800000000.000000');
      panel.querySelector('.layer').innerHTML = '<div data-qa="message_container" data-ts="1800000000.000000"><div data-qa="message-text">FOREIGN THREAD</div></div>';
    }, 200);
    const result = await thread.collect(panel);
    ok(result.warnings.some((w) => w.includes('changed')));
    ok(!JSON.stringify(result).includes('FOREIGN THREAD'));
  });
  await test("Timeout never reports a full thread", async () => {
    const { panel } = makeVirtualThread();
    const result = await thread.collect(panel, { timeout: 30 });
    ok(result.warnings.some((w) => w.includes('timed out')));
    ok(result.warnings.length > 0);
  });
  await test("No thread means an actionable error instead of channel export", () => {
    sandbox.innerHTML = '<div data-qa="message_container" data-ts="1700000000.000000">channel</div>';
    let caught = false;
    try { thread.findPanel(document, location.href); } catch (error) { caught = error.message.includes('No open thread'); }
    ok(caught);
  });
  await test("Explicit message expansion includes the full message", async () => {
    sandbox.innerHTML = '<div class="p-thread"><span class="p-thread__reply_count">0 replies</span><div data-qa="message_container" data-ts="1700000000.000000"><div data-qa="message-text">Short<button data-qa="expand_message">See more</button></div></div></div>';
    history.replaceState(null, '', '?thread_ts=1700000000.000000');
    sandbox.querySelector('button').onclick = () => { sandbox.querySelector('[data-qa="message-text"]').textContent = 'Full message after expansion'; };
    const result = await thread.collect(sandbox.querySelector('.p-thread'));
    equal(result.messages[0].text, 'Full message after expansion');
    equal(result.warnings.length, 0);
  });
  await test("Content UI auto-copies the generated prompt and handles clipboard blocking and cancellation", async () => {
    const listeners = [];
    window.chrome.runtime = { id: 'test-extension', onMessage: { addListener: (listener) => listeners.push(listener) } };
    let copied = '';
    let blocked = false;
    let writes = 0;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { writes++; if (blocked) throw new Error('Clipboard blocked'); copied = text; } } });
    let shadow;
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) { const result = attach.call(this, options); if (this.id === 'slack-thread-copy-extension') shadow = result; return result; };
    const loadContent = () => new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = '../content.js'; script.onload = resolve; script.onerror = reject; document.body.append(script); });
    await loadContent(); await loadContent();
    equal(listeners.length, 1);
    sandbox.innerHTML = '<div data-qa="threads_flexpane"><div class="p-threads_flexpane"><span class="p-threads_flexpane__separator_count">0 replies</span><div data-qa="message_container" data-ts="1700000000.000000"><span data-qa="message_sender_name">Alice</span><div data-qa="message-text"><b>Hello &amp; goodbye from UI</b><span class="c-message__edited_label"> (edited)</span></div></div></div></div>';
    history.replaceState(null, '', '?channel=C'); // An absent root ID must not trigger a warning.
    const body = '*Alice*\n*Hello & goodbye from UI*';
    const prompt = 'Please review:\n' + body + '\nThanks.';
    let response;
    const send = (options = {}) => listeners[0]({ type: 'slack-thread-copy:start', options }, { id: 'test-extension' }, (value) => { response = value; });
    const ready = async () => {
      for (let i = 0; i < 80 && shadow.getElementById('copy').hidden; i++) await new Promise((resolve) => setTimeout(resolve, 100));
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    send({ template: 'Please review:\n%body%\nThanks.' });
    equal(response.ok, true);
    listeners[0]({ type: 'slack-thread-copy:start' }, { id: 'test-extension' }, (value) => { response = value; });
    equal(response.ok, false);
    await ready();
    equal(shadow.getElementById('preview').value, prompt);
    equal(shadow.getElementById('warnings').hidden, true);
    equal(shadow.getElementById('download'), null);
    equal(copied, prompt);
    equal(writes, 1); // No button click is needed for the first clipboard write.
    ok(shadow.getElementById('status').textContent.startsWith('Copied'));
    shadow.getElementById('copy').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    equal(writes, 2);
    shadow.getElementById('close').click();
    ok(!document.getElementById('slack-thread-copy-extension'));

    blocked = true;
    send();
    equal(response.ok, true);
    await ready();
    ok(shadow.getElementById('status').textContent.includes('blocked'));
    equal(shadow.getElementById('copy').textContent, 'Copy');
    shadow.getElementById('copy').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    ok(shadow.getElementById('status').textContent.includes('Ctrl+C'));
    equal(shadow.getElementById('preview').selectionStart, 0);
    equal(shadow.getElementById('preview').selectionEnd, body.length);
    blocked = false;
    shadow.getElementById('copy').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    equal(copied, body);
    shadow.getElementById('close').click();

    const beforeCancel = writes;
    send();
    equal(response.ok, true);
    shadow.getElementById('cancel').click();
    await ready();
    equal(writes, beforeCancel);
    ok(shadow.getElementById('status').textContent.includes('interrupted'));
    shadow.getElementById('close').click();
    Element.prototype.attachShadow = attach;
  });
  await runSlackMenuTests({ test, equal, ok, sandbox });
  window.__testResult = report;
  out.textContent = JSON.stringify(report, null, 2);
})();
