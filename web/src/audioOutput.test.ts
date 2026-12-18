import { afterEach, describe, expect, it, vi } from "vitest";
import { detectBrowserDevice } from "./device";
import { saveAudioSettings } from "./audioPreferences";
import { startBgm } from "./bgm";
import { playSounds } from "./sounds";

vi.mock("./device", () => ({ detectBrowserDevice: vi.fn() }));

class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];
  static rejectNext = false;
  volume = 1;
  src = "";
  loop = false;
  paused = true;
  play = vi.fn(() => {
    if (FakeAudio.rejectNext) {
      FakeAudio.rejectNext = false;
      return Promise.reject(new Error("blocked"));
    }
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => { this.paused = true; });
  removeAttribute = vi.fn();
  load = vi.fn();

  constructor() {
    super();
    FakeAudio.instances.push(this);
  }
}

class FakeNode {
  connect = vi.fn();
  disconnect = vi.fn();
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state: AudioContextState = "suspended";
  destination = new FakeNode();
  sources: FakeNode[] = [];
  gains: (FakeNode & { gain: { value: number } })[] = [];
  resume = vi.fn(() => {
    this.state = "running";
    return Promise.resolve();
  });

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  createMediaElementSource() {
    const source = new FakeNode();
    this.sources.push(source);
    return source;
  }

  createGain() {
    const gain = Object.assign(new FakeNode(), { gain: { value: 1 } });
    this.gains.push(gain);
    return gain;
  }
}

describe("audio output", () => {
  afterEach(() => {
    saveAudioSettings({ bgm: 0.3, se: 1 });
    FakeAudio.instances = [];
    FakeAudio.rejectNext = false;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses separate mobile gains, resumes on interaction, and disconnects finished audio", async () => {
    vi.mocked(detectBrowserDevice).mockReturnValue({ kind: "mobile", pointer: "coarse", touchEnabled: true });
    const document = new EventTarget();
    vi.stubGlobal("document", document);
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("AudioContext", FakeAudioContext);
    saveAudioSettings({ bgm: 0.3, se: 0.6 });

    const stop = startBgm("opening");
    const context = FakeAudioContext.instances[0];
    expect(context.sources[0].connect).toHaveBeenCalledWith(context.gains[0]);
    expect(context.gains[0].connect).toHaveBeenCalledWith(context.destination);
    expect(context.gains[0].gain.value).toBe(0.3);
    expect(FakeAudio.instances[0].volume).toBe(1);
    document.dispatchEvent(new Event("pointerdown"));
    expect(context.resume).toHaveBeenCalledOnce();

    playSounds("discard", "draw");
    expect(context.gains[1].gain.value).toBe(0.6);
    saveAudioSettings({ bgm: 0, se: 0 });
    expect(context.gains[0].gain.value).toBe(0);
    expect(context.gains[1].gain.value).toBe(0.6);
    FakeAudio.instances[1].dispatchEvent(new Event("ended"));
    expect(context.sources[1].disconnect).toHaveBeenCalledOnce();
    expect(context.gains[1].disconnect).toHaveBeenCalledOnce();
    expect(context.gains[2].gain.value).toBe(0);
    FakeAudio.instances[2].dispatchEvent(new Event("ended"));
    expect(context.sources[2].disconnect).toHaveBeenCalledOnce();

    FakeAudio.rejectNext = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    playSounds("discard");
    await Promise.resolve();
    expect(warn).toHaveBeenCalled();
    expect(context.sources[3].disconnect).toHaveBeenCalledOnce();

    stop();
    expect(context.sources[0].disconnect).toHaveBeenCalledOnce();
    saveAudioSettings({ bgm: 0.8, se: 1 });
    expect(context.gains[0].gain.value).toBe(0);
  });

  it("keeps using media element volume on desktop", () => {
    vi.mocked(detectBrowserDevice).mockReturnValue({ kind: "desktop", pointer: "fine", touchEnabled: false });
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const count = FakeAudioContext.instances.length;
    saveAudioSettings({ bgm: 0.4, se: 0.2 });

    const stop = startBgm("opening");
    playSounds("discard");
    expect(FakeAudio.instances[0].volume).toBe(0.4);
    expect(FakeAudio.instances[1].volume).toBe(0.2);
    expect(FakeAudioContext.instances).toHaveLength(count);
    stop();
  });
});
