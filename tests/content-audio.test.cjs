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
    playingGameVolume: 70,
    deadGameVolume: 10,
    currentKillSound: null,
    stopSoundAfterVipMessage: false,
    gameAudioAvailableSince: null,
    notPlayingSince: null,
    appliedGameVolume: null,
    gameVolumePending: false,
    retryGameVolumeAfter: 0,
    GAME_AUDIO_READY_DELAY_MS: 1000,
    SOUND_LOWER_DELAY_MS: 2000,
    Date: { now: () => now },
    document: { querySelector: () => input, activeElement: null },
    chrome: { runtime: { async sendMessage() { return { applied: false }; } } },
    Event,
    console: { log() {} },
    isGameAvailable: () => true,
    isPlaying: () => true,
    updateCrosshairVisibility() {},
    applyBindings() {},
    applyPointerStyle() {},
    applyDisplayFilters() {},
    ...settings,
  };
  runInNewContext(source.slice(source.indexOf('const CHAT_ROW_SELECTOR'), source.indexOf('function createCenterPointer(')), frame);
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
  assert.deepEqual(submitted, [';echo ready', ';bind f8 "say hi; +duck"', ';cl_showfps 1', ';volume 0.7']);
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
  assert.deepEqual(submitted, [';echo ready', ';cl_showfps 1', ';volume 0.7']);
});

const flushVolume = () => new Promise(resolve => setImmediate(resolve));

