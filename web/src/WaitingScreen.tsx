import type { Player, Room } from "../../server/src/lobby";
import { TABLE_SETTING_DEFS } from "./tableSettings";
import { getMode } from "./modes";
import { getRaiseBonusHan } from "./raise";
import "./waiting.css";

export default function WaitingScreen({ room, player, error, onBack, onStart }: {
  room: Room;
  player: Player;
  error: string;
  onBack: () => void;
  onStart: () => void;
}) {
  const isSanma = room.mode === "three" || ((room.mode === "stack" || room.mode === "raise") && room.capacity === 3);
  return (
    <main className="waiting-page">
      <header className="waiting-header">
        <button className="waiting-back" type="button" onClick={onBack}>
          <span aria-hidden="true">←</span> ルームを退出
        </button>
        <div className="waiting-brand"><span>雀</span> SHIGERS MAHJONG</div>
        <span className="waiting-preview-badge">待機中</span>
      </header>
      <div className="waiting-content">
        <div className="waiting-heading">
          <div>
            <p className="eyebrow"><span /> WAITING ROOM</p>
            <h1>{room.name}</h1>
            <p>プレイヤーが揃うまで、こちらでお待ちください。</p>
          </div>
        </div>
        {error && <p className="lobby-error" role="alert">{error}</p>}
        {room.notice && <p className="waiting-notice" role="status">{room.notice}</p>}
        <div className="waiting-layout">
          <section className="waiting-main" aria-labelledby="waiting-players-title">
            <div className="waiting-panel-header">
              <div><p className="waiting-kicker">PLAYERS</p><h2 id="waiting-players-title">参加プレイヤー</h2></div>
              <div className="waiting-count"><strong>{room.players.length}</strong><span> / {room.capacity} 人</span></div>
            </div>
            <div className="waiting-progress" role="progressbar" aria-label="参加人数" aria-valuemin={0} aria-valuemax={room.capacity} aria-valuenow={room.players.length}>
              <span style={{ width: `${room.players.length / room.capacity * 100}%` }} />
            </div>
            <p className="waiting-progress-caption">
              {room.players.length === room.capacity ? "プレイヤーが揃いました" : `あと${room.capacity - room.players.length}人の参加を待っています`}
              <span>WAITING FOR PLAYERS</span>
            </p>
            <div className={`waiting-seats waiting-seats-${room.capacity}`}>
              {Array.from({ length: room.capacity }, (_, index) => {
                const seat = room.players[index];
                return (
                  <div className={`waiting-seat ${seat ? "waiting-seat-filled" : ""}`} key={index}>
                    <span className="waiting-seat-number">SEAT {String(index + 1).padStart(2, "0")}</span>
                    <span className="waiting-avatar" aria-hidden="true">{seat ? "雀" : "+"}</span>
                    {seat ? (
                      <>
                        <strong>{seat.name}{seat.id === player.id ? "（あなた）" : ""}</strong>
                        <span className="waiting-seat-description lobby-player-id">番号: {seat.id}</span>
                        {seat.id === room.hostId && <span className="waiting-host-tag">HOST</span>}
                      </>
                    ) : (
                      <><strong>参加者を待っています</strong><span className="waiting-seat-description">空席</span><span className="waiting-seat-status">WAITING</span></>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
          <aside className="waiting-sidebar" aria-label="ルーム情報">
            <div className="waiting-info-block">
              <p className="waiting-kicker">ROOM DETAILS</p>
              <h2>ルーム情報</h2>
              <div className="waiting-detail"><span>対戦モード</span><strong>{getMode(room.mode)?.title}</strong></div>
              <div className="waiting-detail"><span>参加人数</span><strong>{room.players.length} / {room.capacity} 人</strong></div>
              {room.mode === "raise" && room.raiseStake !== undefined && (
                <div className="waiting-detail"><span>リーチ供託</span><strong>{room.raiseStake.toLocaleString()}点（+{getRaiseBonusHan(room.raiseStake)}翻）</strong></div>
              )}
              {TABLE_SETTING_DEFS.filter((setting) => !setting.sanmaOnly || isSanma).map((setting) => (
                <div className="waiting-detail" key={setting.id}><span>{setting.label}</span><strong>{room.settings[setting.id] ? "あり" : "なし"}</strong></div>
              ))}
            </div>
            <div className="waiting-start">
              <button type="button" data-sound="none" disabled={(room.mode !== "combo" && room.mode !== "stack") || room.players.length !== room.capacity || room.hostId !== player.id} onClick={onStart}>{room.mode === "stack" ? "山積みを開始" : "対局を開始"} <span aria-hidden="true">→</span></button>
              <p>{room.mode !== "combo" && room.mode !== "stack" ? "このモードの対局は今後実装予定です。" : room.hostId !== player.id ? "ホストの開始をお待ちください。" : room.players.length !== room.capacity ? `${room.capacity}人揃うと開始できます。` : room.mode === "stack" ? "山積みを開始できます。対局は未実装です。" : "コンビ麻雀を開始できます。"}</p>
            </div>
          </aside>
        </div>
        <p className="waiting-notice">ルームは参加者が全員退出すると削除されます。接続が切れた場合も退出扱いになります。</p>
      </div>
    </main>
  );
}
