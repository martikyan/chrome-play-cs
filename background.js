function isGameUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) &&
      ['play-cs.com', 'cs-online.club'].some((host) =>
        url.hostname === host || url.hostname.endsWith(`.${host}`)
      );
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.command === 'set_tab_muted') {
    if (!Number.isInteger(sender.tab?.id) || sender.tab.id < 0) {
      sendResponse({ ok: false, error: 'No tab ID available' });
      return;
    }

    if (!isGameUrl(sender.url)) {
      sendResponse({ ok: false, error: 'Tab audio control is limited to game pages' });
      return;
    }

    if (typeof request.muted !== 'boolean') {
      sendResponse({ ok: false, error: 'Invalid mute state' });
      return;
    }

    // Read the live tab rather than relying on a frame's cached mute state or
    // the tab snapshot supplied with the message.
    chrome.tabs.get(sender.tab.id, (tab) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }

      // Embedded game frames must never control unrelated top-level pages.
      if (!isGameUrl(tab.url) || (tab.pendingUrl && !isGameUrl(tab.pendingUrl))) {
        sendResponse({ ok: false, error: 'Tab audio control is limited to game pages' });
        return;
      }

      if (tab.mutedInfo?.muted === request.muted) {
        sendResponse({ ok: true });
        return;
      }

      chrome.tabs.update(sender.tab.id, { muted: request.muted }, () => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ ok: true });
        }
      });
    });

    return true; // Keep the message channel open for the async response
  }
});
