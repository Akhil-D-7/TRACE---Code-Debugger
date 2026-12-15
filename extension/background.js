/* global chrome */

// The popup does the capture and import work. This worker only exists so the
// extension has a stable background context and can open TRACE tabs on request.
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get({ traceBase: 'http://127.0.0.1:7331' }, (value) => {
    if (!value.traceBase) {
      chrome.storage.local.set({ traceBase: 'http://127.0.0.1:7331' });
    }
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'TRACE_OPEN' && message.url) {
    chrome.tabs.create({ url: message.url }, () => sendResponse({ ok: true }));
    return true;
  }
  return undefined;
});