test('death and respawn send volume through game chat even when the engine API is available', async () => {
  const requests = [];
  const { frame, submitted, updateAfter } = gameFrame({
    playingGameVolume: 40,
    chrome: { runtime: { async sendMessage(request) {
      requests.push(request);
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
  assert.deepEqual(requests, []);
  assert.deepEqual(submitted, [';volume 0.4', ';volume 0.1', ';volume 0.23', ';volume 0.4']);
});

test('failed delivery retries when chat is idle and restores the default volume if needed', async () => {
  const { frame, input, submitted, updateAfter } = gameFrame({
    deadGameVolume: 0,
    isPlaying: () => false,
  });
  updateAfter(0);
  frame.document.activeElement = input;
  updateAfter(1000);
  await flushVolume();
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

test('playing volume updates game and kill sound gain while death volume applies separately', async () => {
  const { mergeSettings } = runInNewContext(settingsSource + '\n({ mergeSettings })');
  const defaults = mergeSettings();
  assert.equal(defaults.startupCommands, '');
  assert.equal(defaults.playingGameVolume, 70);
  assert.equal(defaults.deadGameVolume, 10);
  assert.equal(defaults.killSoundVolume, 100);
  const settings = mergeSettings({
    adjustGameVolumeWhenNotPlaying: false,
    startupCommands: 'echo ready',
    playingGameVolume: 50,
    deadGameVolume: -10,
    killSoundVolume: 32,
  });
  assert.equal(settings.deadGameVolume, 0);

  const { frame, submitted, updateAfter } = gameFrame();
  const sound = { volume: 1 };
  frame.currentKillSound = sound;
  frame.applySettings(settings);
  updateAfter(1000);
  assert.equal(sound.volume, 0.16);
  frame.applySettings({ ...settings, playingGameVolume: 0 });
  assert.equal(sound.volume, 0);
  frame.applySettings(settings);
  frame.isPlaying = () => false;
  updateAfter(0);
  updateAfter(2000);
  await flushVolume();
  assert.deepEqual(submitted, [';echo ready', ';volume 0.5', ';volume 0', ';volume 0.5', ';volume 0']);
});

function killSoundFrame(shouldFailPlayback = () => false) {
  const played = [];
  const errors = [];
  let now = 0;
  let onMutations;
  const deathSelector = '.hud-deaths .hud-death';
  const { frame } = gameFrame({
    playerUsername: 'Player',
    performance: { now: () => now },
    Node: { ELEMENT_NODE: 1 },
    Audio: class {
      constructor(src) {
        this.src = src;
        this.paused = true;
      }
      pause() { this.paused = true; }
      async play() {
        assert.ok(!played.length || played.at(-1).sound.paused);
        assert.equal(this.currentTime, 0);
        played.push({ sound: this, volume: this.volume });
        if (shouldFailPlayback()) throw new Error('Playback failed');
        this.paused = false;
        this.currentTime = 0.1;
      }
    },
    MutationObserver: class {
      constructor(callback) { onMutations = callback; }
      observe() {}
    },
    console: { log() {}, error(message) { errors.push(message); } },
  });
  frame.chrome.runtime.getURL = path => path;
  frame.document.querySelectorAll = () => [];
  runInNewContext(source.slice(source.indexOf('const KILL_SOUND_STREAK_WINDOW_MS'), source.indexOf('function isPlaying()')), frame);
  runInNewContext(source.slice(source.indexOf('async function requestStopSound()')), frame);

  function death(killer = 'PLAYER') {
    return {
      nodeType: 1,
      matches: selector => selector === deathSelector || selector.startsWith(deathSelector + ','),
      querySelector: () => ({ textContent: killer }),
      querySelectorAll: () => [],
    };
  }

  function addKills(at, ...rows) {
    now = at;
    onMutations([{ target: { nodeType: 1, closest: () => null }, addedNodes: rows }]);
  }

  return { frame, played, errors, death, addKills };
}

test('two player kills in one kill-feed update leave the one-semitone clip playing', () => {
  const { mergeSettings } = runInNewContext(settingsSource + '\n({ mergeSettings })');
  const { frame, played, death, addKills } = killSoundFrame();
  frame.applySettings(mergeSettings());

  addKills(0, death(), death());

  const [original, raised] = played.map(({ sound }) => sound);
  assert.deepEqual(played.map(({ sound }) => sound.src), [
    'kill-sounds/nintendo-switch-semitones-0.wav',
    'kill-sounds/nintendo-switch-semitones-1.wav',
  ]);
  assert.equal(original.paused, true);
  assert.equal(raised.paused, false);
});

test('rapid player kills restart the sound up to three semitones higher with a 1000 ms window', async () => {
  const { mergeSettings } = runInNewContext(settingsSource + '\n({ mergeSettings })');
  let failPlayback = false;
  const { frame, played, errors, death, addKills } = killSoundFrame(() => failPlayback);
  const settings = mergeSettings({ playingGameVolume: 50, killSoundVolume: 60 });
  frame.applySettings(settings);
  const firstKill = death();
  addKills(0, firstKill);
  addKills(50, firstKill, death('Someone else'), death());
  addKills(1050, death(), death());
  addKills(2050, death(), death());
  addKills(2700, firstKill, death('Someone else'));
  addKills(3051, death());

  const base = 'kill-sounds/nintendo-switch-semitones-0.wav';
  const highestPitch = 'kill-sounds/nintendo-switch-semitones-3.wav';
  assert.deepEqual(played.map(({ sound }) => sound.src), [
    base, 'kill-sounds/nintendo-switch-semitones-1.wav',
    'kill-sounds/nintendo-switch-semitones-2.wav', highestPitch,
    highestPitch, highestPitch, base,
  ]);
  assert.equal(played[4].sound, played[5].sound);
  assert.ok(played.every(({ volume }) => volume === 0.3));

  addKills(4052, death());
  assert.equal(played.at(-1).sound, played[0].sound);

  frame.applySettings({ ...settings, killSoundVolume: 20, killSoundEnabled: false });
  assert.equal(played.at(-1).sound.volume, 0.1);
  addKills(4100, death());
  assert.equal(played.length, 8);
  frame.applySettings(settings);

  failPlayback = true;
  addKills(4150, death());
  const failedSound = played.at(-1).sound;
  assert.equal(failedSound.src, base);
  await flushVolume();
  assert.deepEqual(errors, ['[CS Macro] Kill sound playback failed:']);
  failPlayback = false;
  addKills(5151, death());
  assert.equal(played.at(-1).sound, failedSound);
});

test('stopsound waits 30 ms once per matching chat message and ignores kill feed entries', () => {
  const engineRequests = [];
  const pendingTimers = [];
  const { mergeSettings } = runInNewContext(settingsSource + '\n({ mergeSettings })');
  const { frame, input, submitted } = gameFrame({
    chrome: { runtime: { async sendMessage(request) { engineRequests.push(request.command); } } },
    Node: { ELEMENT_NODE: 1 },
    STOP_SOUND_CHAT_MESSAGES: new Set(['h', 'haha', 'beback', 'goodbye', 'comeon', 'wow']),
    setTimeout(callback, delay) {
      assert.equal(delay, 30);
      pendingTimers.push(callback);
    },
  });
  frame.applySettings(mergeSettings());
  const deathSelector = '.hud-deaths .hud-death';
  const chatSelector = '.hud-chat-messages .hud-chat-message';
  function hudRow(selector, fields) {
    return {
      nodeType: 1,
      matches: selectors => selectors.split(', ').includes(selector),
      closest(selectors) { return this.matches(selectors) ? this : null; },
      querySelector: field => field in fields ? { textContent: fields[field] } : null,
      querySelectorAll: () => [],
      classList: { toggle() {} },
    };
  }
  const death = (weapon, headshot = false) => hudRow(deathSelector, {
    '.hud-death-weapon': weapon,
    ...(headshot ? { '.hud-death-head': 'D' } : {}),
  });
  const chat = message => hudRow(chatSelector, { '.hud-chat-message-text': message });
  const oldDeath = death('j');
  const oldMessage = chat(':  h\n');
  frame.document.querySelectorAll = selector => selector === deathSelector ? [oldDeath] : [oldMessage];
  let onMutations;
  frame.MutationObserver = class {
    constructor(callback) { onMutations = callback; }
    observe() {}
  };
  const hudAudio = source.slice(source.indexOf('async function requestStopSound()'));
  runInNewContext(hudAudio, frame);

  function addRows(...rows) {
    const wrapper = {
      nodeType: 1,
      matches: () => false,
      closest: () => null,
      querySelectorAll: () => rows,
    };
    onMutations([{ target: wrapper, addedNodes: [wrapper] }]);
  }

  const knifeHeadshot = death('j', true);
  const message = chat(':  h\n');
  addRows(oldDeath, oldMessage, death('r'), knifeHeadshot, death('r', true), death('j'),
    message, chat(': hello'), chat(': H'), chat(': h; extra'), chat(': ;h'));
  addRows(knifeHeadshot, message, chat(': h; \n'));
  assert.deepEqual(submitted, []);
  assert.deepEqual(engineRequests, []);
  for (const callback of pendingTimers.splice(0)) callback();
  assert.deepEqual(submitted, [';stopsound', ';stopsound']);

  for (const text of ['haha;', 'beback;', 'goodbye; ', 'comeon;', 'wow;']) {
    addRows(chat(`: ${text}\n`));
  }
  for (const callback of pendingTimers.splice(0)) callback();
  assert.deepEqual(submitted.slice(2), Array(5).fill(';stopsound'));

  input.value = 'draft';
  addRows(chat(': h'));
  assert.deepEqual(engineRequests, []);
  for (const callback of pendingTimers.splice(0)) callback();
  assert.equal(input.value, 'draft');
  assert.deepEqual(engineRequests, ['stop_game_sound']);

  input.value = '';
  frame.applySettings(mergeSettings({ stopSoundAfterVipMessage: false }));
  const quietMessage = chat(': wow;');
  addRows(quietMessage);
  frame.applySettings(mergeSettings({ stopSoundAfterVipMessage: true }));
  addRows(quietMessage);
  assert.equal(pendingTimers.length, 0);
  assert.equal(submitted.length, 7);
  addRows(chat(': wow;'));
  for (const callback of pendingTimers.splice(0)) callback();
  assert.equal(submitted.length, 8);
});

test('chat denylist filters sender names and stops recognized VIP sounds with the VIP setting off', () => {
  const { mergeSettings } = runInNewContext(settingsSource + '\n({ mergeSettings })');
  const blockedMessages = [];
  const pendingTimers = [];
  const { frame, submitted } = gameFrame({
    Node: { ELEMENT_NODE: 1 },
    STOP_SOUND_CHAT_MESSAGES: new Set(['wow']),
    setTimeout(callback, delay) {
      assert.equal(delay, 30);
      pendingTimers.push(callback);
    },
    console: { log(message) {
      if (message.endsWith("'s message got blocked")) blockedMessages.push(message);
    } },
  });
  const chatSelector = '.hud-chat-messages .hud-chat-message';
  const chatRows = [];
  frame.document.querySelectorAll = selector => selector === chatSelector ? chatRows : [];
  frame.document.createRange = () => ({
    setStart(row) { this.row = row; },
    setEndBefore() {},
    toString() { return this.row.prefix; },
  });

  const chat = (sender, message, prefix = '') => {
    const senderElement = sender === null ? null : { textContent: sender };
    const row = {
      nodeType: 1,
      prefix,
      senderElement,
      hidden: false,
      matches: selectors => selectors.split(', ').includes(chatSelector),
      closest() { return this; },
      querySelector(selector) {
        return selector === '.hud-chat-message-text' ? { textContent: message } : senderElement;
      },
      querySelectorAll: () => [],
      classList: {
        contains: () => row.hidden,
        toggle(name, blocked) {
          assert.equal(name, 'cs-play-blocked-chat');
          row.hidden = blocked;
        },
      },
    };
    return row;
  };

  let onMutations;
  frame.MutationObserver = class {
    constructor(callback) { onMutations = callback; }
    observe() {}
  };
  runInNewContext(source.slice(source.indexOf('async function requestStopSound()')), frame);

  const existing = chat('Super ABCDEF', ': hello');
  chatRows.push(existing);
  const settings = mergeSettings({
    chatDenylist: [' abc ', 'ABC', '', ' [x] ', null],
    stopSoundAfterVipMessage: false,
  });
  assert.deepEqual(Array.from(settings.chatDenylist), ['abc', '[x]']);
  frame.applySettings(settings);
  assert.equal(existing.hidden, true);

  const newMatch = chat(null, ': wow; ', 'aBc player');
  const literalMatch = chat('Noob [X]', ': hello');
  const mentionsMatch = chat('Another player', ': hello abc');
  const notice = chat(null, 'Server notice about ABC');
  const unblockedVip = chat('Another player', ': wow; ');
  const newRows = [newMatch, literalMatch, mentionsMatch, notice, unblockedVip];
  chatRows.push(...newRows);
  onMutations([{ target: { nodeType: 1, closest: () => null }, addedNodes: newRows }]);
  assert.deepEqual(newRows.map(row => row.hidden), [true, true, false, false, false]);
  onMutations([{ target: newMatch, addedNodes: [] }]);
  assert.deepEqual(submitted, []);
  assert.equal(pendingTimers.length, 1);
  pendingTimers[0]();
  assert.deepEqual(submitted, [';stopsound']);
  assert.deepEqual(blockedMessages, [
    "[CS Macro] Super ABCDEF's message got blocked",
    "[CS Macro] aBc player's message got blocked",
    "[CS Macro] Noob [X]'s message got blocked",
  ]);

  existing.senderElement.textContent = 'Another player';
  onMutations([{ target: existing, addedNodes: [] }]);
  assert.equal(existing.hidden, false);

  frame.applySettings(mergeSettings());
  assert.equal(newMatch.hidden, false);
  assert.equal(literalMatch.hidden, false);
});

test('username detection only checks the top-level lobby and game pages reuse the saved name', async () => {
  const usernameKey = 'play-cs-extension-username';
  const usernameSource = source.slice(source.indexOf('function parseUsernameFromTopbarButton('),
    source.indexOf("console.log('CS Macro Extension Loaded')"));

  for (const { url, topLevel, lobby } of [
    { url: 'https://game.play-cs.com/en/de_dust2/27005/ru', topLevel: true, lobby: false },
    { url: 'https://game.play-cs.com/en/de_dust2/27092/de', topLevel: true, lobby: false },
    { url: 'https://play-cs.com/play/27092/de', topLevel: true, lobby: false },
    { url: 'https://game.cs-online.club/', topLevel: true, lobby: false },
    { url: 'https://play-cs.com/en/servers', topLevel: false, lobby: false },
    { url: 'https://play-cs.com/en/servers', topLevel: true, lobby: true },
    { url: 'https://play-cs.com/en/servers/?page=2', topLevel: true, lobby: true },
    { url: 'https://play-cs.com/xx/servers', topLevel: true, lobby: true },
    { url: 'https://play-cs.com/de/servers', topLevel: true, lobby: true },
    { url: 'https://play-cs.com/en/about', topLevel: true, lobby: false },
    { url: 'https://www.cs-online.club/', topLevel: true, lobby: false },
  ]) {
    const window = { location: new URL(url) };
    window.top = topLevel ? window : {};
    let storedUsername = 'Saved player';
    let topbarReady = false;
    let queries = 0;
    let retry;
    const context = {
      window,
      USERNAME_STORAGE_KEY: usernameKey,
      playerUsername: null,
      chrome: { storage: { local: {
        get(key, callback) { callback({ [key]: storedUsername }); },
        set(values) { storedUsername = values[usernameKey]; },
      } } },
      document: { querySelector(selector) {
        assert.equal(selector, '#topbar-user > button');
        queries++;
        return topbarReady ? {
          cloneNode: () => ({ querySelectorAll: () => [], textContent: ' Lobby player ' }),
        } : null;
      } },
      console: { log() {} },
      setInterval(callback) { retry = callback; return 1; },
      clearInterval() { retry = undefined; },
    };
    runInNewContext(usernameSource, context);
    await context.loadStoredUsername();
    context.startLobbyUsernameDetection();
    assert.equal(context.playerUsername, 'Saved player');
    assert.equal(queries, lobby ? 1 : 0, url);
    assert.equal(Boolean(retry), lobby, url);
    if (lobby) {
      topbarReady = true;
      retry();
      assert.equal(storedUsername, 'Lobby player');
      assert.equal(retry, undefined);
    }
  }
});
