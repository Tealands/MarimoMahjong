import type { ComboView } from "../../server/src/combo";
import { getAudioSettings } from "./audioPreferences";
import { createAudioOutput } from "./audioOutput";

const soundUrls = {
  switch: new URL("../../assets/sounds/se/switch.mp3", import.meta.url).href,
  gameStart: new URL("../../assets/sounds/se/game_start.mp3", import.meta.url).href,
  discard: new URL("../../assets/sounds/se/put_away.mp3", import.meta.url).href,
  draw: new URL("../../assets/sounds/se/bring.mp3", import.meta.url).href,
  call: new URL("../../assets/sounds/se/pon_chi_kan.mp3", import.meta.url).href,
  ron: new URL("../../assets/sounds/se/ron.mp3", import.meta.url).href,
  tsumo: new URL("../../assets/sounds/se/tumo.mp3", import.meta.url).href,
  result: new URL("../../assets/sounds/se/result.mp3", import.meta.url).href,
} as const;

type Sound = keyof typeof soundUrls;

export function gameSounds(previous: ComboView | null, current: ComboView | null): Sound[] {
  if (!previous && current) return ["gameStart"];
  if (!previous || !current || current.revision !== previous.revision + 1) return [];
  if (!current.event) return [];
  const sound: Sound | null = current.event.type === "discard" ? "discard" : current.event.type === "call" ? "call" :
    current.event.type === "ron" ? "ron" : current.event.type === "tsumo" ? "tsumo" : null;
  return [...(sound ? [sound] : []), ...(current.event.drawn ? ["draw" as const] : [])];
}

export function playSounds(...sounds: Sound[]) {
  function play(index: number) {
    if (index >= sounds.length) return;
    const sound = sounds[index];
    const audio = new Audio(soundUrls[sound]);
    const output = createAudioOutput(audio);
    output.setVolume(getAudioSettings().se);
    audio.addEventListener("ended", () => {
      output.disconnect();
      play(index + 1);
    }, { once: true });
    void audio.play().catch((error: unknown) => {
      console.warn(`効果音を再生できませんでした: ${sound}`, error);
      output.disconnect();
      play(index + 1);
    });
  }
  play(0);
}
