const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../content.js'), 'utf8');
const settingsSource = readFileSync(require.resolve('../settings.js'), 'utf8');

function gameFrame(settings = {}) {
  const submitted = [];
  const form = new EventTarget();
  const input = { form, value: '' };
  form.addEventListener('submit', event => {
    submitted.push(input.value);
    event.preventDefault();
  });

  let now = 10000;
  const frame = {
    startupCommandText: '',
    pendingStartupCommands: null,
    deadGameVolume: 10,
    killSound: { volume: 1 },
    gameAudioAvailableSince: null,
    notPlayingSince: null,
    appliedDeadVolume: null,
    normalGameVolume: null,
    gameVolumePending: false,
    retryGameVolumeAfter: 0,
    GAME_AUDIO_READY_DELAY_MS: 1000,
    SOUND_LOWER_DELAY_MS: 2000,
    DEFAULT_PLAYING_GAME_VOLUME: 0.7,
    Date: { now: () => now },
    document: { querySelector: () => input, activeElement: null },
    chrome: { runtime: { async sendMessage() { return { applied: false }; } } },
    Event,
    isGameAvailable: () => true,
    isPlaying: () => true,
    updateCrosshairVisibility() {},
    applyBindings() {},
    applyPointerStyle() {},
    applyDisplayFilters() {},
    ...settings,
  };
  runInNewContext(source.slice(source.indexOf('function applySettings('), source.indexOf('function createCenterPointer(')), frame);
  runInNewContext(source.slice(source.indexOf('function updateGameState()'), source.indexOf('const gameStateInterval')), frame);

  function updateAfter(milliseconds) {
    now += milliseconds;
    frame.updateGameState();
  }

  return { frame, input, form, submitted, updateAfter };
}

test('startup commands wait for a ready game and idle chat, then run once in order', () => {
  const { frame, input, submitted, updateAfter } = gameFrame({
    startupCommandText: '; echo ready; bind f8 "say hi; +duck"; ;cl_showfps 1',
    isGameAvailable: () => false,
  });
  updateAfter(0);
  frame.isGameAvailable = () => true;
  updateAfter(0);
  updateAfter(999);
  assert.deepEqual(submitted, []);

  input.value = 'draft';
  updateAfter(1);
  assert.equal(input.value, 'draft');
  input.value = '';
  frame.document.activeElement = input;
  updateAfter(250);
  assert.deepEqual(submitted, []);

  frame.document.activeElement = null;
  updateAfter(250);
  frame.startupCommandText = 'volume 0.7';
  updateAfter(250);
  assert.deepEqual(submitted, [';echo ready', ';bind f8 "say hi; +duck"', ';cl_showfps 1']);
  assert.equal(input.value, '');
});

test('startup resumes at the next command if the game replaces the chat form', () => {
  const { frame, input, form, submitted, updateAfter } = gameFrame({
    startupCommandText: 'echo ready; cl_showfps 1',
  });
  form.addEventListener('submit', () => { input.form = null; }, { once: true });
  updateAfter(0);
  updateAfter(1000);
  assert.deepEqual(submitted, [';echo ready']);
  input.form = form;
  updateAfter(250);
  assert.deepEqual(submitted, [';echo ready', ';cl_showfps 1']);
});

const flushVolume = () => new Promise(resolve => setImmediate(resolve));

test('death and respawn send volume through game chat even when the engine API is available', async () => {
  const requests = [];
  const { frame, submitted, updateAfter } = gameFrame({
    chrome: { runtime: { async sendMessage(request) {
      requests.push(request.readOnly);
      return { applied: true, configuredVolume: 0.6 };
    } } },
  });
  updateAfter(0);
  updateAfter(1000);
  frame.isGameAvailable = () => false;
  updateAfter(250);
  updateAfter(1999);
  assert.deepEqual(requests, []);

  updateAfter(1);
  await flushVolume();
  frame.deadGameVolume = 23;
  updateAfter(0);
  await flushVolume();
  frame.isGameAvailable = () => true;
  updateAfter(250);
  await flushVolume();
  updateAfter(250);
  assert.deepEqual(requests, [true]);
  assert.deepEqual(submitted, [';volume 0.1', ';volume 0.23', ';volume 0.6']);
});

test('failed delivery retries when chat is idle and restores the default volume if needed', async () => {
  const { frame, input, submitted, updateAfter } = gameFrame({
    deadGameVolume: 0,
    isPlaying: () => false,
  });
  updateAfter(0);
  updateAfter(1000);
  frame.document.activeElement = input;
  updateAfter(2000);
  await flushVolume();
  assert.deepEqual(submitted, []);
  frame.document.activeElement = null;
  updateAfter(1000);
  await flushVolume();
  frame.isPlaying = () => true;
  updateAfter(0);
  await flushVolume();
  updateAfter(250);
  assert.deepEqual(submitted, [';volume 0', ';volume 0.7']);
});

test('death volume ignores the old checkbox and the kill sound uses its own volume', async () => {
  const { mergeSettings } = runInNewContext(settingsSource + '\n({ mergeSettings })');
  const defaults = mergeSettings();
  assert.equal(defaults.startupCommands, '');
  assert.equal(defaults.deadGameVolume, 10);
  assert.equal(defaults.killSoundVolume, 100);
  const settings = mergeSettings({
    adjustGameVolumeWhenNotPlaying: false,
    startupCommands: 'echo ready',
    deadGameVolume: -10,
    killSoundVolume: 32,
  });
  assert.equal(settings.deadGameVolume, 0);

  const { frame, submitted, updateAfter } = gameFrame();
  frame.applySettings(settings);
  updateAfter(1000);
  assert.equal(frame.killSound.volume, 0.32);
  frame.isPlaying = () => false;
  updateAfter(0);
  updateAfter(2000);
  await flushVolume();
  assert.deepEqual(submitted, [';echo ready', ';volume 0']);
});
