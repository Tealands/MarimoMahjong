import { useEffect, useState } from "react";
import { type ComboView } from "../../server/src/combo";
import { doraNext, tileType } from "../../server/src/hand";
import type { Player, Room } from "../../server/src/lobby";
import TileFace from "./TileFace";
import { tileData } from "./tileData";
import SpectatorControls from "./SpectatorControls";
import PrivateRoomInfo from "./PrivateRoomInfo";
import { getRaiseBonusHan, RAISE_STAKES } from "./raise";
import "./game.css";
import "./combo.css";

const winds = ["東", "南", "西", "北"];
const positions = ["bottom", "right", "top", "left"] as const;
const handKeys = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal", "IntlYen"];
const callNames = { chi: "チー", pon: "ポン", kan: "カン", ankan: "暗カン", kakan: "加カン", ron: "ロン" } as const;
const abortiveDrawNames = { nineTerminals: "九種九牌", fourRiichi: "四家立直", fourWinds: "四風連打", fourKans: "四開槓" } as const;
type Action = { seat: number; revision: number; kind: "riichi" | "pon" | "chi" | "kan" | "ron" | "tsumo" | "pass" | "kita"; index: number };
const actionKeys: Record<string, Action["kind"] | undefined> = {
  KeyU: "riichi", KeyI: "pon", KeyO: "chi", KeyP: "kan", KeyJ: "ron", KeyK: "tsumo", KeyN: "pass", KeyL: "kita",
};

