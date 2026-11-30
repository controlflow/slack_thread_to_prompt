(function (global) {
  "use strict";
  const key = "promptTemplate";
  global.SlackPromptSettings = {
    async load({ migrateLegacy = false } = {}) {
      const saved = await chrome.storage.local.get(key);
      if (typeof saved[key] === "string") return saved[key];
      let template = "";
      // Only the extension popup calls this branch; never inspect Slack localStorage.
      if (migrateLegacy) {
        template = localStorage.getItem("slack-thread-copy:template");
        if (template === null) {
          const prefix = localStorage.getItem("slack-thread-copy:prefix");
          template = prefix ? prefix.replace(/\n*$/, "") + "\n\n%body%" : "";
        }
        await chrome.storage.local.set({ [key]: template });
      }
      return template;
    },
    async save(template) { await chrome.storage.local.set({ [key]: template }); }
  };
})(globalThis);
