// Talks to the native host on the popup's behalf. Requests run here rather than in the
// popup so a fill or copy still finishes if the popup closes mid-request.
//
// The GPG passphrase is asked for in the popup, never by gpg. Once entered, it's kept in
// chrome.storage.session (memory only, never on disk, gone when the browser quits) for as
// long as the user chose, and handed to the host whenever gpg-agent has forgotten it.

const HOST = "com.passr.host";
const NEEDS_KEY = new Set(["show", "copy", "unlock"]);

// connectNative (unlike sendNativeMessage) keeps the service worker alive for as long
// as the host runs.
function native(msg) {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connectNative(HOST);
    let done = false;
    port.onMessage.addListener(res => {
      done = true;
      port.disconnect();
      if (res?.error) reject(Object.assign(new Error(res.error), { locked: !!res.locked }));
      else resolve(res);
    });
    port.onDisconnect.addListener(() => {
      if (done) return;
      const m = chrome.runtime.lastError?.message || "passr helper exited unexpectedly";
      reject(new Error(/not found|forbidden/i.test(m)
        ? "passr helper not installed. See github.com/wes/passr-chrome#install"
        : m));
    });
    port.postMessage(msg);
  });
}

// `passphrase` holds the secret. `rememberedUntil` (a timestamp, or null for "until the
// browser quits") is what the popup reads, so it never has to touch the secret.
async function remembered() {
  const { passphrase } = await chrome.storage.session.get("passphrase");
  if (!passphrase) return null;
  if (passphrase.until !== null && Date.now() >= passphrase.until) {
    await forget();
    return null;
  }
  return passphrase.value;
}

async function remember(value, minutes) {
  const until = minutes > 0 ? Date.now() + minutes * 60_000 : null;
  await chrome.storage.session.set({ passphrase: { value, until }, rememberedUntil: until });
  await chrome.alarms.clear("forget");
  if (until !== null) chrome.alarms.create("forget", { when: until });
}

async function forget() {
  await chrome.storage.session.remove(["passphrase", "rememberedUntil"]);
  await chrome.alarms.clear("forget");
}

chrome.alarms.onAlarm.addListener(a => { if (a.name === "forget") forget(); });

// Hands the host the remembered passphrase, if any, so gpg-agent never has to ask.
async function host(msg) {
  if (NEEDS_KEY.has(msg.cmd) && !msg.passphrase) {
    const passphrase = await remembered();
    if (passphrase) msg = { ...msg, passphrase };
  }
  return native(msg);
}

async function unlock({ passphrase, entry, remember: minutes }) {
  const res = await host({ cmd: "unlock", passphrase, entry });
  if (passphrase) await remember(passphrase, minutes);
  return res;
}

async function lock() {
  await forget();
  return native({ cmd: "lock" });
}

async function fill(entry, tabId) {
  const creds = await host({ cmd: "show", entry });
  const args = [creds.username, creds.password];
  let results;
  try {
    results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: fillCreds, args });
  } catch {
    results = await chrome.scripting.executeScript({ target: { tabId }, func: fillCreds, args });
  }
  const filled = results.some(r => r.result);
  if (!filled) throw new Error("No login fields found on this page. Use ⌘C to copy instead.");
  return { filled };
}

// Runs inside the page. Must be self-contained.
function fillCreds(username, password) {
  const usable = el => !el.disabled && !el.readOnly && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== "hidden";
  const isUserType = el => ["text", "email", "tel"].includes(el.type);
  const set = (el, v) => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const inputs = [...document.querySelectorAll("input")].filter(usable);
  const pw = inputs.find(i => i.type === "password");
  let user = null;
  if (pw) {
    for (let i = inputs.indexOf(pw) - 1; i >= 0; i--) {
      if (isUserType(inputs[i])) { user = inputs[i]; break; }
    }
  } else {
    const hint = /user|email|login|account|identifier|name/i;
    const texts = inputs.filter(isUserType);
    user = texts.find(i => hint.test(i.name + i.id + i.autocomplete + i.placeholder + (i.getAttribute("aria-label") || "")))
      || (texts.includes(document.activeElement) ? document.activeElement : null);
  }
  let filled = false;
  if (user && username) { set(user, username); filled = true; }
  if (pw && password) { set(pw, password); filled = true; }
  return filled;
}

// If the popup is gone by the time a request fails, flag it on the toolbar icon; the
// popup shows the message next time it opens.
async function flagError(message) {
  await chrome.storage.session.set({ lastError: message });
  chrome.action.setBadgeBackgroundColor({ color: "#d33" });
  chrome.action.setBadgeText({ text: "!" });
}

const HANDLERS = { fill: m => fill(m.entry, m.tabId), unlock, lock };
const QUIET = new Set(["list", "unlock", "lock"]); // the popup is waiting on these

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const run = HANDLERS[msg.cmd]?.(msg) ?? host(msg);
  run.then(reply, e => {
    if (!e.locked && !QUIET.has(msg.cmd)) flagError(e.message);
    reply({ error: e.message, locked: e.locked });
  });
  return true;
});
