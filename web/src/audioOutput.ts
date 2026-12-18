import { detectBrowserDevice } from "./device";

export type AudioOutput = {
  setVolume: (volume: number) => void;
  resume: () => void;
  disconnect: () => void;
};

let audioContext: AudioContext | undefined;

export function createAudioOutput(audio: HTMLAudioElement): AudioOutput {
  if (detectBrowserDevice().kind !== "mobile") {
    return {
      setVolume: (volume) => { audio.volume = volume; },
      resume: () => {},
      disconnect: () => {},
    };
  }

  if (!audioContext || audioContext.state === "closed") audioContext = new AudioContext();
  const context = audioContext;
  const source = context.createMediaElementSource(audio);
  const gain = context.createGain();
  source.connect(gain);
  gain.connect(context.destination);

  return {
    setVolume: (volume) => { gain.gain.value = volume; },
    resume: () => {
      if (context.state !== "running" && context.state !== "closed") {
        void context.resume().catch((error: unknown) => {
          console.warn("音声の再生を再開できませんでした。", error);
        });
      }
    },
    disconnect: () => {
      source.disconnect();
      gain.disconnect();
    },
  };
}
