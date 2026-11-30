# passr privacy policy

_Last updated: November 30, 2026_

passr is a browser front end for [`pass`](https://www.passwordstore.org/). It runs entirely on your computer.

- **passr collects nothing.** No analytics, telemetry, crash reports or accounts.
- **passr makes no network requests.** The extension and its helper never contact any server, including ours.
- **Your passwords stay local.** Entries are decrypted on your machine by your own `gpg`, through a helper the browser runs via Chrome's native messaging. A decrypted value is used for exactly one of these:
  - filled into the page you're on, when you press Enter,
  - put on your clipboard, when you ask to copy it (it's cleared after 45 seconds).

  Decrypted values are never stored anywhere.
- **What is stored:** all of this lives in the browser's in-memory session storage, which is never written to disk and is gone when the browser closes:
  - the list of entry *names* (not their contents), so the popup opens instantly;
  - your GPG passphrase, if you unlock in the popup, for as long as you choose under "Remember for" (15 minutes to the whole browser session). passr passes it only to your local `gpg`, and forgets it when that time runs out, when you lock (⌘L), or when the browser quits.

  passr also saves your "Remember for" choice (just the duration) in the browser's local settings.
- **Page access:** passr reads or changes a page only when you trigger a fill, and then only to find the login fields and fill them. It uses Chrome's `activeTab` permission, so it has no standing access to any site.

The source code is public: https://github.com/wes/passr-chrome

Questions: open an issue at https://github.com/wes/passr-chrome/issues
