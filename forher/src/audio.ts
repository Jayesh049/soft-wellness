// Soft background music with no big play button: it starts on her very first
// interaction (tap / scroll / key) so it feels automatic, then gently fades in.
// A tiny ♪ in the corner lets her pause/resume.
export interface AudioCtl {
  toggle: () => void;
  onChange: (fn: (playing: boolean) => void) => void;
  isPlaying: () => boolean;
}

export function setupAudio(file: string): AudioCtl {
  const audio = new Audio(file);
  audio.loop = true;
  audio.preload = "auto";
  audio.volume = 0;

  const TARGET = 0.55;
  let playing = false;
  let available = true;
  const listeners: ((p: boolean) => void)[] = [];
  const emit = () => listeners.forEach((l) => l(playing));

  audio.addEventListener("error", () => { available = false; });

  let fadeTimer: number | null = null;
  function fadeTo(target: number) {
    if (fadeTimer) clearInterval(fadeTimer);
    fadeTimer = window.setInterval(() => {
      const step = 0.04;
      if (Math.abs(audio.volume - target) <= step) {
        audio.volume = target;
        if (fadeTimer) clearInterval(fadeTimer);
        if (target === 0) audio.pause();
      } else {
        audio.volume = Math.max(0, Math.min(1, audio.volume + (target > audio.volume ? step : -step)));
      }
    }, 40);
  }

  function play() {
    if (!available) return;
    audio.play().then(() => {
      playing = true;
      fadeTo(TARGET);
      emit();
    }).catch(() => {
      /* blocked — wait for the first interaction */
    });
  }

  function pause() {
    playing = false;
    fadeTo(0);
    emit();
  }

  function toggle() {
    playing ? pause() : play();
  }

  // try immediately (works if she already interacted with the origin)…
  play();
  // …otherwise kick off on the first gesture, then stop listening.
  const kick = () => {
    if (!playing) play();
    ["pointerdown", "keydown", "touchstart", "scroll"].forEach((ev) =>
      window.removeEventListener(ev, kick)
    );
  };
  ["pointerdown", "keydown", "touchstart", "scroll"].forEach((ev) =>
    window.addEventListener(ev, kick, { passive: true })
  );

  return {
    toggle,
    onChange: (fn) => { listeners.push(fn); fn(playing); },
    isPlaying: () => playing,
  };
}
