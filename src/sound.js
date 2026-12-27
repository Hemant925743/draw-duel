// Small synthesised sound effects, so no audio files are needed.
export function createSound() {
  let audio = null, muted = false;

  function noise(duration, from, to, volume) {
    const buffer = audio.createBuffer(1, audio.sampleRate * duration, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), gain = audio.createGain();
    source.buffer = buffer;
    filter.frequency.setValueAtTime(from, audio.currentTime);
    filter.frequency.exponentialRampToValueAtTime(to, audio.currentTime + duration);
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  }

  function tone(frequency, delay, duration) {
    const osc = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + delay;
    osc.type = 'triangle';
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.25, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + duration);
  }

  const SOUNDS = {
    throw: () => noise(0.35, 500, 2500, 0.2),
    hit: () => noise(0.25, 700, 60, 0.9),
    thud: () => noise(0.18, 250, 50, 0.5),
    boom: () => noise(1.1, 1800, 40, 1),
    crack: () => noise(0.4, 4000, 300, 0.6),
    win: () => [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.14, 0.5)),
  };

  return {
    unlock() { // browsers only allow audio after a tap or click
      audio ??= new AudioContext();
      audio.resume();
    },
    play(name) { if (audio && !muted) SOUNDS[name](); },
    toggle() { muted = !muted; return muted; },
  };
}
