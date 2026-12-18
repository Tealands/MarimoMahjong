const winds = ["東", "南", "西", "北"];

export default function SpectatorControls({ names, perspective, connected, onChange, autoFollowTurn, onAutoFollowTurnChange }: {
  names: string[];
  perspective: number | "all";
  connected: boolean;
  onChange: (perspective: number | "all") => void;
  autoFollowTurn?: boolean;
  onAutoFollowTurnChange?: (enabled: boolean) => void;
}) {
  return (
    <div className="combo-switch" role="group" aria-label="観戦する視点">
      {names.map((name, seat) => (
        <button key={seat} type="button" disabled={!connected} aria-pressed={perspective === seat} onClick={() => onChange(seat)}>
          {winds[seat]}家・{name}
        </button>
      ))}
      <button type="button" disabled={!connected} aria-pressed={perspective === "all"} onClick={() => onChange("all")}>全員の手牌</button>
      {onAutoFollowTurnChange && <label className="spectator-auto-follow">
        <input type="checkbox" checked={autoFollowTurn ?? false} disabled={!connected} onChange={(event) => onAutoFollowTurnChange(event.target.checked)} />
        手番の人を自動で表示
      </label>}
    </div>
  );
}
