// BlockVision 2.0 - Chrome & Edge Extension Background Service Worker
// Creates right-click context menu on images to instantly audit authenticity

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "blockvision_verify_image",
    title: "Verify Authenticity with BlockVision",
    contexts: ["image"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "blockvision_verify_image" && info.srcUrl) {
    const targetUrl = `https://blockvision-nu.vercel.app/verify?imgUrl=${encodeURIComponent(info.srcUrl)}`;
    chrome.tabs.create({ url: targetUrl });
  }
});
