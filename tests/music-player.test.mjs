import test from "node:test";
import assert from "node:assert/strict";
import { createMusicPlayer } from "../scripts/ui/music-player.js";

function fixture(t) {
  const contexts = [], sources = [], states = [], loads = [];
  const previous = { AudioContext: globalThis.AudioContext, fetch: globalThis.fetch };
  t.after(() => {
    if (previous.AudioContext) globalThis.AudioContext = previous.AudioContext;
    else delete globalThis.AudioContext;
    globalThis.fetch = previous.fetch;
  });
  globalThis.fetch = async (url, { signal }) => {
    loads.push({ url, signal });
    return { ok: true, arrayBuffer: async () => url.pathname };
  };
  globalThis.AudioContext = class {
    currentTime = 0;
    constructor() { contexts.push(this); }
    async resume() { this.running = true; }
    async suspend() { this.running = false; }
    async decodeAudioData(path) { return { path, duration: 70 }; }
    createGain() {
      return {
        connect() {}, disconnect() {},
        gain: { cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} },
      };
    }
    createBufferSource() {
      return {
        connect() {}, disconnect() {},
        start(time, offset) { this.offset = offset; sources.push(this); },
        stop() { this.onended(); },
      };
    }
  };
  const player = createMusicPlayer(state => states.push(state));
  return { player, contexts, sources, states, loads };
}

test("music is opt-in and resumes within the current loop without refetching", async t => {
  const { player, contexts, sources, states, loads } = fixture(t);
  player.setVolume(50);
  assert.equal(contexts.length, 0);
  await player.play("sakura");
  assert.equal(sources[0].loop, true);
  contexts[0].currentTime = 143;
  player.pause();
  assert.equal(contexts[0].running, false);
  await player.play("sakura");
  assert.equal(sources[1].offset, 3);
  assert.equal(loads.length, 1);
  await player.play("ink");
  assert.equal(sources[2].offset, 0);
  assert.deepEqual(states, ["loading", "playing", "paused", "loading", "playing", "loading", "playing"]);
});

test("a superseded decode cannot replace the chosen track or resume after pause", async t => {
  const { player, contexts, sources, states, loads } = fixture(t);
  await player.play("paper");
  const decode = contexts[0].decodeAudioData;
  for (const action of ["switch", "pause"]) {
    const pending = Promise.withResolvers();
    const started = Promise.withResolvers();
    contexts[0].decodeAudioData = () => { started.resolve(); return pending.promise; };
    const old = player.play("bamboo");
    await started.promise;
    const previous = loads.at(-1);
    contexts[0].decodeAudioData = decode;
    if (action === "switch") await player.play("amber");
    else player.pause();
    assert.equal(previous.signal.aborted, true);
    pending.resolve({ duration: 70 });
    await old;
    assert.equal(sources.length, 2);
    assert.match(sources[1].buffer.path, /assets\/music\/amber\.mp3$/);
    assert.equal(states.at(-1), action === "switch" ? "playing" : "paused");
  }
});

test("an unavailable track can be retried", async t => {
  const { player, contexts, states, sources } = fixture(t);
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false });
  await player.play("midnight");
  assert.equal(states.at(-1), "error");
  assert.equal(contexts[0].running, false);
  globalThis.fetch = fetch;
  await player.play("midnight");
  assert.equal(states.at(-1), "playing");
  assert.equal(sources.length, 1);
});
