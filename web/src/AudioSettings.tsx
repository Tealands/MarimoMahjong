import { useEffect, useRef, useState } from "react";
import {
  getAudioSettings,
  getAudioSettingsError,
  saveAudioSettings,
  type AudioSettings as AudioSettingsValues,
} from "./audioPreferences";

export default function AudioSettings() {
  const [settings, setSettings] = useState(getAudioSettings);
  const [error, setError] = useState(getAudioSettingsError);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  function update(key: keyof AudioSettingsValues, value: number) {
    const next = { ...settings, [key]: value / 100 };
    setSettings(next);
    setError(saveAudioSettings(next));
  }

  return (
    <>
      <button
        type="button"
        className="audio-settings-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-sound="none"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">⚙</span> 音量設定
      </button>
      <dialog
        ref={dialog}
        className="audio-settings-dialog"
        aria-labelledby="audio-settings-title"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === dialog.current) setOpen(false);
        }}
      >
        <div className="audio-settings-header">
          <div>
            <p className="eyebrow">AUDIO</p>
            <h2 id="audio-settings-title">音量設定</h2>
          </div>
          <button type="button" className="audio-settings-close" aria-label="音量設定を閉じる" onClick={() => setOpen(false)}>×</button>
        </div>
        <p className="audio-settings-description">音量はこのブラウザーに保存されます。</p>
        {(["bgm", "se"] as const).map((key) => (
          <label className="audio-volume-row" key={key}>
            <span className="audio-volume-heading">
              <span>{key === "bgm" ? "BGM" : "効果音（SE）"}</span>
              <output>{Math.round(settings[key] * 100)}%</output>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              value={Math.round(settings[key] * 100)}
              aria-label={key === "bgm" ? "BGMの音量" : "効果音の音量"}
              onChange={(event) => update(key, Number(event.target.value))}
            />
          </label>
        ))}
        {error && <p className="audio-settings-error" role="alert">{error}</p>}
      </dialog>
    </>
  );
}
