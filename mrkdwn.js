(function (global) {
  "use strict";
  const editStatus = '.c-message__edited_label, .c-message_kit__edited_label, [data-qa="message_edited"], [data-qa="message_edited_label"], [data-stringify-type="edited"]';
  const skip = 'script, style, button:not([data-user-id]):not(.c-member_slug):not(.c-channel_slug), [role="button"]:not([data-user-id]):not(.c-member_slug):not(.c-channel_slug)';
  function safeURL(value, base = "https://app.slack.com/") {
    if (!value || value.startsWith("#")) return "";
    try {
      const url = new URL(value, base);
      return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ? url.href : "";
    } catch { return ""; }
  }
  function markdownLink(label, href) {
    const target = href.replace(/\\/g, "%5C").replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/</g, "%3C").replace(/>/g, "%3E");
    const text = (label || href).replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]").replace(/[\r\n]+/g, " ");
    return `[${text}](${target})`;
  }
  function isParagraph(node) {
    if (node.nodeType !== 1) return false;
    if (node.matches('p, .p-rich_text_section, [role="paragraph"], [data-stringify-type="paragraph"]')) return true;
    return node.matches('.p-rich_text_block, .p-block_kit_renderer__block_wrapper') && Boolean(node.querySelector('p, .p-rich_text_section, [role="paragraph"]'));
  }
  function renderChildren(node, context) {
    const entries = Array.from(node.childNodes, (child) => ({ node: child, text: render(child, context) })).filter((entry) => entry.text !== "");
    let text = "";
    let previous = null;
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[index];
      // HTML indentation between paragraph elements is not authored message text.
      if (entry.node.nodeType === 3 && /^\s*$/.test(entry.text) && previous && isParagraph(previous.node)) {
        const next = entries.slice(index + 1).find((item) => !(item.node.nodeType === 3 && /^\s*$/.test(item.text)));
        if (next && isParagraph(next.node)) continue;
      }
      if (previous && isParagraph(previous.node) && isParagraph(entry.node)) {
        // A single newline becomes a soft break in Markdown: paragraphs need two.
        const existing = (text.match(/\n*$/)?.[0].length || 0) + (entry.text.match(/^\n*/)?.[0].length || 0);
        if (existing < 2) text += "\n".repeat(2 - existing);
      }
      text += entry.text;
      previous = entry;
    }
    return text;
  }
  function render(node, context = {}) {
    // DOM text is already decoded. Clipboard text must not be HTML-encoded again.
    if (node.nodeType === 3) return (node.nodeValue || "").replace(/\u00a0/g, " ");
    if (node.nodeType !== 1) return "";
    // Filter Slack metadata by its DOM marker, not by words in the user's text.
    if (node.matches(editStatus)) return "";
    // Slack also represents paragraph boundaries as empty spans inside a section.
    if (node.getAttribute("data-stringify-type") === "paragraph-break") return "\n\n";
    const tag = node.tagName.toLowerCase();
    // Slack hides visual emoji from screen readers and supplies an accessible label separately.
    if (tag === "img") return node.getAttribute("data-stringify-emoji") || node.getAttribute("alt") || "";
    if (["script", "style"].includes(tag) || node.getAttribute("aria-hidden") === "true") return "";
    const children = () => renderChildren(node, context);
    if (tag === "br") return "\n";
    if (tag === "pre" || node.matches(".c-mrkdwn__pre, .p-rich_text_block__code")) {
      // Keep code whitespace, including blank lines and indentation, intact.
      return "\n```\n" + node.textContent.replace(/\n$/, "") + "\n```\n";
    }
    if (tag === "code" || node.matches(".c-mrkdwn__code")) return "`" + node.textContent + "`";
    const stringifyType = node.getAttribute("data-stringify-type");
    const stringifyID = node.getAttribute("data-stringify-id");
    const user = node.getAttribute("data-user-id") || node.getAttribute("data-member-id") || (stringifyType === "mention" ? stringifyID : "");
    if (user && /^[UW][A-Z0-9]+$/.test(user)) return `<@${user}>`;
    const channel = node.getAttribute("data-channel-id") || (stringifyType === "channel" ? stringifyID : "");
    if (channel && /^[CG][A-Z0-9]+$/.test(channel)) return `<#${channel}>`;
    if (node.matches('.c-mrkdwn__broadcast, [data-broadcast]') || stringifyType === "broadcast") {
      const broadcast = node.textContent.trim().replace(/^@/, "");
      if (["here", "channel", "everyone"].includes(broadcast)) return `<!${broadcast}>`;
    }
    if (node.matches(skip)) return "";
    if (tag === "a") {
      const label = children().trim();
      const href = safeURL(node.getAttribute("href"), node.ownerDocument?.baseURI);
      if (!href) return label;
      const member = href.match(/\/(?:team|user_profile)\/([UW][A-Z0-9]+)(?:[/?#]|$)/);
      if (member && /^@/.test(node.textContent.trim())) return `<@${member[1]}>`;
      return markdownLink(label, href);
    }
    if (tag === "ul" || tag === "ol") {
      const depth = context.depth || 0;
      const start = Number(node.getAttribute("start")) || 1;
      const items = Array.from(node.children).filter((child) => child.tagName === "LI");
      return "\n" + items.map((item, index) => {
        const text = Array.from(item.childNodes, (child) => render(child, { ...context, depth: depth + 1 })).join("").trim();
        return "  ".repeat(depth) + (tag === "ol" ? `${start + index}. ` : "- ") + text;
      }).join("\n") + "\n";
    }
    const text = children();
    if (["strong", "b"].includes(tag)) return text.trim() ? `*${text}*` : text;
    if (["em", "i"].includes(tag)) return text.trim() ? `_${text}_` : text;
    if (["s", "del", "strike"].includes(tag)) return text.trim() ? `~${text}~` : text;
    if (tag === "blockquote" || node.matches(".c-mrkdwn__quote")) return "\n" + text.trim().split("\n").map((line) => "> " + line).join("\n") + "\n";
    if (node.matches('.p-rich_text_block, .p-block_kit_renderer__block_wrapper') && isParagraph(node)) return text;
    if (["p", "div", "section", "h1", "h2", "h3", "h4"].includes(tag)) return text + "\n";
    return text;
  }
  function toMrkdwn(node) {
    // Do not collapse whitespace globally: doing so corrupts fenced code blocks.
    return render(node).trim();
  }
  function formatThread(messages, options = {}) {
    const body = messages.map((message) => {
      const author = (message.author || message.user || "Unknown author").replace(/[\r\n]+/g, " ").trim();
      return `*${author}*\n${message.text}`;
    }).join("\n\n\n");
    const template = typeof options.template === "string" ? options.template : "";
    if (!template.trim()) return body;
    // Callback replacement preserves literal $&, $`, and $' in message content.
    if (template.includes("%body%")) return template.replaceAll("%body%", () => body);
    // Preserve the thread even if a template was entered without the placeholder.
    const separator = /\n\r?\n$/.test(template) ? "" : /\n$/.test(template) ? "\n" : "\n\n";
    return template + separator + body;
  }
  const api = { safeURL, markdownLink, render, toMrkdwn, formatThread };
  global.SlackMrkdwn = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
