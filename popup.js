"use strict";
const templateInput = document.querySelector("#template");
let edited = false;
const initialized = SlackPromptSettings.load({ migrateLegacy: true }).then((template) => {
  if (!edited) templateInput.value = template;
}).catch(() => { /* The current input can still be used if storage is unavailable. */ });
let pendingSave = initialized;
templateInput.addEventListener("input", () => {
  edited = true;
  const template = templateInput.value;
  pendingSave = pendingSave.catch(() => {}).then(() => SlackPromptSettings.save(template));
  void pendingSave.catch(() => {});
});
document.querySelector("#start").addEventListener("click", async () => {
  const button = document.querySelector("#start");
  const status = document.querySelector("#status");
  button.disabled = true;
  status.hidden = true;
  try {
    await initialized;
    await pendingSave;
    await SlackPromptSettings.save(templateInput.value);
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = new URL(tab?.url || "about:blank");
    if (url.protocol !== "https:" || !(url.hostname === "app.slack.com" || url.hostname.endsWith(".slack.com"))) {
      throw new Error("Switch to your Slack tab and open the thread you want to copy.");
    }
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["settings.js", "mrkdwn.js", "thread.js", "content.js", "menus.js"] });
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
