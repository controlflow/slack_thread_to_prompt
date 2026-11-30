Slack Thread to Prompt is a local Chrome extension for copying Slack messages and creating prompts from threads.
Load this folder through chrome://extensions using Developer mode and Load unpacked.
After updating, reload the extension and Slack, then open the extension once to migrate your saved template.
Set a prompt template with %body% where the thread should appear; the template is saved automatically.
Use Create Prompt in the extension or the thread's More Actions menu to collect the root message and replies with author names.
Use Copy Raw Message beside Copy Message in a message's Slack menu to copy only its formatted content.
The result is copied automatically, with a manual fallback when clipboard access is blocked.
Run node tests/run-browser.cjs to execute the browser tests.
