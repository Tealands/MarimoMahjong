import { useState } from "react";
import type { Room } from "../../server/src/lobby";
import { getMode } from "./modes";
import { ROOM_PASSWORD_MAX_LENGTH } from "./privateRoom";

export default function PublicRoomItem({ room, onJoin }: {
  room: Room;
  onJoin: (roomId: string, role: "player" | "spectator", password?: string) => void;
}) {
  const [password, setPassword] = useState("");
  const playerPassword = Boolean(room.publicAccess?.playerPasswordRequired);
  const spectatorPassword = Boolean(room.publicAccess?.spectatorPasswordRequired);
  return (
    <li>
      <div>
        <strong>{room.name}</strong>
        <span>{getMode(room.mode)?.title} · {room.players.length} / {room.capacity} 人 · 観客 {room.spectators.length} 人 · ホスト: {room.players.find((player) => player.id === room.hostId)?.name}</span>
        <span>パスワード：プレイヤー {playerPassword ? "必要" : "不要"} / 観客 {spectatorPassword ? "必要" : "不要"}</span>
        {(playerPassword || spectatorPassword) && <label className="lobby-room-name">パスワード
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} maxLength={ROOM_PASSWORD_MAX_LENGTH} autoComplete="off" />
        </label>}
      </div>
      <div className="lobby-room-actions">
        <button type="button" className="create-button" disabled={room.playing || room.players.length >= room.capacity || (playerPassword && !password.trim())} onClick={() => onJoin(room.id, "player", playerPassword ? password : undefined)}>{room.playing ? "対局中" : room.players.length >= room.capacity ? "満員" : "プレイヤー参加"}</button>
        <button type="button" className="create-button" disabled={spectatorPassword && !password.trim()} onClick={() => onJoin(room.id, "spectator", spectatorPassword ? password : undefined)}>観客として参加</button>
      </div>
    </li>
  );
}
