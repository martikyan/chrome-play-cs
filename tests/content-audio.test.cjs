const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function audioFrame() {
  const requests = [];
  const frame = {
    gameTabMuted: false,
    tabMuteRequestInFlight: false,
    muteContextInvalidated: false,
    gameTabMuteInterval: 1,
    gameAudioAvailableSince: 0,
    notPlayingSince: 0,
    soundLowerTimer: null,
    muteTabWhenNotPlaying: true,
    GAME_AUDIO_READY_DELAY_MS: 1000,
    SOUND_LOWER_DELAY_MS: 2000,
    Date: { now: () => 10000 },
    console: { log() {}, error() {}, warn() {} },
    clearInterval() {},
    clearTimeout() {},
    setTimeout() {},
    isGameAvailable: () => true,
    isPlaying: () => false,
    updateCrosshairVisibility() {},
    chrome: {
      runtime: {
        sendMessage(request, callback) {
          requests.push(request.muted);
          callback({ ok: true });
        },
      },
    },
  };
  const source = readFileSync(require.resolve('../content.js'), 'utf8');
  runInNewContext(source.slice(source.indexOf('function updateGameTabMuteState()'), source.indexOf('gameTabMuteInterval = setInterval')), frame);
  return { frame, requests };
}

test('a cached mute does not prevent reconciling the real tab state', async () => {
  const { frame, requests } = audioFrame();
  await frame.setGameTabMuted(true);
  await frame.setGameTabMuted(true);
  assert.deepEqual(requests, [true, true]);
});

test('frames without a game leave tab audio alone unless releasing their own mute', async () => {
  const { frame, requests } = audioFrame();
  frame.isGameAvailable = () => false;
  frame.updateGameTabMuteState();
  assert.deepEqual(requests, []);
  await frame.setGameTabMuted(true);
  frame.updateGameTabMuteState();
  assert.deepEqual(requests, [true, false]);
});

test('dead players mute after the delay and living players unmute', async () => {
  const { frame, requests } = audioFrame();
  frame.updateGameTabMuteState();
  await Promise.resolve();
  frame.isPlaying = () => true;
  frame.updateGameTabMuteState();
  assert.deepEqual(requests, [true, false]);
});

test('failed requests clear the in-flight flag and can be retried', async () => {
  const { frame, requests } = audioFrame();
  frame.chrome.runtime.lastError = { message: 'Temporary error' };
  await frame.setGameTabMuted(true);
  assert.equal(frame.tabMuteRequestInFlight, false);
  assert.equal(frame.gameTabMuted, false);
  delete frame.chrome.runtime.lastError;
  await frame.setGameTabMuted(true);
  assert.equal(frame.gameTabMuted, true);
  assert.deepEqual(requests, [true, true]);
});

test('invalidated extension contexts stop polling and warn only once', async () => {
  const { frame } = audioFrame();
  const clearedIntervals = [];
  const clearedTimeouts = [];
  const warnings = [];
  let attempts = 0;
  frame.soundLowerTimer = 2;
  frame.clearInterval = (timer) => clearedIntervals.push(timer);
  frame.clearTimeout = (timer) => clearedTimeouts.push(timer);
  frame.console.warn = (message) => warnings.push(message);
  frame.chrome.runtime.sendMessage = () => {
    attempts++;
    throw new Error('Extension context invalidated.');
  };
  await frame.setGameTabMuted(true);
  await frame.setGameTabMuted(true);
  frame.updateGameTabMuteState();
  assert.equal(attempts, 1);
  assert.equal(frame.tabMuteRequestInFlight, false);
  assert.equal(frame.muteContextInvalidated, true);
  assert.deepEqual(clearedIntervals, [1]);
  assert.deepEqual(clearedTimeouts, [2]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Refresh this game tab/);
});
