import { afterEach, describe, expect, it, vi } from "vitest";
import { startBgm } from "./bgm";
import { saveAudioSettings } from "./audioPreferences";

class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];
  static firstPlay: Promise<void> | null = null;
  src = "";
  volume = 1;
  loop = false;
  paused = true;
  play = vi.fn((): Promise<void> => {
    if (FakeAudio.firstPlay) {
      const result = FakeAudio.firstPlay;
      FakeAudio.firstPlay = null;
      return result;
    }
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => { this.paused = true; });
  removeAttribute = vi.fn((name: string) => { if (name === "src") this.src = ""; });
  load = vi.fn();

  constructor() {
    super();
    FakeAudio.instances.push(this);
  }
}

describe("background music", () => {
  afterEach(() => {
    FakeAudio.instances = [];
    FakeAudio.firstPlay = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    saveAudioSettings({ bgm: 0.3, se: 1 });
  });

  function setup() {
    const document = new EventTarget();
    vi.stubGlobal("document", document);
    vi.stubGlobal("Audio", FakeAudio);
    return document;
  }

  it("loops the opening and waiting music and stops the previous scene", () => {
    setup();
    const stopOpening = startBgm("opening");
    const opening = FakeAudio.instances[0];
    expect(opening.src).toContain("Opening.mp3");
    expect(opening.loop).toBe(true);
    expect(opening.play).toHaveBeenCalledTimes(1);
    stopOpening();
    expect(opening.pause).toHaveBeenCalledTimes(1);
    expect(opening.src).toBe("");

    const stopWaiting = startBgm("waiting");
    const waiting = FakeAudio.instances[1];
    expect(waiting.src).toContain("Waiting.mp3");
    expect(waiting.loop).toBe(true);
    stopWaiting();
  });

  it("selects another random game track at the end without choosing scene music", () => {
    setup();
    const random = vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.999);
    const stop = startBgm("game");
    const audio = FakeAudio.instances[0];
    const first = audio.src;
    expect(audio.loop).toBe(false);
    audio.dispatchEvent(new Event("ended"));
    expect(audio.src).not.toBe(first);
    expect([first, audio.src].every((src) => !src.includes("Opening.mp3") && !src.includes("Waiting.mp3"))).toBe(true);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(random).toHaveBeenCalledTimes(2);
    stop();
    audio.dispatchEvent(new Event("ended"));
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it("applies the selected BGM volume immediately to the playing track", () => {
    setup();
    saveAudioSettings({ bgm: 0.45, se: 1 });
    const stop = startBgm("opening");
    const audio = FakeAudio.instances[0];
    expect(audio.volume).toBe(0.45);
    saveAudioSettings({ bgm: 0.75, se: 1 });
    expect(audio.volume).toBe(0.75);
    stop();
  });

  it("retries playback on user interaction after autoplay is blocked and stops retrying after cleanup", async () => {
    const document = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    FakeAudio.firstPlay = Promise.reject(new Error("blocked"));
    const stop = startBgm("opening");
    const audio = FakeAudio.instances[0];
    await Promise.resolve();
    expect(warn).toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerdown"));
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.paused).toBe(false);
    stop();
    document.dispatchEvent(new Event("keydown"));
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it("retries during an in-flight autoplay attempt without reporting its stale failure", async () => {
    const document = setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let reject!: (reason: Error) => void;
    FakeAudio.firstPlay = new Promise((_, fail) => { reject = fail; });
    const stop = startBgm("opening");
    const audio = FakeAudio.instances[0];
    document.dispatchEvent(new Event("pointerdown"));
    expect(audio.play).toHaveBeenCalledTimes(2);
    reject(new Error("blocked"));
    await Promise.resolve();
    expect(warn).not.toHaveBeenCalled();
    stop();
  });
});
