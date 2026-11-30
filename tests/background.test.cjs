const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function sendMute(options) {
  const { tabUrl, frameUrl, muted, id, error, currentUrl, pendingUrl, actualMuted } = {
    frameUrl: 'https://game.play-cs.com/', muted: true, id: 7, ...options,
  };
  let listener;
  let response;
  const updates = [];
  const chrome = {
    runtime: {
      onMessage: { addListener(callback) { listener = callback; } },
      lastError: error,
    },
    tabs: {
      get(tabId, callback) {
        callback({ url: currentUrl === undefined ? tabUrl : currentUrl, pendingUrl, mutedInfo: { muted: actualMuted } });
      },
      update(tabId, properties, callback) {
        updates.push({ tabId, muted: properties.muted });
        callback();
      },
    },
  };
  runInNewContext(readFileSync(require.resolve('../background.js'), 'utf8'), { chrome, URL });
  listener({ command: 'set_tab_muted', muted }, { url: frameUrl, tab: { id, url: tabUrl } }, (value) => {
    response = value;
  });
  return { updates, response };
}

test('embedded game frames cannot change unrelated tabs, including unmuting them', () => {
  for (const muted of [true, false]) {
    const result = sendMute({ tabUrl: 'https://example.com/', muted });
    assert.deepEqual(result.updates, []);
    assert.equal(result.response.ok, false);
  }
});

test('game tabs can mute and unmute only their own sender tab', () => {
  for (const tabUrl of ['https://play-cs.com/', 'http://game.play-cs.com/', 'https://cs-online.club/']) {
    for (const muted of [true, false]) {
      const result = sendMute({ tabUrl, frameUrl: tabUrl, muted });
      assert.deepEqual(result.updates, [{ tabId: 7, muted }]);
      assert.equal(result.response.ok, true);
    }
  }
});

test('missing, misleading, and unsupported page URLs cannot control audio', () => {
  for (const url of [undefined, 'invalid', 'https://notplay-cs.com/', 'https://play-cs.com.example.com/', 'file://play-cs.com/']) {
    assert.deepEqual(sendMute({ tabUrl: url }).updates, []);
    assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', frameUrl: url }).updates, []);
  }
});

test('invalid tab IDs and mute values are rejected', () => {
  for (const id of [undefined, -1, '7']) {
    assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', id }).updates, []);
  }
  assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', muted: 'true' }).updates, []);
});

test('browser errors are returned to the content script', () => {
  const result = sendMute({ tabUrl: 'https://play-cs.com/', error: { message: 'Tab closed' } });
  assert.equal(result.response.ok, false);
  assert.equal(result.response.error, 'Tab closed');
});

test('the live tab URL is used when the sender snapshot is missing or stale', () => {
  assert.equal(sendMute({ currentUrl: 'https://play-cs.com/' }).response.ok, true);
  assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', currentUrl: 'https://example.com/' }).updates, []);
  assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', pendingUrl: 'https://example.com/' }).updates, []);
});

test('actual mute state avoids redundant writes and repairs external changes', () => {
  assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', actualMuted: true }).updates, []);
  assert.deepEqual(sendMute({ tabUrl: 'https://play-cs.com/', actualMuted: false }).updates, [{ tabId: 7, muted: true }]);
});
