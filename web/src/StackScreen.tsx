import { useEffect, useState } from "react";
import type { Player, Room } from "../../server/src/lobby";
import type { StackView } from "../../server/src/stack";
import TileFace from "./TileFace";
import { tileData } from "./tileData";
import SpectatorControls from "./SpectatorControls";
import PrivateRoomInfo from "./PrivateRoomInfo";
import "./game.css";
import "./combo.css";
import "./stack.css";

const back = new URL("../../assets/images/reversed.png", import.meta.url).href;
const winds = ["東", "南", "西", "北"];

export default function StackScreen({ room, player, stack, connected, error, onSpectatorPerspective, onSwap, onConfirm, onTick, onLeave, onEnd }: {
  room: Room;
  player: Player;
  stack: StackView;
  connected: boolean;
  error: string;
  onSpectatorPerspective?: (perspective: number | "all") => void;
  onSwap: (from: number, to: number, revision: number) => void;
  onConfirm: (revision: number) => void;
  onTick: () => void;
  onLeave: () => void;
  onEnd: () => void;
}) {
  const [now, setNow] = useState(Date.now);
  const [selected, setSelected] = useState<{ index: number; revision: number } | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const spectator = stack.spectatorPerspective !== null;
  const viewAll = stack.spectatorPerspective === "all";
  const ownSeat = spectator ? (typeof stack.spectatorPerspective === "number" ? stack.spectatorPerspective : 0) : stack.players.findIndex((item) => item.player.id === player.id);
  const own = stack.players[ownSeat];
  const remaining = Math.max(0, Math.ceil((stack.deadline - now) / 1000));
  const roundName = stack.match
    ? `${winds[Math.floor(stack.match.round / stack.players.length) % 4]}${stack.match.round % stack.players.length + 1}局`
    : null;
  const enabled = !spectator && connected && !stack.disconnected.length && stack.phase === "stacking" && !own?.ready &&
    (pending !== stack.revision || Boolean(error));

  useEffect(() => {
    if (stack.phase === "dealt") return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if ((stack.phase === "dealing" || current >= stack.deadline) && connected) onTick();
    }, 400);
    return () => window.clearInterval(timer);
  }, [stack.phase, stack.deadline, connected, onTick]);

  function choose(index: number) {
    if (!enabled) return;
    if (!selected || selected.revision !== stack.revision) {
      setSelected({ index, revision: stack.revision });
    } else {
      setSelected(null);
      if (selected.index !== index) {
        setPending(stack.revision);
        onSwap(selected.index, index, stack.revision);
      }
    }
  }

  if (stack.phase !== "stacking") {
    const positions = ["bottom", "right", "top", "left"];
    return (
      <main className="game-page combo-game-page stack-game-page">
        <header className="game-header">
          <button className="back-button" onClick={onLeave}>← {spectator ? "観戦を終了" : "退出して山積みを終了"}</button>
          <div className="game-brand"><span>雀</span> MARIMO麻雀</div>
          <div className="preview-badge">手積麻雀</div>
        </header>
        <div className="game-layout combo-layout">
          <section className="combo-controls">
            <div className="game-heading"><div><p className="eyebrow"><span /> STACK MAHJONG</p><h1>{room.name} <span>手積麻雀</span></h1></div></div>
            {stack.match && <p className="combo-status">{roundName}・{stack.match.honba}本場（{stack.match.length === "east" ? "東風戦" : "半荘戦"}）</p>}
            {spectator && onSpectatorPerspective && <SpectatorControls names={stack.players.map(({ player: seated }) => seated.name)} perspective={stack.spectatorPerspective!} connected={connected} onChange={onSpectatorPerspective} />}
            <p className="combo-status" role="status">{!connected || stack.disconnected.length ? "接続が切れています。配牌は進みます。" :
              stack.phase === "dealing" ? "配牌中です。" : "配牌が完了しました。対局画面へ移行します。"}</p>
            {error && <p className="lobby-error" role="alert">{error}</p>}
            <p className="combo-status">{viewAll ? "全員の配られた手牌を表示しています。" : "選択した席の山から配られた他家の牌を表向きで表示しています。"}</p>
          </section>
          <section className="game-main combo-table" aria-label="麻雀卓">
            <div className="mahjong-board combo-board" aria-label={`${winds[ownSeat]}家から見た麻雀卓`}>
              <div className="board-inset" aria-hidden="true" />
              {stack.players.map(({ player: seated }, index) => {
                const position = positions[(index - ownSeat + positions.length) % positions.length];
                const known = stack.knownHands[index];
                return (
                  <div key={seated.id}>
                    <div className={`board-player player-${position}`}>
                      <span className="player-wind">{winds[index]}</span>
                      <span className="player-info"><span className="player-name" title={seated.name}>{seated.name}{!spectator && index === ownSeat ? "（あなた）" : ""}</span></span>
                    </div>
                    {known && <div className={`stack-board-hand stack-board-hand-${position}`} aria-label={`${winds[index]}家の手牌`}>
                      {Array.from({ length: known.hiddenCount }, (_, tileIndex) => <img className="stack-board-back" src={back} alt="非公開の牌" key={`hidden-${tileIndex}`} />)}
                      {known.tiles.map((tile, tileIndex) => <span className="game-tile stack-board-tile" role="img" aria-label={`${tileData(tile).label}${viewAll ? "" : "（自分の山から）"}`} key={`known-${tileIndex}`}>
                        <span className="stack-board-face"><TileFace tile={tileData(tile)} /></span>
                      </span>)}
                    </div>}
                  </div>
                );
              })}
              {stack.players.length === 3 && (
                <div className={`board-player player-${positions[((3 - (stack.match?.seatCycle ?? 0)) - ownSeat + positions.length) % positions.length]} sanma-empty-seat`} aria-label="空席">
                  <span className="player-wind">空</span>
                  <span className="player-info"><span className="player-name">空席</span></span>
                </div>
              )}
              <div className="round-center">
                <span className="center-label">STACK</span>
                <strong>{winds[ownSeat]}家</strong>
                <span className="center-line" />
                <span>{stack.phase === "dealing" ? "配牌中" : "配牌完了"}</span>
              </div>
              <div className="own-hand" aria-label={`${winds[ownSeat]}家の手牌`}>
                {stack.hand.map((tile, index) => <span className="game-tile hand-tile stack-own-tile" role="img" aria-label={tileData(tile).label} key={index}><TileFace tile={tileData(tile)} /></span>)}
              </div>
            </div>
            <div className="board-caption"><span><i /> STACK GAME</span><span>{viewAll ? "全員の手牌を表示" : "選択した席の山の牌は他家の手牌でも表示"}</span></div>
            <div className="stack-other-walls stack-dealt-walls">
              {stack.players.map(({ player: seated }, index) => <section key={seated.id} className="stack-other">
                <h2>{winds[index]}家・{seated.name}の山</h2>
                <div className="stack-wall" style={{ gridTemplateColumns: `repeat(${stack.columns}, minmax(0, 1fr))` }} aria-label={`${winds[index]}家の山`}>
                  {stack.walls[index].map((present, tileIndex) => {
                    if (index !== ownSeat || viewAll) {
                      return present ? <img className="stack-back" src={back} alt="" key={tileIndex} /> : <span className="stack-empty" key={tileIndex} />;
                    }
                    if (!present) return <span className="stack-empty" key={tileIndex} />;
                    const tile = stack.ownWall[tileIndex];
                    return <span className="game-tile stack-wall-tile" role="img" aria-label={tileData(tile).label} key={tileIndex}><TileFace tile={tileData(tile)} /></span>;
                  })}
                </div>
              </section>)}
            </div>
          </section>
          <aside className="game-sidebar" aria-label="対局情報">
            <div className="sidebar-heading"><p className="eyebrow">TABLE INFORMATION</p><h2>卓の情報</h2></div>
            {room.privateRoom && <div className="info-block"><PrivateRoomInfo privateRoom={room.privateRoom} /></div>}
            {stack.dice && stack.opening && <div className="info-block">
              <div className="info-title"><span>サイコロ</span><span>DICE</span></div>
              <p className="combo-status">{stack.dice[0]}・{stack.dice[1]}（合計 {stack.dice[0] + stack.dice[1]}）<br />開門：{stack.players[stack.opening.seat].player.name}の山</p>
            </div>}
            <div className="info-block">
              <div className="info-title"><span>参加者</span><span>PLAYERS</span></div>
              {stack.players.map(({ player: seated }, index) =>               <div className={`score-row ${index === ownSeat ? "score-you" : ""}`} key={`${seated.id}-${index}`}>
                <span className="score-wind">{winds[index]}</span><span>{seated.name}{!spectator && index === ownSeat ? "（あなた）" : ""}</span>
                <span>{stack.match ? `${stack.match.scores[index].toLocaleString()}点・` : ""}{stack.handCounts[index]}枚</span>
              </div>)}
            </div>
            {stack.phase === "dealt" && room.hostId === player.id && <div className="info-block"><button className="create-button" type="button" disabled={!connected || stack.disconnected.length > 0} onClick={onEnd}>待機画面に戻る</button></div>}
          </aside>
        </div>
      </main>
    );
  }

  return (
    <main className="game-page stack-page">
      <header className="game-header">
        <button className="back-button" onClick={onLeave}>← {spectator ? "観戦を終了" : "退出して山積みを終了"}</button>
        <div className="game-brand"><span>雀</span> MARIMO麻雀</div>
        <div className="preview-badge">手積麻雀</div>
      </header>
      <section className="stack-content" aria-labelledby="stack-title">
        <h1 id="stack-title">{room.name}・山積み</h1>
        {stack.match && <p className="combo-status">{roundName}・{stack.match.honba}本場（{stack.match.length === "east" ? "東風戦" : "半荘戦"}）</p>}
        {room.privateRoom && <PrivateRoomInfo privateRoom={room.privateRoom} />}
        {spectator && onSpectatorPerspective && <SpectatorControls names={stack.players.map(({ player: seated }) => seated.name)} perspective={stack.spectatorPerspective!} connected={connected} onChange={onSpectatorPerspective} />}
        <p role="status">{!connected || stack.disconnected.length ? "接続が切れています。復帰まで操作できません。制限時間は進みます。" :
          spectator ? `観戦中：山積み終了まで残り ${remaining} 秒。` :
          own?.ready ? "確定しました。他のプレイヤーを待っています。" : `残り ${remaining} 秒。入れ替える牌を2枚選んでください。`}</p>
        {error && <p className="lobby-error" role="alert">{error}</p>}
        <div className="stack-other-walls">
          {stack.players.map((item, seat) => ({ ...item, seat })).filter((item) => viewAll || item.seat !== ownSeat).map((item) => (
            <section key={item.player.id} className="stack-other">
              <h2>{item.player.name} {item.ready ? "（確定）" : "（並べ替え中）"}</h2>
              <div className="stack-wall" style={{ gridTemplateColumns: `repeat(${stack.columns}, minmax(0, 1fr))` }} aria-label={`${item.player.name}の山は非公開`}>
                {stack.walls[item.seat].map((present, index) => present ? <img className="stack-back" src={back} alt="" key={index} /> : <span className="stack-empty" key={index} />)}
              </div>
            </section>
          ))}
        </div>
        {!viewAll && <section className="stack-own">
          <h2>{spectator ? `${winds[ownSeat]}家の山` : "自分の山"}（{stack.columns}枚 × 2段）{own?.ready ? "・確定" : ""}</h2>
          <p>{spectator ? "選択した席の山を表示しています。" : "上段と下段の牌を選んで入れ替えられます。自分の牌だけが表向きで見えます。"}</p>
          <div className="stack-wall" style={{ gridTemplateColumns: `repeat(${stack.columns}, minmax(0, 1fr))` }} aria-label="自分の山">
            {stack.tiles.map((tile, index) => {
              const face = tileData(tile);
              return <button type="button" className="game-tile stack-tile" key={index} disabled={!enabled}
                aria-pressed={selected?.revision === stack.revision && selected.index === index}
                aria-label={`${index < stack.columns ? "上段" : "下段"} ${index % stack.columns + 1}列 ${face.label}`}
                onClick={() => choose(index)}><TileFace tile={face} /></button>;
            })}
          </div>
        </section>}
        {!spectator && <button className="create-button stack-confirm" type="button" disabled={!enabled} onClick={() => { setSelected(null); setPending(stack.revision); onConfirm(stack.revision); }}>山を確定</button>}
      </section>
    </main>
  );
}
