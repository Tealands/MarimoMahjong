import { registerBgm } from "./audioPreferences";
import { createAudioOutput } from "./audioOutput";

export type BgmScene = "opening" | "waiting" | "game";

const tracks = import.meta.glob<string>("../../assets/sounds/bgm/*.mp3", {
  eager: true,
  query: "?url",
  import: "default",
});
const opening = tracks["../../assets/sounds/bgm/Opening.mp3"];
const waiting = tracks["../../assets/sounds/bgm/Waiting.mp3"];
const gameTracks = Object.entries(tracks)
  .filter(([path]) => !path.endsWith("/Opening.mp3") && !path.endsWith("/Waiting.mp3"))
  .map(([, url]) => url);

if (!opening || !waiting || gameTracks.length === 0) {
  throw new Error("BGM素材が不足しています。Opening、Waiting、対局用の曲を確認してください。");
}

export function startBgm(scene: BgmScene): () => void {
  const audio = new Audio();
  const output = createAudioOutput(audio);
  const unregisterBgm = registerBgm(output);
  audio.loop = scene !== "game";
  let stopped = false;
  let playAttempt = 0;

  function play() {
    const attempt = ++playAttempt;
    void audio.play().catch((error: unknown) => {
      if (!stopped && attempt === playAttempt) console.warn("BGMを再生できませんでした。画面を操作して再試行してください。", error);
    });
  }

  function nextTrack() {
    if (stopped) return;
    audio.src = scene === "opening" ? opening : scene === "waiting" ? waiting :
      gameTracks[Math.floor(Math.random() * gameTracks.length)];
    play();
  }

  function resume() {
    output.resume();
    if (!stopped && audio.paused) play();
  }

  audio.addEventListener("ended", nextTrack);
  document.addEventListener("pointerdown", resume, true);
  document.addEventListener("keydown", resume, true);
  nextTrack();

  return () => {
    stopped = true;
    document.removeEventListener("pointerdown", resume, true);
    document.removeEventListener("keydown", resume, true);
    audio.removeEventListener("ended", nextTrack);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    unregisterBgm();
    output.disconnect();
  };
}
