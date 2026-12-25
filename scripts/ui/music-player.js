// Keep a single decoded track. Web Audio loops the entire decoded buffer
// without a timer (including when the writer switches to a different tab).
export function createMusicPlayer(onState) {
  let context, master, buffer, active, request;
  let fading = 0;
  let track = null;
  let offset = 0;
  let level = 0.3;

  function setVolume(percent) {
    level = percent / 100;
    if (master) master.gain.setTargetAtTime(level, context.currentTime, 0.015);
  }

  function suspendIfIdle() {
    if (context && !active && !request && !fading) context.suspend().catch(() => {});
  }

  function stopSource() {
    request?.abort();
    request = null;
    if (!active) return;
    const { source, fade, start } = active;
    active = null;
    const now = context.currentTime;
    offset = (now - start) % buffer.duration;
    const gain = fade.gain.value;
    fade.gain.cancelScheduledValues(now);
    fade.gain.setValueAtTime(gain, now);
    fade.gain.linearRampToValueAtTime(0, now + 0.12);
    fading++;
    source.stop(now + 0.12);
  }

  function pause() {
    stopSource();
    suspendIfIdle();
    onState("paused");
  }

  async function play(id) {
    stopSource();
    if (track !== id) {
      track = id;
      offset = 0;
      buffer = null;
    }
    const controller = new AbortController();
    const { signal } = controller;
    request = controller;
    onState("loading");
    try {
      // Create and resume in the user gesture, before any network await.
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        master.gain.value = level;
        master.connect(context.destination);
      }
      await context.resume();
      if (signal.aborted) return;
      if (!buffer) {
        const url = new URL("../../assets/music/" + id + ".mp3", import.meta.url);
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error("Music unavailable");
        const bytes = await response.arrayBuffer();
        if (signal.aborted) return;
        const decoded = await context.decodeAudioData(bytes);
        // Decoding cannot be cancelled. Never start an obsolete request.
        if (signal.aborted) return;
        buffer = decoded;
      }
      const source = context.createBufferSource();
      const fade = context.createGain();
      const now = context.currentTime;
      source.buffer = buffer;
      source.loop = true;
      source.connect(fade);
      fade.connect(master);
      fade.gain.setValueAtTime(0, now);
      fade.gain.linearRampToValueAtTime(1, now + 0.28);
      source.onended = () => {
        source.disconnect();
        fade.disconnect();
        fading--;
        suspendIfIdle();
      };
      source.start(now, offset);
      active = { source, fade, start: now - offset };
      request = null;
      onState("playing");
    } catch {
      if (signal.aborted) return;
      request = null;
      suspendIfIdle();
      onState("error");
    }
  }

  return { play, pause, setVolume };
}
