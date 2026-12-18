import type { AudioOutput } from "./audioOutput";

export type AudioSettings = {
  bgm: number;
  se: number;
};

const STORAGE_KEY = "shigers-audio-settings";
const DEFAULT_SETTINGS: AudioSettings = { bgm: 0.3, se: 1 };

let settings: AudioSettings = DEFAULT_SETTINGS;
let initialized = false;
let storageError: string | null = null;
const activeBgm = new Set<AudioOutput>();

function initialize() {
  if (initialized) return;
  initialized = true;
  if (typeof localStorage === "undefined") return;

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null) throw new Error("invalid settings");
    const values = parsed as Record<string, unknown>;
    settings = {
      bgm: typeof values.bgm === "number" && Number.isFinite(values.bgm) ? Math.min(1, Math.max(0, values.bgm)) : DEFAULT_SETTINGS.bgm,
      se: typeof values.se === "number" && Number.isFinite(values.se) ? Math.min(1, Math.max(0, values.se)) : DEFAULT_SETTINGS.se,
    };
  } catch (error) {
    console.error("音量設定を読み込めませんでした。", error);
    storageError = "音量設定を読み込めませんでした。ブラウザーの保存設定を確認してください。";
  }
}

export function getAudioSettings(): AudioSettings {
  initialize();
  return settings;
}

export function getAudioSettingsError(): string | null {
  initialize();
  return storageError;
}

export function saveAudioSettings(next: AudioSettings): string | null {
  initialize();
  settings = next;
  for (const output of activeBgm) output.setVolume(next.bgm);
  if (typeof localStorage === "undefined") return null;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    storageError = null;
  } catch (error) {
    console.error("音量設定を保存できませんでした。", error);
    storageError = "音量設定を保存できませんでした。ブラウザーの保存設定を確認してください。";
  }
  return storageError;
}

export function registerBgm(output: AudioOutput): () => void {
  activeBgm.add(output);
  output.setVolume(getAudioSettings().bgm);
  return () => activeBgm.delete(output);
}
