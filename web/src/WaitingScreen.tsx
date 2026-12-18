import { useState } from "react";
import type { Player, Room } from "../../server/src/lobby";
import { BOT_NAMES, type BotKind } from "../../server/src/bot";
import { CHAT_PERMISSION_LABELS, TABLE_SETTING_DEFS } from "./tableSettings";
import { getMode } from "./modes";
import { getRaiseBonusHan } from "./raise";
import PrivateRoomInfo from "./PrivateRoomInfo";
import "./waiting.css";

export default function WaitingScreen({ room, player, error, onBack, onStart, onAddBot, onRemoveBot }: {
  room: Room;
  player: Player;
  error: string;
  onBack: () => void;
  onStart: () => void;
  onAddBot: (kind: BotKind) => void;
  onRemoveBot: (id: string) => void;
}) {
  const [botKind, setBotKind] = useState<BotKind>("kokushi");
  const isSanma = room.mode === "three" || ((room.mode === "stack" || room.mode === "raise" || room.mode === "open") && room.capacity === 3);
  const playable = room.mode === "combo" || room.mode === "stack" || room.mode === "three" || room.mode === "four" || room.mode === "raise" || room.mode === "open" || room.mode === "honki";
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
                        <span className="waiting-seat-description lobby-player-id">{seat.bot ? "CPU" : `番号: ${seat.id}`}</span>
                        {seat.id === room.hostId && <span className="waiting-host-tag">HOST</span>}
                        {seat.bot && room.hostId === player.id && <button className="waiting-bot-remove" type="button" onClick={() => onRemoveBot(seat.id)} aria-label={`${seat.name}を削除`}>削除</button>}
                      </>
                    ) : (
                      <><strong>参加者を待っています</strong><span className="waiting-seat-description">空席</span><span className="waiting-seat-status">WAITING</span></>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="waiting-spectators" aria-label="観客">
              <h3>観客（{room.spectators.length}人）</h3>
              <p>{room.spectators.length ? room.spectators.map((spectator) => `${spectator.name}${spectator.id === player.id ? "（あなた）" : ""}`).join("、") : "観客はいません。"}</p>
              <p>観客は対局中、全員の手牌を閲覧できます。</p>
            </div>
            {room.hostId === player.id && (
              <div className="waiting-bot-controls">
                <label htmlFor="bot-kind">CPUの種類</label>
                <select id="bot-kind" value={botKind} onChange={(event) => {
                  const kind = event.target.value;
                  if (kind === "kokushi" || kind === "chiitoitsu" || kind === "toitoi") setBotKind(kind);
                }}>
                  {(Object.keys(BOT_NAMES) as BotKind[]).map((kind) => <option key={kind} value={kind}>{BOT_NAMES[kind]}CPU</option>)}
                </select>
                <button type="button" disabled={room.players.length >= room.capacity} onClick={() => onAddBot(botKind)}>CPUを追加</button>
                {!playable && <p>このモードの対局は未実装です。</p>}
              </div>
            )}
          </section>
          <aside className="waiting-sidebar" aria-label="ルーム情報">
            <div className="waiting-info-block">
              <p className="waiting-kicker">ROOM DETAILS</p>
              <h2>ルーム情報</h2>
              {room.privateRoom && <PrivateRoomInfo privateRoom={room.privateRoom} />}
              {!room.privateRoom && <>
                <div className="waiting-detail"><span>プレイヤーのパスワード</span><strong>{room.publicAccess?.playerPasswordRequired ? "必要" : "不要"}</strong></div>
                <div className="waiting-detail"><span>観客のパスワード</span><strong>{room.publicAccess?.spectatorPasswordRequired ? "必要" : "不要"}</strong></div>
              </>}
              <div className="waiting-detail"><span>対戦モード</span><strong>{getMode(room.mode)?.title}</strong></div>
              <div className="waiting-detail"><span>参加人数</span><strong>{room.players.length} / {room.capacity} 人</strong></div>
              {room.mode === "raise" && room.raiseStake !== undefined && (
                <div className="waiting-detail"><span>リーチ供託</span><strong>{room.raiseStake.toLocaleString()}点（+{getRaiseBonusHan(room.raiseStake)}翻）</strong></div>
              )}
              {TABLE_SETTING_DEFS.filter((setting) => !setting.sanmaOnly || isSanma).map((setting) => (
                <div className="waiting-detail" key={setting.id}><span>{setting.label}</span><strong>{room.settings[setting.id] ? "あり" : "なし"}</strong></div>
              ))}
              {room.settings.timeLimitEnabled && <div className="waiting-detail"><span>制限時間</span><strong>{room.settings.timeLimitSeconds}秒</strong></div>}
              <div className="waiting-detail"><span>プレイヤーのチャット</span><strong>{CHAT_PERMISSION_LABELS[room.settings.playerChat]}</strong></div>
              <div className="waiting-detail"><span>観客のチャット</span><strong>{CHAT_PERMISSION_LABELS[room.settings.spectatorChat]}</strong></div>
            </div>
            <div className="waiting-start">
              <button type="button" data-sound="none" disabled={!playable || room.players.length !== room.capacity || room.hostId !== player.id} onClick={onStart}>{room.mode === "stack" ? "山積みを開始" : "対局を開始"} <span aria-hidden="true">→</span></button>
              <p>{!playable ? "このモードの対局は今後実装予定です。" : room.hostId !== player.id ? "ホストの開始をお待ちください。" : room.players.length !== room.capacity ? `${room.capacity}人揃うと開始できます。` : room.mode === "stack" ? "山積みを開始すると、そのまま対局できます。" : "対局を開始できます。"}</p>
            </div>
          </aside>
        </div>
        <p className="waiting-notice">ルームはプレイヤーが全員退出すると削除されます。待機中に接続が切れた場合は退出扱いになります。</p>
      </div>
    </main>
  );
}
