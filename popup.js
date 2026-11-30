"use strict";
const templateInput = document.querySelector("#template");
// This storage belongs to the extension popup, never to the Slack page.
try {
  let template = localStorage.getItem("slack-thread-copy:template");
  if (template === null) {
    const legacyPrefix = localStorage.getItem("slack-thread-copy:prefix");
    template = legacyPrefix ? legacyPrefix.replace(/\n*$/, "") + "\n\n%body%" : "";
    localStorage.setItem("slack-thread-copy:template", template);
  }
  templateInput.value = template;
} catch { /* Collection still works if preference storage is unavailable. */ }
templateInput.addEventListener("input", () => {
  try { localStorage.setItem("slack-thread-copy:template", templateInput.value); } catch {}
});
document.querySelector("#start").addEventListener("click", async () => {
  const button = document.querySelector("#start");
  const status = document.querySelector("#status");
  button.disabled = true;
  status.hidden = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab?.url || "about:blank");
    if (url.protocol !== "https:" || !(url.hostname === "app.slack.com" || url.hostname.endsWith(".slack.com"))) {
      throw new Error("Switch to your Slack tab and open the thread you want to copy.");
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["mrkdwn.js", "thread.js", "content.js"] });
    const response = await chrome.tabs.sendMessage(tab.id, {
      type: "slack-thread-copy:start",
      options: { template: templateInput.value }
    });
    if (!response?.ok) throw new Error(response?.error || "Could not start collecting the thread.");
    window.close();
  } catch (error) {
    status.textContent = error.message;
    status.hidden = false;
    button.disabled = false;
  }
});
