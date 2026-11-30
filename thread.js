(function (global) {
  "use strict";
  const md = global.SlackMrkdwn || (typeof require === "function" ? require("./mrkdwn.js") : null);
  const ROWS = '[data-qa="message_container"], .c-message_kit__message, .c-message';
  const BODIES = '[data-qa="message-text"], [data-qa="message_text"], .c-message_kit__text, .c-message__body';
  const PANELS = '[data-qa="threads_flexpane"], .p-threads_flexpane, [data-qa="thread_view"], [data-qa="thread-view"], [data-qa="thread"], [data-qa="thread_flexpane"], .p-thread, .p-threads_view__thread';
  const EXPAND = '[data-qa="message-text-see-more"], [data-qa="message_text_see_more"], [data-qa="expand_message"], .c-message__see_more, .c-message_kit__show_more';
  const ownRows = (panel) => Array.from(panel.querySelectorAll(ROWS)).filter((row, _, all) => !all.some((other) => other !== row && other.contains(row)));
  const visible = (node) => node.getClientRects().length > 0 && !node.closest('[hidden], [aria-hidden="true"]');
  function timestamp(row) {
    const candidates = [row, ...row.querySelectorAll('[data-ts], [data-message-id], [data-item-key], [data-qa="message_timestamp"], .c-timestamp')];
    const outer = row.closest("[data-item-key], [data-ts]");
    if (outer) candidates.push(outer);
    for (const node of candidates) {
      for (const attr of ["data-ts", "data-message-id", "data-item-key", "data-id"]) {
        const value = node.getAttribute(attr) || "";
        const match = value.match(/(?:^|[^\d])(\d{10}\.\d{1,6})(?:$|[^\d])/);
        if (match) return match[1].split(".")[0] + "." + match[1].split(".")[1].padEnd(6, "0");
      }
      const href = node.getAttribute("href") || "";
      const permalink = href.match(/\/p(\d{10})(\d{6})(?:[?#]|$)/);
      if (permalink) return `${permalink[1]}.${permalink[2]}`;
    }
    return "";
  }
  function rootTimestamp(href) {
    const url = new URL(href);
    const query = url.searchParams.get("thread_ts");
    const path = url.pathname.match(/\/thread\/[^/]*?(\d{10}\.\d{6})(?:\/|$)/);
    return query && /^\d{10}\.\d{6}$/.test(query) ? query : path?.[1] || "";
  }
  function findPanel(doc, href) {
    let panels = Array.from(doc.querySelectorAll(PANELS)).filter(visible);
    // Slack's right-hand thread uses the plural "threads_flexpane". If its
    // classes change, accept an explicitly labelled thread region/list only.
    // Never fall back to the channel's message pane or the entire document.
    if (!panels.length) {
      panels = Array.from(doc.querySelectorAll('[role="dialog"][aria-label], [role="region"][aria-label], [role="list"][aria-label]'))
        .filter((node) => visible(node) && /^(?:thread(?:\s|$)|тред(?:\s|$)|ветка(?:\s|$)|обсуждение(?:\s|$))/i.test(node.getAttribute("aria-label")) && ownRows(node).length > 0);
    }
    panels = panels.filter((node) => !panels.some((other) => other !== node && node.contains(other)));
    if (panels.length > 1) {
      const root = rootTimestamp(href);
      const matching = root ? panels.filter((panel) => ownRows(panel).some((row) => timestamp(row) === root)) : [];
      if (matching.length === 1) return matching[0];
      throw new Error("Multiple threads found. Open the thread you want separately and try again.");
    }
    if (!panels.length) throw new Error("No open thread found. Open the replies to a Slack message and try again.");
    return panels[0];
  }
  function findScroller(panel) {
    const rows = ownRows(panel);
    if (!rows.length) return null;
    const first = rows[0];
    const candidates = [panel, ...panel.querySelectorAll('.c-scrollbar__hider, .c-virtual_list__scroll_container, [data-qa="slack_kit_scrollbar"], [style]')];
    if (first) for (let node = first.parentElement; node && panel.contains(node); node = node.parentElement) candidates.push(node);
    const valid = [...new Set(candidates)].filter((node) => {
      const style = node.ownerDocument.defaultView.getComputedStyle(node);
      return node.clientHeight > 0 && /(auto|scroll|overlay)/.test(style.overflowY) && (!rows.length || rows.some((row) => node.contains(row)));
    });
    const mostRows = Math.max(0, ...valid.map((node) => rows.filter((row) => node.contains(row)).length));
    const lists = valid.filter((node) => rows.filter((row) => node.contains(row)).length === mostRows);
    // The innermost scrolling ancestor owns the message list, not the flexpane.
    return lists.find((node) => !lists.some((other) => other !== node && node.contains(other))) || null;
  }
  function replyCount(panel) {
    const counts = [];
    const nodes = panel.querySelectorAll('[data-qa="thread_reply_count"], [data-qa="thread_replies_count"], .p-threads_flexpane__separator_count, .p-thread__reply_count, .p-thread__reply_count_text, .p-thread__reply_count_container, .p-thread__reply_count_label');
    for (const node of nodes) {
      const text = (node.textContent || "").trim();
      // A shortened count such as 1.2K cannot serve as a completeness check.
      if (/\d\s*[kкmм]\b/i.test(text)) continue;
      const match = text.match(/(?:^|[^\d.,])(\d+(?:[, .\u00a0\u202f]\d{3})*)(?=\s|[):]|$)/);
      if (match) counts.push(Number(match[1].replace(/\D/g, "")));
    }
    return counts.length ? Math.max(...counts) : null;
  }
  function extract(row, { requireTimestamp = true } = {}) {
    const ts = timestamp(row);
    if (requireTimestamp && !ts) return null;
    const authorNode = row.querySelector('[data-qa="message_sender_name"], [data-qa="message_sender"], .c-message__sender, .c-message_kit__sender');
    const author = authorNode?.textContent.trim() || "";
    const user = row.getAttribute("data-message-sender") || authorNode?.getAttribute("data-user-id") || "";
    const nodes = Array.from(row.querySelectorAll(BODIES));
    const bodies = nodes.filter((node) => !nodes.some((other) => other !== node && other.contains(node)));
    const parts = bodies.map(md.toMrkdwn).filter(Boolean);
    const files = new Set();
    for (const link of row.querySelectorAll('[data-qa="file_name"], [data-qa="file_name_link"], a.c-file__title, [data-qa="file_attachment"] a[download]')) {
      if (bodies.some((body) => body.contains(link))) continue;
      const anchor = link.matches("a") ? link : link.querySelector("a") || link.closest("a");
      const href = md.safeURL(anchor?.getAttribute("href"), row.ownerDocument.baseURI);
      const name = (link.textContent || link.getAttribute("aria-label") || "Attachment").trim();
      files.add(href ? md.markdownLink(name, href) : name);
    }
    const attachments = Array.from(row.querySelectorAll('.c-message_attachment, [data-qa="message_attachment"]'))
      .filter((node, _, all) => !all.some((other) => other !== node && other.contains(node)) && !bodies.some((body) => body.contains(node)));
    for (const node of attachments) {
      const text = md.toMrkdwn(node);
      if (text) parts.push(text);
    }
    parts.push(...files);
    const truncated = Array.from(row.querySelectorAll(EXPAND)).some((node) => node.getAttribute("aria-expanded") !== "true");
    return { ts, author, user, text: parts.join("\n\n") || "[No accessible message text]", truncated, files: files.size > 0 };
  }
  function completeness(messages, expectedReplies, root, reachedBottom, issue) {
    const warnings = [];
    if (issue) warnings.push(issue);
    if (root && !messages.some((message) => message.ts === root)) warnings.push("The root message was not found. The collected text may be incomplete.");
    if (!reachedBottom) warnings.push("Could not confirm that the end of the thread was reached.");
    if (expectedReplies === null) warnings.push("Slack did not provide an exact reply count. Thread completeness is unconfirmed.");
    else if (messages.length !== expectedReplies + 1) warnings.push(`Slack shows ${expectedReplies} replies plus the root message; collected ${messages.length} messages. The text may be incomplete.`);
    if (messages.some((message) => message.truncated)) warnings.push("Some messages are collapsed. Expand See more in Slack and collect the thread again.");
    if (messages.some((message) => message.text === "[No accessible message text]")) warnings.push("Some messages have no accessible text. Check attachments and unsupported blocks.");
    return warnings;
  }
  async function collect(panel, options = {}) {
    const win = panel.ownerDocument.defaultView;
    const startURL = win.location.href;
    const root = rootTimestamp(startURL);
    let scroller = findScroller(panel);
    let originalTop = scroller?.scrollTop;
    const saved = new Map();
    const deadline = Date.now() + (options.timeout || 180000);
    let expected = null;
    let reachedBottom = false;
    let issue = "";
    let unidentified = false;
    let observer;
    const expanded = new WeakSet();
    const check = () => {
      if (options.signal?.aborted) throw new Error("Collection stopped. Only the messages collected so far are shown below.");
      if (!panel.isConnected || win.location.href !== startURL) throw new Error("The open thread changed. Collection stopped to avoid mixing messages.");
      if (Date.now() > deadline) throw new Error("Collection timed out. Slack may be loading replies slowly.");
    };
    const capture = () => {
      // Mutation callbacks must never mix messages after navigation.
      if (!panel.isConnected || win.location.href !== startURL) return;
      expected = replyCount(panel) ?? expected;
      for (const row of ownRows(panel)) {
        const message = extract(row);
        if (!message) { unidentified = true; continue; }
        const previous = saved.get(message.ts);
        // Edits and expansion replace the earlier snapshot; author headers can be virtualized away.
        saved.set(message.ts, { ...message, author: message.author || previous?.author || "", user: message.user || previous?.user || "" });
      }
      options.onProgress?.(saved.size, expected);
    };
    const signature = () => ownRows(panel).map((row) => `${timestamp(row)}:${row.textContent.length}`).join("|") + ":" + scroller?.scrollHeight;
    const settle = async (minimum = 350) => {
      const started = Date.now();
      let changed = started;
      let previous = signature();
      while (true) {
        check(); capture();
        for (const row of ownRows(panel)) for (const node of row.querySelectorAll(EXPAND)) {
          // Only explicit expansion buttons; never follow links or click message actions.
          if (node.tagName === "BUTTON" && node.getAttribute("aria-expanded") !== "true" && !expanded.has(node)) {
            expanded.add(node); node.click();
          }
        }
        await new Promise((resolve) => win.setTimeout(resolve, 120));
        const current = signature();
        if (current !== previous) { changed = Date.now(); previous = current; }
        const loading = panel.querySelector('[role="progressbar"], .c-virtual_list__loading, [data-qa="loading_spinner"]');
        if (Date.now() - started >= minimum && Date.now() - changed >= 300 && (!loading || !visible(loading))) break;
        if (Date.now() - started > 6000) break;
      }
      check(); capture();
    };
    try {
      check(); capture();
      observer = new win.MutationObserver(capture);
      observer.observe(panel, { childList: true, subtree: true, characterData: true });
      if (!saved.size) { await settle(1800); }
      if (!scroller) { scroller = findScroller(panel); originalTop = scroller?.scrollTop; }
      if (scroller) {
        // Jump to the beginning, then wait repeatedly for older pages to finish prepending.
        let stable = 0;
        while (stable < 3) {
          check();
          const before = signature();
          scroller.scrollTop = 0;
          scroller.dispatchEvent(new win.Event("scroll"));
          await settle(1200);
          stable = scroller.scrollTop <= 2 && before === signature() ? stable + 1 : 0;
        }
        let bottomStable = 0;
        while (bottomStable < 3) {
          check();
          const before = signature();
          const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3;
          scroller.scrollTop += Math.max(80, scroller.clientHeight * 0.65);
          scroller.dispatchEvent(new win.Event("scroll"));
          await settle(atBottom ? 1400 : 350);
          const nowBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 3;
          bottomStable = nowBottom && atBottom && before === signature() ? bottomStable + 1 : 0;
        }
        reachedBottom = true;
      } else {
        await settle(1800);
        // A short thread may have no scroller. A matching count is still required.
        reachedBottom = expected !== null && saved.size === expected + 1;
      }
    } catch (error) {
      issue = error.message;
    } finally {
      observer?.disconnect();
      if (scroller?.isConnected && panel.isConnected && win.location.href === startURL) scroller.scrollTop = originalTop;
    }
    const messages = [...saved.values()].sort((a, b) => a.ts.localeCompare(b.ts));
    const names = new Map();
    for (const message of messages) if (message.user && message.author) names.set(message.user, message.author);
    for (const message of messages) if (!message.author && message.user) message.author = names.get(message.user) || message.user;
    const warnings = completeness(messages, expected, root, reachedBottom, issue);
    if (unidentified) warnings.push("Some Slack rows had no recognized message ID and were skipped. Check completeness manually.");
    if (messages.some((message) => message.files)) warnings.push("Files are included as names and available links. File contents are not copied.");
    return { messages, warnings, expectedReplies: expected, root, interrupted: Boolean(issue) };
  }
  const api = { ROWS, BODIES, PANELS, ownRows, timestamp, rootTimestamp, findPanel, findScroller, replyCount, extract, completeness, collect };
  global.SlackThread = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
