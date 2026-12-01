"use client";

import { useEffect, useState } from "react";

const FADE_OUT_MS = 300;
const FADE_IN_MS = 600;
const VOLUME = 0.8;

// One <audio> element for the whole slideshow. Switching songs fades the old
// one out and the new one in. Browsers only allow sound after a tap, so
// unlock() must be called from the "Tap to start" click.
//
// iOS ignores volume changes, so there the switch is a plain cut.
class PreviewPlayer {
  private audio: HTMLAudioElement | null = null;
  private current = "";
  private paused = false;
  private muted = false;
  private fade: number | undefined;

  private el(): HTMLAudioElement {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.loop = true; // previews are 30 s; a long slide just loops
      this.audio.preload = "auto";
      this.audio.muted = this.muted;
    }
    return this.audio;
  }

  private fadeTo(target: number, ms: number): Promise<void> {
    const a = this.el();
    window.clearInterval(this.fade);
    const start = a.volume;
    const t0 = performance.now();
    return new Promise((resolve) => {
      this.fade = window.setInterval(() => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        a.volume = start + (target - start) * k;
        if (k === 1) {
          window.clearInterval(this.fade);
          resolve();
        }
      }, 30);
    });
  }

  private async start(a: HTMLAudioElement) {
    try {
      await a.play();
      await this.fadeTo(VOLUME, FADE_IN_MS);
    } catch {
      // blocked or failed to load: the slideshow just stays silent
    }
  }

  // Call from the "Tap to start" click. Starting playback inside the tap is
  // what lets this element play later on its own (Safari needs exactly this).
  // firstUrl is the first slide's song, if it has one.
  unlock(firstUrl?: string) {
    const a = this.el();
    if (firstUrl) {
      this.current = firstUrl;
      a.src = firstUrl;
      a.volume = 0;
      void this.start(a);
    } else {
      a.play().catch(() => {});
      a.pause();
    }
  }

  async play(url: string) {
    if (url === this.current) return;
    this.current = url;
    const a = this.el();
    if (!a.paused) await this.fadeTo(0, FADE_OUT_MS);
    if (this.current !== url) return; // the slide changed again meanwhile
    a.src = url;
    a.volume = 0;
    if (!this.paused) await this.start(a);
  }

  setPaused(p: boolean) {
    this.paused = p;
    const a = this.audio;
    if (!a || !this.current) return;
    if (p) a.pause();
    else void this.start(a);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.audio) this.audio.muted = m;
  }

  stop() {
    window.clearInterval(this.fade);
    this.audio?.pause();
    this.audio = null;
    this.current = "";
  }
}

export function usePreviewPlayer() {
  const [player] = useState(() => new PreviewPlayer());
  useEffect(() => () => player.stop(), [player]);
  return player;
}
