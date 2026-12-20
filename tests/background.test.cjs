const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function sendGameRequest(options = {}) {
  const gameUrl = 'https://game.play-cs.com/';
  const {
    enabled = true, frameUrl = gameUrl, tabUrl = gameUrl, pendingUrl,
    tabId = 7, frameId = 2, documentId, error, volume, readOnly, requestStopSound,
  } = options;
  let listener;
  let response;
  const injections = [];
  const commands = [];
  const chrome = {
    runtime: {
      onMessage: { addListener(callback) { listener = callback; } },
      lastError: error,
    },
    tabs: {
      get(id, callback) { callback({ url: tabUrl, pendingUrl }); },
      onActivated: { addListener() {} },
    },
    scripting: {
      insertCSS(injection, callback) { injections.push({ method: 'insert', ...injection }); callback(); },
      removeCSS(injection, callback) { injections.push({ method: 'remove', ...injection }); callback(); },
      executeScript(injection, callback) {
        injections.push(injection);
        callback([{ result: injection.func(...injection.args) }]);
      },
    },
  };
  runInNewContext(readFileSync(require.resolve('../background.js'), 'utf8'), {
    chrome, URL,
    Module: { pfnClientCmd(command) { commands.push(command); } },
    CS_ENV: { my_cvars: { volume: '0.6' } },
  });
  const request = requestStopSound ? { command: 'stop_game_sound' } : volume === undefined
    ? { command: 'set_display_filter', enabled }
    : { command: 'set_game_volume', volume, readOnly };
  listener(
    request,
    { url: frameUrl, tab: { id: tabId }, frameId, documentId },
    value => { response = value; },
  );
  return { injections, response, commands };
}

test('display filters target the game document or its frame', () => {
  const enabled = sendGameRequest({ documentId: 'game-document' });
  assert.equal(enabled.response.ok, true);
  assert.equal(enabled.injections[0].method, 'insert');
  assert.equal(enabled.injections[0].target.tabId, 7);
  assert.deepEqual([...enabled.injections[0].target.documentIds], ['game-document']);

  const disabled = sendGameRequest({ enabled: false });
  assert.equal(disabled.response.ok, true);
  assert.equal(disabled.injections[0].method, 'remove');
  assert.deepEqual([...disabled.injections[0].target.frameIds], [2]);
});

test('stopsound calls the engine in the requesting game document', () => {
  const result = sendGameRequest({ requestStopSound: true, documentId: 'game' });
  assert.deepEqual(result.commands, ['stopsound']);
  assert.equal(result.injections[0].world, 'MAIN');
  assert.deepEqual([...result.injections[0].target.documentIds], ['game']);
  assert.equal(result.response.applied, true);

  const rejected = sendGameRequest({ requestStopSound: true, frameUrl: 'https://example.com/' });
  assert.deepEqual(rejected.commands, []);
  assert.equal(rejected.response.ok, false);
});

test('display filters reject unrelated frames, tabs, and pending navigations', () => {
  for (const options of [
    { frameUrl: 'https://notplay-cs.com/' },
    { tabUrl: 'https://example.com/' },
    { pendingUrl: 'https://play-cs.com.example.com/' },
    { tabId: -1 },
    { frameId: '2' },
    { enabled: 'true' },
  ]) {
    const { injections, response } = sendGameRequest(options);
    assert.deepEqual(injections, []);
    assert.equal(response.ok, false);
  }
});

test('display filters report browser errors', () => {
  const { injections, response } = sendGameRequest({ error: { message: 'Tab closed' } });
  assert.deepEqual(injections, []);
  assert.equal(response.ok, false);
  assert.equal(response.error, 'Tab closed');
});

test('volume commands target the requesting game document and return its configured volume', () => {
  const result = sendGameRequest({ volume: 0.1, documentId: 'game' });
  assert.deepEqual(result.commands, ['volume 0.1']);
  assert.equal(result.injections[0].world, 'MAIN');
  assert.deepEqual([...result.injections[0].target.documentIds], ['game']);
  assert.equal(result.response.configuredVolume, 0.6);
  assert.equal(result.response.applied, true);

  const read = sendGameRequest({ volume: 0.1, readOnly: true });
  assert.deepEqual(read.commands, []);
  assert.equal(read.response.configuredVolume, 0.6);
  assert.equal(read.response.applied, false);

  for (const options of [{ volume: '0.1' }, { volume: 2 }, { volume: 0.1, tabUrl: 'https://example.com/' }]) {
    const rejected = sendGameRequest(options);
    assert.deepEqual(rejected.injections, []);
    assert.equal(rejected.response.ok, false);
  }
});
