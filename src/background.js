// src/background.js
// Deliberately minimal. This extension does not route data, tokens, or queries
// through the background service worker — every API call is made directly from
// the app tab to your Salesforce instance. The service worker here only handles
// first-run onboarding, since MV3 service workers are ephemeral and unsuitable
// for holding any in-memory secret state.

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/app/app.html#/onboarding") });
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "openDevToolkit") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/app/app.html#/query") });
  }
});
