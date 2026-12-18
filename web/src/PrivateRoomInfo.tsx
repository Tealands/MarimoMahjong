import type { Room } from "../../server/src/lobby";

export default function PrivateRoomInfo({ privateRoom }: { privateRoom: NonNullable<Room["privateRoom"]> }) {
  return <div className="private-room-info">
    <strong>プライベートルームの参加コード</strong>
    <code>{privateRoom.inviteCode}</code>
    <p>観客のパスワード：{privateRoom.spectatorPasswordRequired ? "必要" : "不要"}</p>
  </div>;
}