export default function ComboScreen({ room, player, game, connected, error, isMobile = false, onSpectatorPerspective, onDiscard, onCall, onKan, onKita, onTsumo, onAbortNineTerminals, onRevealOpenTile, onLeave, onEnd, onContinueHonki, onNextHand }: {
  room: Room;
  player: Player;
  game: ComboView;
  connected: boolean;
  error: string;
  isMobile?: boolean;
  onSpectatorPerspective?: (perspective: number | "all") => void;
  onDiscard: (index: number, revision: number, riichi: boolean, openRiichi?: boolean, raiseStake?: number) => void;
  onCall: (seat: number, choice: number | null, revision: number) => void;
  onKan: (kind: "ankan" | "kakan", tile: number, revision: number) => void;
  onKita: (revision: number) => void;
  onTsumo: (revision: number) => void;
  onAbortNineTerminals: (revision: number) => void;
  onRevealOpenTile?: (index: number, revision: number) => void;
  onLeave: () => void;
  onEnd: () => void;
  onContinueHonki?: (revision: number) => void;
  onNextHand?: (revision: number) => void;
}) {
  const [playerSelectedSeat, setSelectedSeat] = useState(() =>
    game.seats[game.turn].player.id === player.id
      ? game.turn
      : game.seats.findIndex((seat) => seat.player.id === player.id),
  );
  const [pendingRevision, setPendingRevision] = useState<number | null>(null);
  const [selectedTile, setSelectedTile] = useState<{ seat: number; revision: number; index: number; source: "keyboard" | "tap" } | null>(null);
  const [selectedAction, setSelectedAction] = useState<Action | null>(null);
  const [declaring, setDeclaring] = useState<{ seat: number; revision: number; open: boolean } | null>(null);
  const [now, setNow] = useState(Date.now);
  const [clockOffset, setClockOffset] = useState(() => game.timeLimit ? game.timeLimit.serverNow - Date.now() : 0);
  const [raiseStake, setRaiseStake] = useState<number>(RAISE_STAKES[0]);
  const [autoFollowTurn, setAutoFollowTurn] = useState(true);
  const spectator = game.spectatorPerspective !== null;
  const selectedSeat = spectator ? (game.spectatorPerspective === "all" ? 0 : game.spectatorPerspective!) : playerSelectedSeat;
  const paused = !connected || game.pausedForDisconnect;
  const active = game.seats[game.turn];
  const selected = game.seats[selectedSeat];
  const ownSeats = game.seats.flatMap((seat, index) => seat.player.id === player.id ? [index] : []);
  const canDiscard = !spectator && selectedSeat === game.turn && !game.calls && !game.finished && !paused &&
    (pendingRevision !== game.revision || Boolean(error));
  const canAct = !spectator && !game.finished && !paused && (pendingRevision !== game.revision || Boolean(error));
  const declaringRiichi = declaring?.seat === selectedSeat && declaring.revision === game.revision;
  const currentAction = selectedAction?.seat === selectedSeat && selectedAction.revision === game.revision ? selectedAction : null;
  const normal = room.mode === "three" || room.mode === "four" || room.mode === "raise" || room.mode === "open" || room.mode === "honki" || room.mode === "stack";
  const modeName = room.mode === "three" ? "三人麻雀" : room.mode === "raise" ? "レイズ麻雀" : room.mode === "open" ? "オープン麻雀" : room.mode === "honki" ? "漢気麻雀" : room.mode === "stack" ? "手積麻雀" : room.mode === "four" ? "四人麻雀" : "コンビ麻雀";
  const boardPositions = positions;

  useEffect(() => {
    if (game.finished || spectator) return;
    if (game.calls) {
      if (game.calls.options.length === 1) setSelectedSeat(game.calls.options[0].seat);
    } else if (active.player.id === player.id) setSelectedSeat(game.turn);
  }, [game.revision, game.turn, game.finished, game.calls, active.player.id, player.id, spectator]);

  useEffect(() => {
    if (!autoFollowTurn || !spectator || game.spectatorPerspective === "all" || game.finished ||
      game.spectatorPerspective === game.turn) return;
    onSpectatorPerspective?.(game.turn);
  }, [autoFollowTurn, game.finished, game.spectatorPerspective, game.turn, onSpectatorPerspective, spectator]);

  useEffect(() => {
    setSelectedTile(null);
  }, [selectedSeat, game.revision, paused]);

  useEffect(() => {
    if (!game.timeLimit) return;
    setClockOffset(game.timeLimit.serverNow - Date.now());
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [game.timeLimit?.deadline, game.timeLimit?.pauseUntil, game.timeLimit?.serverNow]);

  function discard(index: number) {
    setSelectedTile(null);
    if (game.openMahjong?.pending) {
      setPendingRevision(game.revision);
      onRevealOpenTile?.(index, game.revision);
      return;
    }
    setPendingRevision(game.revision);
    const openRiichi = declaringRiichi && declaring.open;
    if (declaringRiichi && room.mode === "raise") {
      onDiscard(index, game.revision, true, openRiichi, raiseStake);
    } else {
      onDiscard(index, game.revision, declaringRiichi, openRiichi);
    }
  }

  function toggleRiichiDeclaration(open: boolean) {
    const active = declaringRiichi && declaring?.open === open;
    setDeclaring(active ? null : { seat: selectedSeat, revision: game.revision, open });
    if (!active) setRaiseStake(RAISE_STAKES[0]);
    setSelectedTile(null);
  }

  function discardAllowed(index: number): boolean {
    if (!canDiscard || !selected?.hand) return false;
    if (game.openMahjong?.pending) return game.openMahjong.candidates.includes(index);
    const tile = index === selected.hand.length ? selected.drawn : selected.hand[index];
    return tile !== null && tile !== undefined && !selected.forbidden.includes(tileType(tile)) &&
      (!selected.riichi || index === selected.hand.length) &&
      (!declaringRiichi || game.riichiDiscards.includes(index));
  }

  function selectOrDiscard(index: number) {
    if (!discardAllowed(index)) return;
    if (isMobile && !game.openMahjong?.pending &&
      !(selectedTile?.source === "tap" && selectedTile.seat === selectedSeat &&
        selectedTile.revision === game.revision && selectedTile.index === index)) {
      setSelectedAction(null);
      setSelectedTile({ seat: selectedSeat, revision: game.revision, index, source: "tap" });
      return;
    }
    discard(index);
  }

  function executeAction(action: Action) {
    if (!canAct || action.seat !== selectedSeat || action.revision !== game.revision) return;
    if (action.kind === "riichi") {
      if (!canDiscard || !game.riichiDiscards.length) return;
      toggleRiichiDeclaration(false);
    } else if (action.kind === "tsumo") {
      if (!canDiscard || !game.canTsumo) return;
      setPendingRevision(game.revision);
      onTsumo(game.revision);
    } else if (action.kind === "kita") {
      if (!canDiscard || !game.canKita) return;
      setPendingRevision(game.revision);
      onKita(game.revision);
    } else if (!game.calls && action.kind === "kan") {
      const option = game.selfKans[action.index];
      if (!canDiscard || !option) return;
      setPendingRevision(game.revision);
      onKan(option.kind, option.tile, game.revision);
    } else if (game.calls) {
      const options = game.calls.options.find((item) => item.seat === action.seat);
      if (!options) return;
      if (action.kind !== "pass" && options.choices[action.index]?.kind !== action.kind) return;
      setPendingRevision(game.revision);
      onCall(action.seat, action.kind === "pass" ? null : action.index, game.revision);
    } else return;
    setSelectedAction(null);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (spectator) return;
      if (event.isComposing || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (event.key === "Enter") {
        if (currentAction) {
          event.preventDefault();
          executeAction(currentAction);
          return;
        }
        if (target instanceof HTMLButtonElement && !target.classList.contains("hand-tile")) return;
        if (selectedTile?.seat !== selectedSeat || selectedTile.revision !== game.revision || !discardAllowed(selectedTile.index)) return;
        event.preventDefault();
        discard(selectedTile.index);
        return;
      }
      if (event.key === "Escape" && declaringRiichi) {
        event.preventDefault();
        setDeclaring(null);
        setSelectedTile(null);
        return;
      }
      const kind = actionKeys[event.code];
      if (kind && canAct) {
        const options = game.calls?.options.find((item) => item.seat === selectedSeat);
        let indices: number[] = [];
        if (options) {
          indices = kind === "pass" ? [0] : options.choices.flatMap((choice, index) => choice.kind === kind ? [index] : []);
        } else if (!game.calls && canDiscard) {
          if (kind === "riichi" && game.riichiDiscards.length) indices = [0];
          else if (kind === "tsumo" && game.canTsumo) indices = [0];
          else if (kind === "kita" && game.canKita) indices = [0];
          else if (kind === "kan") indices = game.selfKans.map((_, index) => index);
        }
        if (!indices.length) return;
        event.preventDefault();
        setDeclaring(null);
        setSelectedTile(null);
        setSelectedAction((previous) => {
          const currentIndex = previous?.seat === selectedSeat && previous.revision === game.revision && previous.kind === kind
            ? indices.indexOf(previous.index) : -1;
          return { seat: selectedSeat, revision: game.revision, kind, index: indices[(currentIndex + 1) % indices.length] };
        });
        return;
      }
      if (!canDiscard || !selected?.hand) return;
      const index = event.key === "[" ? selected.hand.length : event.key === "\\" ? 12 : handKeys.indexOf(event.code);
      if (index < 0 || (event.key === "[" && selected.drawn === null) ||
        (event.key !== "[" && index >= selected.hand.length)) return;
      if (!discardAllowed(index)) return;
      event.preventDefault();
      setSelectedAction(null);
      setSelectedTile({ seat: selectedSeat, revision: game.revision, index, source: "keyboard" });
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const doraIndicators = [...game.doraIndicators, ...(game.honki?.uraIndicators ?? [])];
  const doraTile = (tile: number) => doraIndicators.some((indicator) => doraNext(indicator) === tileType(tile));
  if (game.finished) {
    const round = game.match?.round ?? game.honki?.round;
    const roundLabel = round === undefined ? "" :
      `${winds[Math.floor(round / game.seats.length) % winds.length]}${round % game.seats.length + 1}局`;
    const winners = game.result?.winners ?? [];
    const abortiveSeat = game.abortiveDraw?.seat;
    const scores = game.match?.scores ?? game.honki?.scores;
    const chomboTile = game.honki?.chomboTile ?? null;
    const standings = scores?.map((score, index) => ({ score, seat: game.seats[index], wind: winds[index], seatIndex: index }))
      .sort((a, b) => b.score - a.score);
    const isMatchFinished = Boolean(game.match?.finished);
    const title = isMatchFinished ? "対局結果" : "局結果";
    const outcome = game.result
      ? `${winners.map((index) => `${winds[index]}家・${game.seats[index].player.name}`).join("・")}の${game.result.kind === "ron" ? "ロン" : "ツモ"}`
      : game.abortiveDraw
        ? `${abortiveDrawNames[game.abortiveDraw.reason]}で流局しました。`
        : game.honki?.chombo.length
          ? "チョンボ"
          : "流局";
    const canContinueHonki = Boolean(game.honki?.chombo.length && room.hostId === player.id && onContinueHonki);
    const canContinueMatch = Boolean(game.match?.canContinue && room.hostId === player.id && onNextHand);

    return (
      <main className="game-page combo-game-page">
        <header className="game-header">
          <button className="back-button" onClick={onLeave}><span aria-hidden="true">←</span> {spectator ? "観戦を終了" : "ルームを退出"}</button>
          <div className="game-brand"><span>雀</span> MARIMO麻雀</div>
          <div className="preview-badge"><span /> {modeName}</div>
        </header>
        <section className="combo-match-result" aria-labelledby="match-result-title">
          <div className="combo-match-result-heading">
            <p className="eyebrow"><span /> {isMatchFinished ? "MATCH RESULT" : "HAND RESULT"}</p>
            <h1 id="match-result-title">{title}</h1>
            <p className="combo-result-round">{room.name}{roundLabel ? ` ・ ${roundLabel}` : ""}</p>
          </div>
          <div className="combo-result-outcome" role="status">
            <span>{game.result?.kind === "ron" ? "ロン和了" : game.result?.kind === "tsumo" ? "ツモ和了" : "対局終了"}</span>
            <strong>{outcome}</strong>
            {game.result?.kind === "ron" && game.result.from !== null && (
              <small>{winds[game.result.from]}家から</small>
            )}
          </div>

          {game.result && winners.map((index) => {
            const winner = game.seats[index];
            const tiles = [
              ...(winner.hand ?? []),
              ...(game.result!.kind === "ron"
                ? [game.result!.tile]
                : winner.drawn === null ? [] : [winner.drawn]),
            ];
            return (
              <article className="combo-result-winner" key={index}>
                <h2>{winds[index]}家・{winner.player.name}</h2>
                {game.scoring[index] && (
                  <>
                    <div className="combo-result-yaku" aria-label="成立した役">
                      {game.scoring[index].yaku.map((item, yakuIndex) => (
                        <span key={`${item.name}-${yakuIndex}`}>{item.name}<b>{item.han}翻</b></span>
                      ))}
                    </div>
                    <p className="combo-result-total">
                      {game.scoring[index].han}翻 / {game.scoring[index].fu}符
                      <strong>{game.scoring[index].points.toLocaleString()}点</strong>
                    </p>
                  </>
                )}
                {game.result!.raisePot !== undefined && (
                  <p className="combo-result-total">供託 {game.result!.raisePot.toLocaleString()}点 / 翻ボーナス +{game.result!.raiseBonusHan ?? 0}翻</p>
                )}
                <div className="combo-result-hand" aria-label={`${winds[index]}家の和了手牌`}>
                  {tiles.map((tile, tileIndex) => (
                    <span className={`game-tile combo-result-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={tileData(tile).label} key={tileIndex}>
                      <TileFace tile={tileData(tile)} />
                    </span>
                  ))}
                  {[...winner.melds].reverse().map((meld, meldIndex) => (
                    <span className="combo-result-meld" aria-label={callNames[meld.kind]} key={meldIndex}>
                      {meld.tiles.map((tile, tileIndex) => tile === null || (meld.kind === "ankan" && (tileIndex === 0 || tileIndex === 3))
                        ? <span className="combo-result-back" aria-label="裏向きの牌" key={tileIndex} />
                        : <span className={`game-tile combo-result-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={tileData(tile).label} key={tileIndex}><TileFace tile={tileData(tile)} /></span>)}
                    </span>
                  ))}
                </div>
              </article>
            );
          })}

          {game.abortiveDraw && abortiveSeat !== null && abortiveSeat !== undefined && (
            <div className="combo-result-winner">
              <h2>{abortiveDrawNames[game.abortiveDraw.reason]}（{winds[abortiveSeat]}家）</h2>
              <div className="combo-result-hand" aria-label="九種九牌の手牌">
                {[...(game.seats[abortiveSeat].hand ?? []),
                  ...(game.seats[abortiveSeat].drawn === null ? [] : [game.seats[abortiveSeat].drawn!])]
                  .map((tile, index) => <span className="game-tile combo-result-tile" role="img" aria-label={tileData(tile).label} key={index}><TileFace tile={tileData(tile)} /></span>)}
              </div>
            </div>
          )}

          {game.honki?.chombo.map((index) => (
            <article className="combo-result-winner" key={index}>
              <h2>{winds[index]}家・{game.seats[index].player.name}</h2>
              <p>{index === 0 ? "罰符：各子に4,000点" : "罰符：親に4,000点、他の子に各2,000点"}</p>
              <div className="combo-result-yaku" aria-label="チョンボの役">
                {game.scoring[index]?.yaku.map((item, yakuIndex) => <span key={`${item.name}-${yakuIndex}`}>{item.name}<b>{item.han}翻</b></span>)}
              </div>
              <div className="combo-result-hand" aria-label={`${winds[index]}家のチョンボ時の手牌`}>
                {[...(game.seats[index].hand ?? []),
                  ...(game.seats[index].drawn === null
                    ? chomboTile === null ? [] : [chomboTile]
                    : [game.seats[index].drawn])]
                  .map((tile, tileIndex) => <span className="game-tile combo-result-tile" role="img" aria-label={tileData(tile).label} key={tileIndex}><TileFace tile={tileData(tile)} /></span>)}
              </div>
            </article>
          ))}

          {standings && (
            <section className={`combo-result-standings${isMatchFinished ? " combo-result-final-window" : ""}`} aria-label={isMatchFinished ? "最終順位" : "現在の持ち点"}>
              <h2>{isMatchFinished ? "最終順位" : "現在の持ち点"}</h2>
              {standings.map(({ score, seat, wind }, index) => (
                <div className={`combo-result-standing${seat.player.id === player.id ? " combo-result-standing-you" : ""}`} key={seat.player.id}>
                  <strong className="combo-result-rank">{index + 1}</strong>
                  <span className="score-wind">{wind}</span>
                  <span>{seat.player.name}{seat.player.id === player.id ? "（あなた）" : ""}</span>
                  <strong className="combo-result-score">{score.toLocaleString()}点</strong>
                </div>
              ))}
              {isMatchFinished && (
                <div className="combo-final-settlement" aria-label="ウマ・オカ・焼き鳥精算">
                  {standings.map(({ score, seat, wind, seatIndex }, rankIndex) => {
                    const uma = [room.settings.umaTop, room.settings.umaSecond, room.settings.umaThird, room.settings.umaFourth][rankIndex] ?? 0;
                    const oka = (score - room.settings.oka) / 1000;
                    const yakitori = room.settings.yakitoriEnabled && (game.match?.yakitori?.[seatIndex] ?? true)
                      ? -room.settings.yakitoriPenalty / 1000
                      : 0;
                    const total = uma + oka + yakitori;
                    const formatPoints = (points: number) => `${points >= 0 ? "+" : ""}${Number.isInteger(points) ? points : points.toFixed(1)}pt`;
                    return (
                      <div className={`combo-final-settlement-row${seat.player.id === player.id ? " combo-final-settlement-you" : ""}`} key={seat.player.id}>
                        <strong>{rankIndex + 1}位 {wind}・{seat.player.name}</strong>
                        <span>ウマ {formatPoints(uma)}</span>
                        <span>オカ {formatPoints(oka)}</span>
                        {room.settings.yakitoriEnabled && <span>焼き鳥 {formatPoints(yakitori)}</span>}
                        <strong>合計 {formatPoints(total)}</strong>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          <div className="combo-result-actions">
            {room.hostId === player.id ? (
              <>
                {canContinueMatch && <button className="create-button" type="button" disabled={paused} onClick={() => onNextHand?.(game.revision)}>次の局を開始</button>}
                {canContinueHonki && <button className="create-button" type="button" disabled={paused} onClick={() => onContinueHonki?.(game.revision)}>次の局を開始</button>}
                <button className="create-button" type="button" disabled={paused} onClick={onEnd}>待機画面に戻る</button>
              </>
            ) : (
              <p className="preview-notice">ホストの操作をお待ちください。ルームを退出することもできます。</p>
            )}
          </div>
        </section>
      </main>
    );
  }

  if (!selected || (!spectator && selected.player.id !== player.id) || !selected.hand) {
    return <main className="game-page"><p className="lobby-error" role="alert">自分の手牌を表示できません。</p><button className="back-button" onClick={onLeave}>ルームを退出</button></main>;
  }
  const hand = selected.hand;
  const drawnFace = selected.drawn === null ? null : tileData(selected.drawn);

  return (
    <main className="game-page combo-game-page">
      <header className="game-header">
        <button className="back-button" onClick={onLeave}><span aria-hidden="true">←</span> {spectator ? "観戦を終了" : "退出して対局を終了"}</button>
        <div className="game-brand"><span>雀</span> MARIMO麻雀</div>
        <div className="preview-badge"><span /> {modeName}</div>
      </header>
      <div className="game-layout combo-layout">
        <section className="combo-controls" aria-labelledby="combo-title">
          <div className="game-heading">
            <div>
              <p className="eyebrow"><span /> {normal ? "MAHJONG" : "COMBO MAHJONG"}</p>
              <h1 id="combo-title">{room.name} <span>{modeName}</span></h1>
            </div>
          </div>
          {spectator && onSpectatorPerspective && <SpectatorControls names={game.seats.map((seat) => seat.player.name)} perspective={game.spectatorPerspective!} connected={connected} onChange={onSpectatorPerspective} autoFollowTurn={autoFollowTurn} onAutoFollowTurnChange={setAutoFollowTurn} />}
          {ownSeats.length > 1 && <div className="combo-switch" role="group" aria-label="操作する席">
            {ownSeats.map((index) => (
              <button key={index} type="button" aria-pressed={selectedSeat === index} onClick={() => setSelectedSeat(index)}>
                {winds[index]}家{!game.finished && game.turn === index ? "（手番）" : ""}
              </button>
            ))}
          </div>}
          {error && <p className="lobby-error" role="alert">{error}</p>}
          <p className="combo-status" role="status">
            {!connected ? "接続が切れました。再接続しています。" :
              game.pausedForDisconnect ? "プレイヤーの接続が切れています。対局を一時停止します。" :
                game.finished ? game.result ? `${game.result.winners.map((seat) => `${winds[seat]}家`).join("・")}の${game.result.kind === "ron" ? "ロン" : "ツモ"}です。` : game.abortiveDraw ? `${abortiveDrawNames[game.abortiveDraw.reason]}で流局しました。` : "牌がなくなったため対局を終了しました。" :
                  spectator ? `観戦中：${winds[game.turn]}家・${active.player.name}の手番です。` :
                  game.calls ? game.calls.options.length ? "操作を選んでください。同じキーを再度押すと候補を切り替えます。" : "他の席の選択を待っています。" :
                  declaringRiichi ? `${declaring.open ? "オープン立直" : "リーチ"}する牌を選んでください。Escで取り消せます。` :
                  game.openMahjong?.pending ? "リーチ中の無駄づもです。公開する牌を1つ選んでください（カンした牌は選べません）。" :
                  active.player.id !== player.id ? `${winds[game.turn]}家・${active.player.name}の打牌を待っています。` :
                    selectedSeat !== game.turn ? `${winds[game.turn]}家の手番です。${winds[game.turn]}家に切り替えてください。` :
                      `${winds[game.turn]}家の手番です。捨てる牌を選んでください。`}
          </p>
          {game.disconnected.length > 0 && !game.pausedForDisconnect && <p className="combo-status">接続が切れたプレイヤーがいます。対局を続行します。</p>}
          {game.timeLimit && <p className="combo-status" role="timer">残り {Math.max(0, Math.ceil((game.timeLimit.deadline - Math.max(now + clockOffset, game.timeLimit.pauseUntil ?? now + clockOffset)) / 1000))} 秒</p>}
        </section>
        <section className="game-main combo-table" aria-label="麻雀卓">
          <div className="mahjong-board combo-board" aria-label={`${winds[selectedSeat]}家から見た麻雀卓`}>
            <div className="board-inset" aria-hidden="true" />
            {game.seats.map((seat, index) => {
              const position = boardPositions[(index - selectedSeat + boardPositions.length) % boardPositions.length];
              return (
                <div className={`board-player player-${position} ${!game.finished && game.turn === index ? "combo-player-active" : ""}`} key={index}>
                  {seat.player.id === player.id ? (
                    <button type="button" className="player-wind" aria-label={`${winds[index]}家の視点に切り替え`} aria-pressed={selectedSeat === index} onClick={() => setSelectedSeat(index)}>{winds[index]}</button>
                  ) : <span className="player-wind">{winds[index]}</span>}
                  <span className="player-info"><span className="player-name" title={seat.player.name}>{seat.player.name}{seat.player.id === player.id ? "（あなた）" : ""}{seat.openRiichi ? "・オープン立直" : seat.riichi ? "・リーチ" : ""}</span></span>
                </div>
              );
            })}
            {game.seats.length === 3 && (
              <div className={`board-player player-${boardPositions[((3 - (game.match?.seatCycle ?? 0)) - selectedSeat + boardPositions.length) % boardPositions.length]} sanma-empty-seat`} aria-label="空席">
                <span className="player-wind">空</span>
                <span className="player-info"><span className="player-name">空席</span></span>
              </div>
            )}
            {game.seats.map((seat, index) => {
              const position = boardPositions[(index - selectedSeat + boardPositions.length) % boardPositions.length];
              return (
                <div className={`combo-melds combo-melds-${position}`} key={index} aria-label={`${winds[index]}家の副露${seat.kita ? `・抜き北${seat.kita}枚` : ""}`}>
                  {[...seat.melds].reverse().map((meld, meldIndex) => (
                    <div className="combo-meld" key={meldIndex} aria-label={`${callNames[meld.kind]}${meld.from === null ? "" : `（${winds[meld.from]}家から）`}`}>
                      {meld.tiles.map((tile, tileIndex) => (
                        tile === null || (meld.kind === "ankan" && (tileIndex === 0 || tileIndex === 3))
                          ? <span className="combo-meld-back" aria-label="裏向きの牌" key={tileIndex} />
                          : <span className={meld.calledIndex === tileIndex ? "combo-called" : ""} key={tileIndex}>
                          <span className={`game-tile combo-meld-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${tileData(tile).label}${meld.calledIndex === tileIndex ? "（鳴いた牌）" : ""}`}><TileFace tile={tileData(tile)} /></span>
                            </span>
                      ))}
                    </div>
                  ))}
                  {seat.kita > 0 && (
                    <div className="combo-meld combo-kita" aria-label={`${winds[index]}家の抜き北`}>
                      {Array.from({ length: seat.kita }, (_, offset) => seat.kita - offset - 1).map((kitaIndex) => (
                        <span className="game-tile combo-meld-tile" role="img" aria-label="北（抜き北）" key={kitaIndex}><TileFace tile={tileData(30)} /></span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {game.seats.map((seat, index) => {
              if (index === selectedSeat) return null;
              const position = boardPositions[(index - selectedSeat + boardPositions.length) % boardPositions.length];
              if (seat.player.id === player.id || (spectator && seat.hand !== null)) {
                const sideHand = seat.hand;
                if (!sideHand) {
                  return <div className={`combo-side-hand combo-side-hand-${position}`} role="alert" key={index}>{winds[index]}家の手牌を表示できません。</div>;
                }
                const ronTile = game.result?.kind === "ron" && game.result.winners.includes(index) ? game.result.tile : null;
                const tiles = [...sideHand, ...(seat.drawn === null ? [] : [seat.drawn]), ...(ronTile === null ? [] : [ronTile])];
                return (
                  <div className={`combo-side-hand combo-side-hand-${position}`} aria-label={`${winds[index]}家の手牌`} key={index}>
                    {tiles.map((tile, tileIndex) => {
                      const face = tileData(tile);
                      const isDrawn = seat.drawn !== null && tileIndex === sideHand.length;
                      const isRevealed = seat.revealed.includes(tile);
                      return (
                        <span className={`game-tile combo-side-tile ${isDrawn ? "combo-side-drawn" : ""}${isRevealed ? " combo-open-revealed" : ""}${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${face.label}${isDrawn ? "（ツモ牌）" : ""}${isRevealed ? "（公開済み）" : ""}`} key={tileIndex}>
                          <span className="combo-side-face"><TileFace tile={face} /></span>
                        </span>
                      );
                    })}
                  </div>
                );
              }
              return (
                <div className={`hidden-hand hidden-${position}`} key={index} aria-label={`${winds[index]}家の手牌${seat.openRiichi ? "（オープン立直）" : seat.revealed.length ? "（一部公開）" : "は非表示"}`}>
                  {seat.revealed.map((tile, tileIndex) => (
                    <span className={`game-tile combo-open-revealed${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${winds[index]}家 ${tileData(tile).label}（公開済み）`} key={`revealed-${tileIndex}`}><TileFace tile={tileData(tile)} /></span>
                  ))}
                  {Array.from({ length: Math.max(0, seat.handCount + (seat.hasDrawn ? 1 : 0) - seat.revealed.length) }, (_, tileIndex) => <span key={`hidden-${tileIndex}`} />)}
                </div>
              );
            })}
            {game.seats.map((seat, index) => {
              const position = boardPositions[(index - selectedSeat + boardPositions.length) % boardPositions.length];
              return (
                <div className={`discard-row discard-${position}`} key={index} aria-label={`${winds[index]}家の捨て牌`}>
                  {seat.river.map((discard, tileIndex) => {
                    const face = tileData(discard.tile);
                    return <span className={`game-tile discard-tile${seat.riichiDiscard === tileIndex ? " combo-riichi-discard" : ""}${discard.tsumoCut ? " combo-tsumo-cut-discard" : ""}${discard.called ? " combo-called-discard" : ""}${doraTile(discard.tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${face.label}${seat.riichiDiscard === tileIndex ? "（リーチ宣言牌）" : ""}${discard.tsumoCut ? "（ツモ切り）" : ""}${discard.called ? "（鳴かれた牌）" : ""}`} key={tileIndex}><TileFace tile={face} /></span>;
                  })}
                </div>
              );
            })}
            <div className="round-center">
              <span className="center-label">{normal ? "MAHJONG" : "COMBO"}</span>
              <strong>{winds[selectedSeat]}家</strong>
              <span className="center-line" />
              <span>{game.finished ? "対局終了" : `${winds[game.turn]}家の手番`}</span>
              {game.seats.some((seat) => seat.riichi) && <span className="combo-riichi-stick">リーチ棒 {game.seats.filter((seat) => seat.riichi).length}</span>}
            </div>
            {!spectator && ((game.calls && game.calls.options.length > 0) || (!game.calls && selectedSeat === game.turn &&
              (game.selfKans.length > 0 || game.riichiDiscards.length > 0 || game.canTsumo || game.canAbortNineTerminals || game.canKita))) && (
              <div className="combo-board-actions" role="region" aria-label="卓上の対局操作">
                {game.calls && game.calls.options.map(({ seat, choices }) => (
                  <div className="combo-actions" role="group" key={seat} aria-label={`${winds[seat]}家の鳴き`}>
                    <p>{winds[seat]}家：{winds[game.calls!.from]}家の{game.calls!.source === "kan" ? "カン牌" : "捨て牌"} {tileData(game.calls!.tile).label}への操作</p>
                    {choices.map((choice, index) => (
                      <button type="button" disabled={!canAct} key={index} aria-pressed={currentAction?.seat === seat && currentAction.kind === choice.kind && currentAction.index === index} onClick={() => { setPendingRevision(game.revision); onCall(seat, index, game.revision); }}>
                        {callNames[choice.kind]} [{choice.kind === "pon" ? "I" : choice.kind === "chi" ? "O" : choice.kind === "kan" ? "P" : "J"}]{choice.tiles.length > 0 && `（${choice.tiles.map((tile) => tileData(tile).label).join("・")}）`}
                      </button>
                    ))}
                    <button type="button" disabled={!canAct} aria-pressed={currentAction?.seat === seat && currentAction.kind === "pass"} onClick={() => { setPendingRevision(game.revision); onCall(seat, null, game.revision); }}>見送る [N]</button>
                  </div>
                ))}
                {!game.calls && selectedSeat === game.turn && (
                  <div className="combo-actions" role="group" aria-label="対局操作">
                    {game.riichiDiscards.length > 0 && (
                      <button type="button" disabled={!canAct} aria-pressed={(declaringRiichi && !declaring.open) || currentAction?.kind === "riichi"} onClick={() => { setSelectedAction(null); toggleRiichiDeclaration(false); }}>リーチ [U]</button>
                    )}
                    {room.settings.openRiichi && game.riichiDiscards.length > 0 && (
                      <button type="button" disabled={!canAct} aria-pressed={declaringRiichi && declaring.open} onClick={() => { setSelectedAction(null); toggleRiichiDeclaration(true); }}>オープン立直</button>
                    )}
                    {declaringRiichi && room.mode === "raise" && (
                      <label className="combo-raise-select">
                        今回のリーチ供託額
                        <select value={raiseStake} onChange={(event) => setRaiseStake(Number(event.currentTarget.value))}>
                          {RAISE_STAKES.map((stake) => (
                            <option value={stake} key={stake} disabled={stake > (game.match?.scores[selectedSeat] ?? 0)}>
                              {stake.toLocaleString()}点（+{getRaiseBonusHan(stake)}翻）
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {game.selfKans.map((option) => (
                      <button type="button" key={`${option.kind}-${option.tile}`} disabled={!canAct} aria-pressed={currentAction?.kind === "kan" && game.selfKans[currentAction.index] === option} onClick={() => { setPendingRevision(game.revision); onKan(option.kind, option.tile, game.revision); }}>
                        {callNames[option.kind]} [P]（{tileData(option.tile).label}）
                      </button>
                    ))}
                    {game.canTsumo && <button type="button" disabled={!canAct} aria-pressed={currentAction?.kind === "tsumo"} onClick={() => { setPendingRevision(game.revision); onTsumo(game.revision); }}>ツモ [K]</button>}
                    {game.canKita && <button type="button" disabled={!canAct} aria-pressed={currentAction?.kind === "kita"} onClick={() => { setPendingRevision(game.revision); onKita(game.revision); }}>北抜き [L]</button>}
                    {game.canAbortNineTerminals && <button type="button" disabled={!canAct} onClick={() => { setPendingRevision(game.revision); onAbortNineTerminals(game.revision); }}>九種九牌で流局</button>}
                  </div>
                )}
              </div>
            )}
            <div className="own-hand" aria-label={`${winds[selectedSeat]}家の手牌`}>
              {hand.map((tile, index) => {
                const face = tileData(tile);
                const revealed = selected.revealed.includes(tile);
                return spectator ? (
                  <span className={`game-tile hand-tile spectator-tile${revealed ? " combo-open-revealed" : ""}${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${winds[selectedSeat]}家 ${face.label}${revealed ? "（公開済み）" : ""}`} key={index}><TileFace tile={face} /></span>
                ) : (
                  <button type="button" data-sound="none" className={`game-tile hand-tile${revealed ? " combo-open-revealed" : ""}${doraTile(tile) ? " combo-dora-tile" : ""}${selectedTile?.seat === selectedSeat && selectedTile.revision === game.revision && selectedTile.index === index ? " tile-selected" : ""}`} key={index} disabled={!discardAllowed(index)} aria-label={`${winds[selectedSeat]}家 ${face.label}${revealed ? "（公開済み）" : "を捨てる"}`} aria-pressed={selectedTile?.seat === selectedSeat && selectedTile.revision === game.revision && selectedTile.index === index} onClick={() => selectOrDiscard(index)}>
                    <TileFace tile={face} />
                  </button>
                );
              })}
              {drawnFace && (spectator ? (
                <span className={`game-tile hand-tile drawn-tile spectator-tile${doraTile(selected.drawn!) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${winds[selectedSeat]}家 ツモ牌 ${drawnFace.label}`}><TileFace tile={drawnFace} /></span>
              ) : (
                <button type="button" data-sound="none" className={`game-tile hand-tile drawn-tile${doraTile(selected.drawn!) ? " combo-dora-tile" : ""}${selectedTile?.seat === selectedSeat && selectedTile.revision === game.revision && selectedTile.index === hand.length ? " tile-selected" : ""}`} disabled={!discardAllowed(hand.length)} aria-label={`${winds[selectedSeat]}家 ツモ牌 ${drawnFace.label}を捨てる`} aria-pressed={selectedTile?.seat === selectedSeat && selectedTile.revision === game.revision && selectedTile.index === hand.length} onClick={() => selectOrDiscard(hand.length)}>
                  <TileFace tile={drawnFace} />
                </button>
              ))}
              {game.result?.kind === "ron" && game.result.winners.includes(selectedSeat) && (
                <span className={`game-tile hand-tile drawn-tile${doraTile(game.result.tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={`${winds[selectedSeat]}家 ロン牌 ${tileData(game.result.tile).label}`}>
                  <TileFace tile={tileData(game.result.tile)} />
                </span>
              )}
            </div>
          </div>
          <div className="board-caption"><span><i /> {normal ? "MAHJONG" : "COMBO GAME"}</span><span>{spectator ? "観戦中" : isMobile ? "同じ牌を２回タップして捨てます" : <>1〜¥・[で牌、U/I/O/P・J/K{room.mode === "three" || (room.mode === "stack" && room.capacity === 3) ? "/L" : ""}で操作を選択しEnterで決定</>}</span></div>
          {game.abortiveDraw && (
            <section className="combo-result" aria-label="流局結果">
              <div className="info-title"><span>流局</span><span>RESULT</span></div>
              <p>{abortiveDrawNames[game.abortiveDraw.reason]}{game.abortiveDraw.seat === null ? "" : `（${winds[game.abortiveDraw.seat]}家）`}</p>
              {game.abortiveDraw.seat !== null && (
                <div className="combo-result-hand" aria-label="九種九牌の手牌">
                  {[...game.seats[game.abortiveDraw.seat].hand ?? [], ...(game.seats[game.abortiveDraw.seat].drawn === null ? [] : [game.seats[game.abortiveDraw.seat].drawn!])].map((tile, index) => (
                    <span className={`game-tile combo-result-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={tileData(tile).label} key={index}><TileFace tile={tileData(tile)} /></span>
                  ))}
                </div>
              )}
            </section>
          )}
          {game.honki && game.honki.chombo.length > 0 && (
            <section className="combo-result" aria-label="チョンボ結果">
              <div className="info-title"><span>チョンボ</span><span>RESULT</span></div>
              <p>{game.honki.chombo.includes(0) ? "親が流れます。" : "同じ局をやり直します。"}</p>
              {game.honki.chombo.map((index) => {
                const seat = game.seats[index];
                const tiles = [...seat.hand ?? [], ...(seat.drawn === null ? [game.honki!.chomboTile!] : [seat.drawn])];
                return (
                  <div key={index}>
                    <p>{winds[index]}家・{seat.player.name}：{game.scoring[index]?.han ?? 0}翻</p>
                    <p>{index === 0 ? "罰符：各子に4,000点" : "罰符：親に4,000点、他の子に各2,000点"}</p>
                    <div className="combo-result-scoring">
                      {game.scoring[index]?.yaku.map((item, yakuIndex) => <span key={`${item.name}-${yakuIndex}`}>{item.name}<b>{item.han}翻</b></span>)}
                    </div>
                    <div className="combo-result-hand">
                      {tiles.map((tile, tileIndex) => <span className={`game-tile combo-result-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={tileData(tile).label} key={tileIndex}><TileFace tile={tileData(tile)} /></span>)}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
          {game.result && (
            <section className="combo-result" aria-label="和了結果">
              <div className="info-title"><span>{game.result.kind === "ron" ? "ロン" : "ツモ"}</span><span>RESULT</span></div>
              {game.result.winners.map((index) => {
                const winner = game.seats[index];
                const tiles = [...winner.hand ?? [], ...(game.result!.kind === "ron" ? [game.result!.tile] : winner.drawn === null ? [] : [winner.drawn])];
                return (
                  <div key={index}>
                    <p>{winds[index]}家・{winner.player.name}{game.result!.from === null ? "" : `（${winds[game.result!.from]}家から）`}</p>
                    {game.scoring[index] && (
                      <div className="combo-result-scoring" aria-label="役・符・点数">
                        {game.scoring[index].yaku.map((item, yakuIndex) => (
                          <span key={`${item.name}-${yakuIndex}`}>{item.name}<b>{item.han}翻</b></span>
                        ))}
                        <strong>{game.scoring[index].han}翻 / {game.scoring[index].fu}符 / {game.scoring[index].points.toLocaleString()}点</strong>
                      </div>
                    )}
                    <div className="combo-result-hand" aria-label={`${winds[index]}家の和了手牌`}>
                      {tiles.map((tile, tileIndex) => <span className={`game-tile combo-result-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={tileData(tile).label} key={tileIndex}><TileFace tile={tileData(tile)} /></span>)}
                      {[...winner.melds].reverse().map((meld, meldIndex) => (
                        <span className="combo-result-meld" aria-label={callNames[meld.kind]} key={meldIndex}>
                          {meld.tiles.map((tile, tileIndex) => tile === null || (meld.kind === "ankan" && (tileIndex === 0 || tileIndex === 3))
                            ? <span className="combo-result-back" aria-label="裏向きの牌" key={tileIndex} />
                            : <span className={`game-tile combo-result-tile${doraTile(tile) ? " combo-dora-tile" : ""}`} role="img" aria-label={tileData(tile).label} key={tileIndex}><TileFace tile={tileData(tile)} /></span>)}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </section>
          )}
        </section>
        <aside className="game-sidebar" aria-label="対局情報">
          <div className="sidebar-heading"><p className="eyebrow">TABLE INFORMATION</p><h2>卓の情報</h2></div>
          {room.privateRoom && <div className="info-block"><PrivateRoomInfo privateRoom={room.privateRoom} /></div>}
          <div className="info-block">
            <div className="info-title"><span>ドラ表示牌</span><span>DORA INDICATORS</span></div>
            {game.honki && <p className="combo-remaining">{winds[Math.floor(game.honki.round / room.capacity) % 4]}{game.honki.round % room.capacity + 1}局</p>}
            {game.match && <p className="combo-remaining">
              {winds[Math.floor(game.match.round / game.seats.length) % 4]}{game.match.round % game.seats.length + 1}局・{game.match.honba}本場
              {game.match.length === "east" ? "（東風戦）" : "（半荘戦）"}
            </p>}
            {game.honki && game.honki.riichiPot > 0 && <p className="combo-remaining">リーチ供託 {game.honki.riichiPot.toLocaleString()}点</p>}
            {game.match && game.match.riichiPot > 0 && <p className="combo-remaining">リーチ供託 {game.match.riichiPot.toLocaleString()}点</p>}
            <div className="combo-indicators" aria-label="ドラ表示牌">
              {game.doraIndicators.map((tile, index) => (
                <span className="game-tile combo-indicator-tile" role="img" aria-label={tileData(tile).label} key={index}><TileFace tile={tileData(tile)} /></span>
              ))}
            </div>
            {game.honki && game.honki.uraIndicators.length > 0 && (
              <>
                <div className="info-title"><span>裏ドラ表示牌</span><span>URA DORA</span></div>
                <div className="combo-indicators" aria-label="裏ドラ表示牌">
                  {game.honki.uraIndicators.map((tile, index) => <span className="game-tile combo-indicator-tile" role="img" aria-label={tileData(tile).label} key={index}><TileFace tile={tileData(tile)} /></span>)}
                </div>
              </>
            )}
            <p className="combo-remaining">残り {game.remainingTiles} 牌</p>
            {game.raise && (
              <p className="combo-remaining">
                レイズ供託合計 {game.raise.pot.toLocaleString()}点
              </p>
            )}
            {game.raiseResult && (
              <p className="combo-remaining">
                和了供託 {game.raiseResult.pot.toLocaleString()}点 / 翻ボーナス +{game.raiseResult.bonusHan}翻
              </p>
            )}
          </div>
          <div className="info-block">
            <div className="info-title"><span>参加者</span><span>PLAYERS</span></div>
            {game.seats.map((seat, index) => (
              <div className={`score-row ${seat.player.id === player.id ? "score-you" : ""}`} key={index}>
                <span className="score-wind">{winds[index]}</span><span>{seat.player.name}{seat.player.id === player.id ? "（あなた）" : ""}</span>
                <span>{game.honki ? `${game.honki.scores[index].toLocaleString()}点 ` : game.match ? `${game.match.scores[index].toLocaleString()}点 ` : ""}{seat.riichi ? "リーチ" : !game.finished && game.turn === index ? "手番" : ""}{seat.kita > 0 ? ` 北抜き ${seat.kita}枚` : ""}</span>
              </div>
            ))}
          </div>
          {game.finished && room.hostId === player.id && <div className="info-block">
            {game.match?.canContinue && <button className="create-button" type="button" disabled={paused || !onNextHand} onClick={() => onNextHand?.(game.revision)}>次の局を開始</button>}
            {!game.match && game.honki && game.honki.chombo.length > 0 && <button className="create-button" type="button" disabled={paused} onClick={() => onContinueHonki?.(game.revision)}>次の局を開始</button>}
            {game.match?.finished && <p className="combo-status">対局終了。最終持ち点を確認してください。</p>}
            <button className="create-button" type="button" disabled={paused} onClick={onEnd}>待機画面に戻る</button>
          </div>}
          {game.finished && room.hostId !== player.id && <p className="preview-notice">ホストが待機画面に戻るまでお待ちください。</p>}
          <p className="preview-notice">U: リーチ、I: ポン、O: チー、P: カン、J: ロン、K: ツモ、N: 見送り{room.mode === "three" ? "、L: 北抜き" : ""}。同じキーで候補を切り替え、Enterで決定します。{room.mode === "honki" ? "役満・数え役満のみ和了できます。" : ""}フリテン時はロンできません。</p>
        </aside>
      </div>
    </main>
  );
}
