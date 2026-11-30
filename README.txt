Slack Thread to Prompt
======================
Version 1.2.3

Install or update
-----------------
Extract the ZIP to a permanent folder. Open chrome://extensions, enable
Developer mode, and use Load unpacked to select the folder with manifest.json.
To update an existing installation, replace its files, click Reload on the
extension card, and reload your Slack tab to replace the injected scripts.

Create a prompt
---------------
1. Open the Slack thread, including the right-hand replies panel.
2. Click the Slack Thread to Prompt extension icon.
3. Optionally enter a Prompt template. Use %body% for the thread contents.
4. Click Create Prompt. The extension collects the root message and replies,
   applies your template, and copies the result automatically when possible.

Example template:

Summarize the following discussion and list the action items:

%body%

Use concise bullet points.

The template is saved automatically on this device and restored next time
you open the extension. Leaving it blank copies only the thread. Every
%body% placeholder is replaced with the collected thread. Text and whitespace
surrounding the placeholder are preserved. If a nonempty template has no
placeholder, the thread is appended after a blank line so it is not lost.
A previously saved prefix is migrated once into a template ending in %body%.
Clearing that template stays cleared on future launches.

Output
------
Messages are ordered from the root message to the newest reply, without
duplicates. There are two blank lines between messages (three newline
characters), one more newline than in version 1.1.0. Every message always
starts with its author's name, with no switch to disable names. Dates, times,
and a source-thread link are not added. Dates and names written inside message
text remain part of that text.

Formatting includes *bold*, _italic_, ~strikethrough~, code, quotes, and lists.
Links and file links use [label](URL). Ampersands, angle brackets, and other
characters from DOM text are copied literally without HTML re-encoding.
Code indentation and internal blank lines are preserved. Mentions retain
Slack IDs when available. Emoji retain Slack's Unicode or :emoji_name: text.
There is no author switch, download feature, or additional popup slogan.
Slack's edit-status labels such as (edited) are excluded. The same words
written by the message author, including in code, remain untouched.

Collection and clipboard
------------------------
Keep the thread open while collecting. The extension scrolls to load replies,
collects virtualized messages, and restores the original scroll position.
Closing the small popup does not stop collection; the page panel remains.
Collection is limited to three minutes. Stop or the panel's close button
cancels collection. An interrupted collection is not copied automatically;
its available messages can be copied manually if the panel remains open.

Use Copy again to repeat copying. If automatic clipboard access is blocked,
click Copy. If that also fails, the preview is selected so you can use Ctrl+C
or Command+C on macOS. There is no file download.

The extension compares the message count with Slack's exact reply count
when available. It no longer warns merely because the URL lacks a root ID.
A known root ID that is actually missing, mismatched counts, unsupported rows,
collapsed messages, timeouts, or thread changes can still produce warnings.
Known See more buttons are expanded automatically. Files are included as
available names and links; their contents are not downloaded or transcribed.
Deleted or inaccessible messages cannot be recovered. Some interactive
blocks may not have a complete text equivalent. Slack DOM changes can require
updates to thread.js; review the preview when its interface changes.

Privacy and permissions
-----------------------
The code runs locally with no servers, analytics, or external libraries.
It does not read Slack tokens, cookies, Slack localStorage, or the clipboard,
call Slack APIs, or send messages. Slack may load more messages as it scrolls.
Only the prompt template is saved in the extension popup's own local storage.
Thread contents remain in memory and in the clipboard after copying.

Permissions are unchanged:
- activeTab: temporary access to the tab where the extension is invoked.
- scripting: inject the local collector and preview panel.
- clipboardWrite: copy the generated prompt automatically or manually.

Development checks
------------------
With Node.js 22+ and installed Chrome, Chromium, or Edge:
  node tests/run-browser.cjs
No npm packages are required. Set CHROME_PATH for a custom browser location.
Tests use an isolated temporary browser profile and cover plain text and link
formatting, entities, templates, message spacing, clipboard fallback, saved
template persistence and migration, virtual scrolling, sidebar detection,
reply counts, cancellation, navigation, timeouts, and message expansion.
