import type { Player } from "./lobby";
import { RED_FIVES, hasWinningYaku, isThirteenOrphans, isWinningHand, scoreWinningHand, tileType, waitingTiles, type WinScore } from "./hand";
import { scoreHonki, type HonkiScore } from "./honkiScore";
import type { MatchLength, TableSettings } from "../../web/src/tableSettings";
import { getRaiseBonusHan, RAISE_STAKES } from "../../web/src/raise";
export { RED_FIVES, tileType } from "./hand";
const FIVE_TYPES = [4, 13, 22] as const;

function sortTiles(a: number, b: number): number {
  return tileType(a) - tileType(b) || a - b;
}

type CallKind = "chi" | "pon" | "kan";
type Meld = { kind: CallKind | "ankan" | "kakan"; tiles: number[]; from: number | null; calledIndex: number | null };
type Seat = {
  player: Player;
  playerId: string;
  hand: number[];
  drawn: number | null;
  discards: number[];
  discardHistory: number[];
  river: { tile: number; tsumoCut: boolean; called: boolean }[];
  melds: Meld[];
  forbidden: number[];
  riichi: boolean;
  openRiichi: boolean;
  riichiDiscard: number | null;
  kita: number;
  revealed: number[];
  openPending: boolean;
  doubleRiichi: boolean;
  ippatsu: boolean;
  riichiStake: number | null;
  missedRon: boolean;
};
type CallOption = { kind: CallKind | "ron"; indices: number[]; tiles: number[]; forbidden: number[] };
type PendingCalls = {
  from: number;
  tile: number;
  kan?: SelfKan;
  options: Map<number, CallOption[]>;
  responses: Map<number, CallOption | null>;
};
type SelfKan = { kind: "ankan" | "kakan"; tile: number };
type AbortiveDraw = { reason: "nineTerminals" | "fourRiichi" | "fourWinds" | "fourKans"; seat: number | null };
export type MatchState = Pick<TableSettings,
  "matchLength" | "startingPoints" | "sanmaTsumoLoss" | "dealerTenpaiRepeat" | "agariYame" | "bust"> &
  Partial<Pick<TableSettings,
    "umaTop" | "umaSecond" | "umaThird" | "umaFourth" | "oka" | "yakitoriEnabled" | "yakitoriPenalty">> & {
  round: number;
  honba: number;
  riichiPot: number;
  scores: Record<string, number>;
  yakitori?: Record<string, boolean>;
  seatCycle?: number;
};
export type MatchView = {
  length: MatchLength;
  round: number;
  honba: number;
  riichiPot: number;
  scores: number[];
  yakitori?: boolean[];
  seatCycle?: number;
  finished: boolean;
  canContinue: boolean;
};

function compareCalls(a: [number, CallOption], b: [number, CallOption], from: number, seatCount: number): number {
  const priority = (choice: CallOption) => choice.kind === "ron" ? 0 : choice.kind === "chi" ? 2 : 1;
  return priority(a[1]) - priority(b[1]) ||
    (a[0] - from + seatCount) % seatCount - (b[0] - from + seatCount) % seatCount;
}

export interface ComboView {
  spectatorPerspective: number | "all" | null;
  seats: {
    player: Player;
    hand: number[] | null;
    drawn: number | null;
    handCount: number;
    hasDrawn: boolean;
    discards: number[];
    river: { tile: number; tsumoCut: boolean; called: boolean }[];
    melds: { kind: Meld["kind"]; tiles: (number | null)[]; from: number | null; calledIndex: number | null }[];
    forbidden: number[];
    riichi: boolean;
    openRiichi: boolean;
    riichiDiscard: number | null;
    kita: number;
    revealed: number[];
  }[];
  turn: number;
  revision: number;
  remainingTiles: number;
  doraIndicators: number[];
  finished: boolean;
  disconnected: string[];
  pausedForDisconnect: boolean;
  timeLimit: { deadline: number; pauseUntil: number | null; serverNow: number } | null;
  calls: { from: number; tile: number; source: "discard" | "kan"; options: { seat: number; choices: CallOption[] }[] } | null;
  selfKans: SelfKan[];
  riichiDiscards: number[];
  canTsumo: boolean;
  canAbortNineTerminals: boolean;
  canKita: boolean;
  abortiveDraw: AbortiveDraw | null;
  result: {
    kind: "ron" | "tsumo";
    winners: number[];
    from: number | null;
    tile: number;
    pot?: number;
    bonusHan?: number;
    raisePot?: number;
    raiseBonusHan?: number;
  } | null;
  event: { type: "discard" | "call" | "draw" | "pass" | "ron" | "tsumo"; drawn: boolean } | null;
  raise: { pot: number } | null;
  raiseResult: { pot: number; bonusHan: number } | null;
  openMahjong: { pending: boolean; candidates: number[] } | null;
  scoring: Record<number, WinScore>;
  honki: {
    round: number;
    scores: number[];
    riichiPot: number;
    chombo: number[];
    chomboTile: number | null;
    uraIndicators: number[];
  } | null;
  match: MatchView | null;
}

function randomBelow(limit: number): number {
  const max = 0x100000000 - (0x100000000 % limit);
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= max);
  return value[0] % limit;
}

function combinations(indices: number[], count: number): number[][] {
  if (count === 0) return [[]];
  return indices.flatMap((index, i) => combinations(indices.slice(i + 1), count - 1).map((rest) => [index, ...rest]));
}

export class ComboGame {
  private readonly wall: number[];
  private readonly deadWall: number[];
  private readonly seats: Seat[];
  private turn = 0;
  private revision = 0;
  private finished = false;
  private pending: PendingCalls | null = null;
  private event: ComboView["event"] = null;
  private result: ComboView["result"] = null;
  private abortiveDraw: AbortiveDraw | null = null;
  private interrupted = false;
  private raisePot = 0;
  private raiseResult: { pot: number; bonusHan: number } | null = null;
  private readonly scoring = new Map<number, WinScore>();
  private readonly honki: { round: number; scores: number[]; deposits: number[]; chombo: number[]; chomboTile: number | null } | null;
  private readonly honkiSettings: { openTanyao: boolean; ippatsuUradora: boolean } | null;
  private replacementDraw = false;

  constructor(
    players: Player[],
    redFives: boolean,
    randomIndex = randomBelow,
    private readonly abortiveDraws = false,
    private readonly normal?: { kita: boolean; openTanyao?: boolean; raise?: boolean; open?: boolean },
    private readonly options: { openRiichi: boolean; openRiichiYakuman: boolean; kuikaeEnabled?: boolean; localYakuEnabled?: boolean; simultaneousWin?: "double" | "head" } =
      { openRiichi: false, openRiichiYakuman: false, kuikaeEnabled: false, localYakuEnabled: false, simultaneousWin: "double" },
    honki?: { round: number; scores: number[]; revision: number; openTanyao: boolean; ippatsuUradora: boolean },
    stacked?: { hands: number[][]; liveWall: number[]; deadWall: number[] },
    private readonly match?: MatchState,
    seatPlayers?: Player[],
  ) {
    if (normal ? players.length !== 3 && players.length !== 4 : players.length !== 2) {
      throw new Error("Invalid player count");
    }
    if (honki && (!normal || (players.length !== 3 && players.length !== 4) || honki.scores.length !== players.length)) throw new Error("Invalid honki game");
    if (seatPlayers && (normal || seatPlayers.length !== 4 || seatPlayers.some((player) => !players.some(({ id }) => id === player.id)))) {
      throw new Error("Invalid seat assignments");
    }
    this.honki = honki ? { round: honki.round, scores: [...honki.scores], deposits: Array(players.length).fill(0), chombo: [], chomboTile: null } : null;
    this.honkiSettings = honki ? { openTanyao: honki.openTanyao, ippatsuUradora: honki.ippatsuUradora } : null;
    if (honki) this.revision = honki.revision;
    if (stacked) {
      this.wall = [...stacked.liveWall].reverse();
      this.deadWall = [...stacked.deadWall];
      this.seats = players.map((player, seat) => ({
        player,
        playerId: player.id,
        hand: [...stacked.hands[seat]].sort(sortTiles),
        drawn: null,
        discards: [],
        discardHistory: [],
        river: [],
        melds: [],
        forbidden: [],
        riichi: false,
        openRiichi: false,
        riichiDiscard: null,
        kita: 0,
        revealed: [],
        openPending: false,
        doubleRiichi: false,
        ippatsu: false,
        riichiStake: null,
        missedRon: false,
      }));
      const dealer = this.seats[0];
      if (dealer.hand.length === 14) dealer.drawn = dealer.hand.pop()!;
      else dealer.drawn = dealer.hand.length ? dealer.hand.pop()! : null;
      dealer.hand.sort(sortTiles);
    } else {
      this.wall = Array.from({ length: 136 }, (_, index) => Math.floor(index / 4));
      if (redFives) {
        RED_FIVES.forEach((tile, index) => { this.wall[FIVE_TYPES[index] * 4] = tile; });
      }
      if (normal && players.length === 3) {
        this.wall = this.wall.filter((tile) => tileType(tile) < 1 || tileType(tile) > 7);
      }
      for (let i = this.wall.length - 1; i > 0; i--) {
        const j = randomIndex(i + 1);
        [this.wall[i], this.wall[j]] = [this.wall[j], this.wall[i]];
      }
      this.deadWall = this.wall.splice(0, 14);
      this.seats = (normal ? players : seatPlayers ?? [players[0], players[0], players[1], players[1]]).map((player) => ({
        player,
        playerId: player.id,
        hand: this.wall.splice(-13).sort(sortTiles),
        drawn: null,
        discards: [],
        discardHistory: [],
        river: [],
        melds: [],
        forbidden: [],
        riichi: false,
        openRiichi: false,
        riichiDiscard: null,
        kita: 0,
        revealed: [],
        openPending: false,
        doubleRiichi: false,
        ippatsu: false,
        riichiStake: null,
        missedRon: false,
      }));
      this.seats[0].drawn = this.draw();
    }
  }

  discard(playerId: string, index: unknown, revision: unknown, paused: boolean, riichi: unknown = false, openRiichi: unknown = false, raiseStake?: unknown): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (this.finished) return "対局は終了しています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (this.pending) return "鳴きの選択を待っています。";
    const seat = this.seats[this.turn];
    if (seat.openPending) return "公開する牌を選んでください。";
    if (seat.playerId !== playerId) return "あなたの順番ではありません。";
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 ||
      index >= seat.hand.length + (seat.drawn === null ? 0 : 1)) return "選択した牌が正しくありません。";
    if (typeof riichi !== "boolean") return "リーチの指定が正しくありません。";
    if (typeof openRiichi !== "boolean" || (openRiichi && (!riichi || !this.options.openRiichi))) return "オープン立直の指定が正しくありません。";
    let declaredStake: number | null = null;
    if (this.normal?.raise && riichi) {
      if (typeof raiseStake !== "number" || !RAISE_STAKES.some((stake) => stake === raiseStake)) return "リーチ供託額が正しくありません。";
      if (this.match && (this.match.scores[seat.playerId] ?? this.match.startingPoints) < raiseStake) return "持ち点がリーチ供託額に足りません。";
      declaredStake = raiseStake;
    } else if (raiseStake !== undefined) {
      return "この操作ではリーチ供託額を指定できません。";
    }
    if (seat.riichi && index !== seat.hand.length) return "リーチ後はツモ牌を捨ててください。";
    if (riichi && !this.riichiOptions().includes(index)) return "その牌ではリーチできません。";
    const tsumoCut = index === seat.hand.length;
    const discarded = tsumoCut ? seat.drawn! : seat.hand[index];
    const revealedIndex = seat.revealed.indexOf(discarded);
    if (revealedIndex >= 0) seat.revealed.splice(revealedIndex, 1);
    if (seat.forbidden.includes(tileType(discarded))) return "鳴いた直後にその牌は捨てられません。";
    if (this.honki && seat.riichi) seat.ippatsu = false;
    if (index === seat.hand.length) seat.drawn = null;
    else if (seat.drawn === null) seat.hand.splice(index, 1);
    else {
      seat.hand.splice(index, 1, seat.drawn);
      seat.drawn = null;
    }
    seat.hand.sort(sortTiles);
    seat.forbidden = [];
    if (!seat.riichi) seat.missedRon = false;
    seat.discards.push(discarded);
    seat.discardHistory.push(tileType(discarded));
    seat.river.push({ tile: discarded, tsumoCut, called: false });
    if (riichi) {
      seat.riichi = true;
      seat.openRiichi = openRiichi;
      seat.riichiStake = declaredStake;
      seat.riichiDiscard = seat.discards.length - 1;
      seat.doubleRiichi = seat.discards.length === 1 && !this.interrupted;
      seat.ippatsu = true;
      if (this.honki) {
        this.honki.scores[this.turn] -= 1000;
        this.honki.deposits[this.turn] += 1000;
      }
      if (this.normal?.raise) {
        const stake = seat.riichiStake;
        if (stake === null) throw new Error("Raise riichi is missing its declared stake");
        this.raisePot += stake;
        this.changeMatchScore(seat.playerId, -stake);
      } else if (this.match && !this.honki) {
        this.changeMatchScore(seat.playerId, -1000);
        this.match.riichiPot++;
      }
    }
    this.revision++;
    this.event = { type: "discard", drawn: false };
    const options = new Map<number, CallOption[]>();
    for (let distance = 1; distance < this.seats.length; distance++) {
      const index = (this.turn + distance) % this.seats.length;
      const choices = this.callOptions(index, discarded, distance === 1 && this.seats.length === 4);
      const other = this.seats[index];
      if (!choices.some((choice) => choice.kind === "ron") &&
        isWinningHand([...other.hand, discarded], other.melds.length)) other.missedRon = true;
      if (this.mustAbortAfterDiscard()) {
        const ron = choices.filter((choice) => choice.kind === "ron");
        if (ron.length) options.set(index, ron);
        continue;
      }
      if (choices.length) options.set(index, choices);
    }
    if (options.size) this.pending = { from: this.turn, tile: discarded, options, responses: new Map() };
    else this.finishDiscard();
  }

  respond(playerId: string, seatIndex: unknown, choice: unknown, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (!this.pending || typeof seatIndex !== "number" || !Number.isInteger(seatIndex)) return "鳴きの選択がありません。";
    const options = this.pending.options.get(seatIndex);
    if (!options || this.seats[seatIndex].playerId !== playerId || this.pending.responses.has(seatIndex)) return "この席は鳴きを選択できません。";
    if (choice !== null && (typeof choice !== "number" || !Number.isInteger(choice) || choice < 0 || choice >= options.length)) return "鳴きの選択が正しくありません。";
    const selected = typeof choice === "number" ? options[choice] : null;
    if (selected?.kind !== "ron" && options.some((option) => option.kind === "ron")) {
      this.seats[seatIndex].missedRon = true;
    }
    this.pending.responses.set(seatIndex, selected);
    this.revision++;
    this.event = { type: "pass", drawn: false };
    this.removeOverruledCalls();
    if (this.pending.responses.size === this.pending.options.size) this.resolveCalls();
  }

  private removeOverruledCalls(): void {
    const pending = this.pending!;
    const selected = [...pending.responses].filter((entry): entry is [number, CallOption] => entry[1] !== null);
    selected.sort((a, b) => compareCalls(a, b, pending.from, this.seats.length));
    const best = selected[0];
    if (!best) return;
    for (const [seat, choices] of pending.options) {
      if (pending.responses.has(seat)) continue;
      const remaining = choices.filter((choice) =>
        choice.kind === "ron" || compareCalls([seat, choice], best, pending.from, this.seats.length) < 0);
      if (remaining.length) pending.options.set(seat, remaining);
      else pending.options.delete(seat);
    }
  }

  kan(playerId: string, kind: unknown, tile: unknown, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (this.finished || this.pending || this.seats[this.turn].playerId !== playerId) return "カンできる状況ではありません。";
    const option = this.selfKanOptions().find((item) => item.kind === kind && item.tile === tile);
    if (!option) return "選択したカンはできません。";
    const seat = this.seats[this.turn];
    const robTile = seat.drawn !== null && tileType(seat.drawn) === option.tile
      ? seat.drawn : seat.hand.find((value) => tileType(value) === option.tile)!;
    const options = new Map<number, CallOption[]>();
    for (let distance = 1; distance < this.seats.length; distance++) {
      const index = (this.turn + distance) % this.seats.length;
      const other = this.seats[index];
      const tiles = [...other.hand, robTile];
      if ((option.kind === "kakan" ? isWinningHand(tiles, other.melds.length) :
        other.melds.length === 0 && isThirteenOrphans(tiles)) && !this.isFuriten(index) &&
        (this.honki
          ? this.honkiCanWin(index, "ron", robTile, this.turn, true)
          : this.hasYaku(index, "ron", robTile, this.turn, true))) {
        options.set(index, [{ kind: "ron", indices: [], tiles: [], forbidden: [] }]);
      }
    }
    this.revision++;
    if (options.size) {
      this.pending = { from: this.turn, tile: robTile, kan: option, options, responses: new Map() };
      this.event = { type: "pass", drawn: false };
    } else this.completeKan(option);
  }

  private completeKan(option: SelfKan): void {
    this.interrupted = true;
    if (this.honki) for (const seat of this.seats) seat.ippatsu = false;
    const seat = this.seats[this.turn];
    if (seat.drawn !== null) {
      seat.hand.push(seat.drawn);
      seat.drawn = null;
    }
    const indices = seat.hand.flatMap((value, index) => tileType(value) === option.tile ? [index] : []);
    const tiles = indices.map((index) => seat.hand[index]);
    for (const index of indices.reverse()) seat.hand.splice(index, 1);
    if (option.kind === "ankan") seat.melds.push({ kind: "ankan", tiles, from: null, calledIndex: null });
    else {
      const meld = seat.melds.find((item) => item.kind === "pon" && tileType(item.tiles[0]) === option.tile)!;
      meld.kind = "kakan";
      meld.tiles.push(...tiles);
    }
    seat.hand.sort(sortTiles);
    seat.drawn = this.drawReplacement();
    this.setOpenPendingAfterDraw(seat);
    this.event = { type: "call", drawn: true };
    this.autoDiscardRiichi();
  }

  tsumo(playerId: string, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    const seat = this.seats[this.turn];
    if (this.finished || this.pending || seat.playerId !== playerId || seat.drawn === null ||
      !isWinningHand([...seat.hand, seat.drawn], seat.melds.length) ||
      !(this.honki
        ? this.honkiCanWin(this.turn, "tsumo", seat.drawn)
        : this.hasYaku(this.turn, "tsumo", seat.drawn))) return "ツモ和了できません。";
    if (this.honki) {
      const score = this.honkiScore(this.turn, "tsumo", seat.drawn);
      this.scoring.set(this.turn, score.score);
      if (!score.qualifies) {
        this.finishChombo([this.turn], seat.drawn);
        this.revision++;
        return;
      }
      this.applyHonkiWin(this.turn, score, "tsumo");
      this.awardHonkiDeposits(this.turn);
    }
    this.result = { kind: "tsumo", winners: [this.turn], from: null, tile: seat.drawn };
    this.markYakitoriWin([this.turn]);
    if (!this.honki) {
      this.scoreWin(this.turn, "tsumo", seat.drawn);
      if (this.match && !this.normal?.raise) this.match.riichiPot = 0;
    }
    this.captureRaiseResult();
    this.finished = true;
    this.revision++;
    this.event = { type: "tsumo", drawn: false };
  }

  kita(playerId: string, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (this.finished || this.pending || this.seats[this.turn].playerId !== playerId || !this.canKita()) {
      return "北抜きできる状況ではありません。";
    }
    const seat = this.seats[this.turn];
    if (seat.drawn === 30) seat.drawn = null;
    else {
      seat.hand.splice(seat.hand.indexOf(30), 1);
      seat.hand.push(seat.drawn!);
      seat.drawn = null;
      seat.hand.sort(sortTiles);
    }
    seat.kita++;
    this.interrupted = true;
    seat.drawn = this.draw();
    this.setOpenPendingAfterDraw(seat);
    this.revision++;
    this.event = { type: "call", drawn: true };
    this.autoDiscardRiichi();
  }

  abortNineTerminals(playerId: string, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (this.finished || this.pending || this.seats[this.turn].playerId !== playerId || !this.canAbortNineTerminals()) {
      return "九種九牌を宣言できません。";
    }
    this.abortiveDraw = { reason: "nineTerminals", seat: this.turn };
    this.finished = true;
    this.revision++;
    this.event = null;
  }

  revealOpenTile(playerId: string, index: unknown, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (this.finished || this.pending) return "公開できる状況ではありません。";
    const seat = this.seats[this.turn];
    if (seat.playerId !== playerId) return "あなたの順番ではありません。";
    if (!seat.openPending) return "公開する必要はありません。";
    if (typeof index !== "number" || !Number.isInteger(index) ||
      index < 0 || index >= seat.hand.length + (seat.drawn === null ? 0 : 1)) {
      return "公開する牌が正しくありません。";
    }
    const tile = index === seat.hand.length ? seat.drawn! : seat.hand[index];
    const kanTypes = new Set(seat.melds
      .filter((meld) => meld.kind === "kan" || meld.kind === "ankan" || meld.kind === "kakan")
      .map((meld) => tileType(meld.tiles[0])));
    if (kanTypes.has(tileType(tile))) return "カンした牌は公開できません。";
    if (!seat.revealed.includes(tile)) seat.revealed.push(tile);
    seat.openPending = false;
    this.revision++;
    this.event = { type: "draw", drawn: true };
  }

  timeDecision(): object | string | null {
    if (this.finished) return null;
    return this.pending ?? `turn:${this.revision}`;
  }

  expireTimeDecision(): void {
    const pending = this.pending;
    if (pending) {
      while (this.pending === pending) {
        const seat = [...pending.options.keys()].find((index) => !pending.responses.has(index));
        if (seat === undefined) throw new Error("時間切れの鳴き選択が見つかりません。");
        const error = this.respond(this.seats[seat].playerId, seat, null, this.revision, false);
        if (error) throw new Error(`時間切れの見送りに失敗しました: ${error}`);
      }
      return;
    }

    const seat = this.seats[this.turn];
    if (seat.openPending) {
      const candidate = this.openCandidates(seat)[0];
      if (candidate === undefined) throw new Error("時間切れに公開できる牌がありません。");
      const error = this.revealOpenTile(seat.playerId, candidate, this.revision, false);
      if (error) throw new Error(`時間切れの牌公開に失敗しました: ${error}`);
    }
    const drawnIndex = seat.hand.length;
    const index = seat.drawn !== null && !seat.forbidden.includes(tileType(seat.drawn))
      ? drawnIndex
      : seat.hand.findIndex((tile) => !seat.forbidden.includes(tileType(tile)));
    if (index < 0 || (seat.riichi && index !== drawnIndex)) throw new Error("時間切れに打牌できる牌がありません。");
    const error = this.discard(seat.playerId, index, this.revision, false);
    if (error) throw new Error(`時間切れの打牌に失敗しました: ${error}`);
  }

  view(playerId: string, disconnected: string[], revealAll = false): ComboView {
    const pending = this.pending;
    return {
      spectatorPerspective: null,
      seats: this.seats.map((seat, index) => {
        const own = seat.playerId === playerId;
        const revealed = revealAll || own || Boolean(this.result?.winners.includes(index)) || this.abortiveDraw?.seat === index || Boolean(this.honki?.chombo.includes(index));
        return {
          player: seat.player,
          hand: revealed ? [...seat.hand] : null,
          drawn: revealed ? seat.drawn : null,
          handCount: seat.hand.length,
          hasDrawn: seat.drawn !== null,
          discards: [...seat.discards],
          river: seat.river.map((entry) => ({ ...entry })),
          melds: seat.melds.map((meld) => ({
            ...meld,
            tiles: meld.tiles.map((tile, tileIndex) =>
              !own && meld.kind === "ankan" && (tileIndex === 0 || tileIndex === 3) ? null : tile),
          })),
          forbidden: own ? [...seat.forbidden] : [],
          riichi: seat.riichi,
          openRiichi: seat.openRiichi,
          riichiDiscard: seat.riichiDiscard,
          kita: seat.kita,
          revealed: this.result?.winners.includes(index)
            ? [...seat.hand, ...(this.result.kind === "ron"
              ? [this.result.tile]
              : seat.drawn === null ? [] : [seat.drawn])]
            : seat.openRiichi ? [...seat.hand] : [...seat.revealed],
        };
      }),
      turn: this.turn,
      revision: this.revision,
      remainingTiles: this.wall.length,
      doraIndicators: Array.from({ length: 1 + this.kanCount() }, (_, index) => this.deadWall[4 + index * 2]),
      finished: this.finished,
      disconnected: [...disconnected],
      pausedForDisconnect: disconnected.length > 0,
      timeLimit: null,
      calls: pending ? {
        from: pending.from, tile: pending.tile, source: pending.kan ? "kan" : "discard",
        options: [...pending.options].flatMap(([seat, choices]) =>
          this.seats[seat].playerId === playerId && !pending.responses.has(seat)
            ? [{ seat, choices: choices.map((choice) => ({ ...choice, indices: [...choice.indices], tiles: [...choice.tiles], forbidden: [...choice.forbidden] })) }]
            : []),
      } : null,
      selfKans: !pending && !this.finished && this.seats[this.turn].playerId === playerId ? this.selfKanOptions() : [],
      riichiDiscards: !pending && !this.finished && this.seats[this.turn].playerId === playerId ? this.riichiOptions() : [],
      canTsumo: !pending && !this.finished && this.seats[this.turn].playerId === playerId && this.canTsumo(this.turn),
      canAbortNineTerminals: !pending && !this.finished && this.seats[this.turn].playerId === playerId && this.canAbortNineTerminals(),
      canKita: !pending && !this.finished && this.seats[this.turn].playerId === playerId && this.canKita(),
      abortiveDraw: this.abortiveDraw ? { ...this.abortiveDraw } : null,
      result: this.result ? { ...this.result, winners: [...this.result.winners] } : null,
      event: this.event ? { ...this.event } : null,
      raise: this.normal?.raise ? { pot: this.raisePot } : null,
      raiseResult: this.raiseResult ? { ...this.raiseResult } : null,
      openMahjong: this.normal?.open ? {
        pending: this.seats[this.turn].openPending,
        candidates: this.openCandidates(this.seats[this.turn]),
      } : null,
      scoring: Object.fromEntries([...this.scoring]),
      honki: this.honki ? {
        round: this.honki.round,
        scores: [...this.honki.scores],
        riichiPot: this.honki.deposits.reduce((sum, deposit) => sum + deposit, 0),
        chombo: [...this.honki.chombo],
        chomboTile: this.honki.chomboTile,
        uraIndicators: this.finished && (this.honki.chombo.length > 0 || this.result?.winners.some((index) => this.seats[index].riichi)) && this.honkiSettings!.ippatsuUradora
          ? this.uraIndicators() : [],
      } : null,
      match: this.match ? {
        length: this.match.matchLength,
        round: this.match.round,
        honba: this.match.honba,
        riichiPot: this.match.riichiPot,
        scores: this.seats.map((seat, index) => this.honki?.scores[index] ?? this.match!.scores[seat.playerId] ?? this.match!.startingPoints),
        yakitori: this.seats.map((seat) => this.match!.yakitori?.[seat.playerId] ?? true),
        seatCycle: this.match!.seatCycle ?? 0,
        finished: this.matchOver(),
        canContinue: this.nextMatchState() !== null,
      } : null,
    };
  }

  nextMatchState(): MatchState | null {
    if (!this.match || !this.finished) return null;
    const dealerContinues = this.dealerContinues();
    const nextRound = this.match.round + (dealerContinues ? 0 : 1);
    const maxRounds = this.seats.length * (this.match.matchLength === "east" ? 1 : 2);
    const scores = { ...this.match.scores };
    if (this.honki) this.seats.forEach((seat, index) => { scores[seat.playerId] = this.honki!.scores[index]; });
    const currentScores = this.honki ? [...this.honki.scores] : this.seats.map((seat) => scores[seat.playerId] ?? this.match!.startingPoints);
    const broke = this.match.bust && currentScores.some((score) => score < 0);
    const isFinalHand = this.match.round >= maxRounds - 1;
    const dealerScore = currentScores[0];
    const dealerWon = Boolean(this.result?.winners.includes(0));
    const agariYame = this.match.agariYame && isFinalHand && dealerWon &&
      dealerScore > Math.max(...currentScores.slice(1));
    if (broke || agariYame || nextRound >= maxRounds) return null;
    return {
      ...this.match,
      round: nextRound,
      honba: this.honki?.chombo.length
        ? dealerContinues ? this.match.honba : 0
        : dealerContinues ? this.match.honba + 1 : 0,
      scores,
      seatCycle: ((this.match.seatCycle ?? 0) + 1) % 3,
    };
  }

  private matchOver(): boolean {
    return this.match !== undefined && this.finished && this.nextMatchState() === null;
  }

  private dealerContinues(): boolean {
    if (this.honki?.chombo.length) return !this.honki.chombo.includes(0);
    if (this.abortiveDraw) return true;
    if (this.result) return this.result.winners.includes(0);
    if (!this.finished) return false;
    return Boolean(this.match?.dealerTenpaiRepeat && this.isTenpai(0));
  }

  private isTenpai(seatIndex: number): boolean {
    const seat = this.seats[seatIndex];
    const hand = [...seat.hand, ...(seat.drawn === null ? [] : [seat.drawn])];
    return waitingTiles(hand, seat.melds.map((meld) => meld.tiles)).length > 0;
  }

  private callOptions(seatIndex: number, discarded: number, canChi: boolean): CallOption[] {
    const hand = this.seats[seatIndex].hand;
    const type = tileType(discarded);
    const matching = hand.flatMap((tile, index) => tileType(tile) === type ? [index] : []);
    const choices: CallOption[] = [];
    if (isWinningHand([...hand, discarded], this.seats[seatIndex].melds.length) && !this.isFuriten(seatIndex) &&
      (this.honki
        ? this.honkiCanWin(seatIndex, "ron", discarded, this.turn)
        : this.hasYaku(seatIndex, "ron", discarded, this.turn))) {
      choices.push({ kind: "ron", indices: [], tiles: [], forbidden: [] });
    }
    if (this.seats[seatIndex].riichi || !this.wall.length) return choices;
    const seen = new Set<string>();
    const add = (kind: CallKind, indices: number[], forbidden: number[]) => {
      if (kind !== "kan" && !hand.some((tile, index) => !indices.includes(index) && !forbidden.includes(tileType(tile)))) return;
      const tiles = indices.map((index) => hand[index]);
      const key = `${kind}:${[...tiles].sort(sortTiles).join(",")}`;
      if (seen.has(key)) return;
      seen.add(key);
      choices.push({ kind, indices, tiles, forbidden });
    };
    for (const indices of combinations(matching, 2)) add("pon", indices, [type]);
    if (this.kanCount() < 4) {
      for (const indices of combinations(matching, 3)) add("kan", indices, []);
    }
    if (canChi && type < 27) {
      const suit = Math.floor(type / 9);
      for (let start = type - 2; start <= type; start++) {
        if (start < suit * 9 || start + 2 >= suit * 9 + 9) continue;
        const needed = [start, start + 1, start + 2].filter((value) => value !== type);
        const forbidden = this.options.kuikaeEnabled ? [] : [type];
        if (!this.options.kuikaeEnabled) {
          if (type === start && start + 3 < suit * 9 + 9) forbidden.push(start + 3);
          if (type === start + 2 && start - 1 >= suit * 9) forbidden.push(start - 1);
        }
        for (const a of hand.flatMap((tile, index) => tileType(tile) === needed[0] ? [index] : [])) {
          for (const b of hand.flatMap((tile, index) => tileType(tile) === needed[1] ? [index] : [])) add("chi", [a, b], forbidden);
        }
      }
    }
    return choices;
  }

  private selfKanOptions(): SelfKan[] {
    if (!this.wall.length || this.kanCount() >= 4) return [];
    const seat = this.seats[this.turn];
    if (seat.drawn === null) return [];
    const tiles = [...seat.hand, seat.drawn];
    const types = [...new Set(tiles.map(tileType))];
    return types.flatMap<SelfKan>((type) => {
      const count = tiles.filter((tile) => tileType(tile) === type).length;
      if (count === 4 && (!seat.riichi || this.riichiKanAllowed(type))) return [{ kind: "ankan" as const, tile: type }];
      if (seat.riichi) return [];
      if (count === 1 && seat.melds.some((meld) => meld.kind === "pon" && tileType(meld.tiles[0]) === type)) return [{ kind: "kakan" as const, tile: type }];
      return [];
    });
  }

  private resolveCalls(): void {
    const pending = this.pending!;
    const calls = [...pending.responses].filter((entry): entry is [number, CallOption] => entry[1] !== null);
    let winners = calls.filter(([, choice]) => choice.kind === "ron").map(([seat]) => seat);
    if (this.options.simultaneousWin === "head" && winners.length) {
      winners.sort((a, b) =>
        (a - pending.from + this.seats.length) % this.seats.length -
        (b - pending.from + this.seats.length) % this.seats.length);
      winners = [winners[0]];
    }
    if (this.honki) winners.sort((a, b) =>
      (a - pending.from + this.seats.length) % this.seats.length -
      (b - pending.from + this.seats.length) % this.seats.length);
    if (winners.length) {
      this.pending = null;
      if (this.honki) {
        const scored = winners.map((seat) => ({ seat, result: this.honkiScore(seat, "ron", pending.tile, pending.from, Boolean(pending.kan)) }));
        const valid = scored.filter((entry) => entry.result.qualifies);
        if (!valid.length) {
          for (const entry of scored) this.scoring.set(entry.seat, entry.result.score);
          this.finishChombo(scored.map((entry) => entry.seat), pending.tile);
          return;
        }
        winners = valid.map((entry) => entry.seat);
        for (const entry of valid) {
          this.scoring.set(entry.seat, entry.result.score);
          this.applyHonkiWin(entry.seat, entry.result, "ron", pending.from);
        }
      }
      const from = this.seats[pending.from];
      if (pending.kan) {
        if (from.drawn === pending.tile) from.drawn = null;
        else {
          const index = from.hand.indexOf(pending.tile);
          if (index < 0) throw new Error("Cannot find robbed kan tile");
          from.hand.splice(index, 1);
          if (from.drawn !== null) {
            from.hand.push(from.drawn);
            from.drawn = null;
            from.hand.sort(sortTiles);
          }
        }
      } else if (from.riichiDiscard === from.discards.length - 1) {
        from.riichi = false;
        from.openRiichi = false;
        from.riichiDiscard = null;
        if (this.honki && this.honki.deposits[pending.from]) {
          this.honki.scores[pending.from] += this.honki.deposits[pending.from];
          this.honki.deposits[pending.from] = 0;
        }
      }
      if (!pending.kan) {
        const riverTile = from.river.at(-1);
        if (riverTile) riverTile.called = true;
      }
      this.result = { kind: "ron", winners, from: pending.from, tile: pending.tile };
      this.markYakitoriWin(winners);
      if (!this.honki) {
        winners.forEach((seatIndex, index) => {
          this.scoreWin(seatIndex, "ron", pending.tile, pending.from, Boolean(pending.kan), index === 0);
        });
        if (this.match && !this.normal?.raise) this.match.riichiPot = 0;
      }
      else this.awardHonkiDeposits(winners[0]);
      this.captureRaiseResult();
      this.finished = true;
      this.event = { type: "ron", drawn: false };
      return;
    }
    if (!this.honki) for (const seat of this.seats) seat.ippatsu = false;
    calls.sort((a, b) => compareCalls(a, b, pending.from, this.seats.length));
    this.pending = null;
    if (!calls.length) {
      if (pending.kan) {
        this.completeKan(pending.kan);
        return;
      }
      this.event = { type: "pass", drawn: false };
      this.finishDiscard();
      return;
    }
    const [seatIndex, choice] = calls[0];
    if (this.honki) for (const seat of this.seats) seat.ippatsu = false;
    const seat = this.seats[seatIndex];
    const tiles = choice.indices.map((index) => seat.hand[index]);
    for (const index of [...choice.indices].sort((a, b) => b - a)) seat.hand.splice(index, 1);
    const from = this.seats[pending.from];
    if (from.riichiDiscard === from.discards.length - 1) from.riichiDiscard = null;
    from.discards.pop();
    const riverTile = from.river.at(-1);
    if (riverTile) riverTile.called = true;
    tiles.sort(sortTiles);
    const distance = (pending.from - seatIndex + this.seats.length) % this.seats.length;
    const calledIndex = this.seats.length === 3
      ? distance === 2 ? 1 : tiles.length
      : distance === this.seats.length - 1 ? 0 : this.seats.length === 4 && distance === 2 ? 1 : tiles.length;
    tiles.splice(calledIndex, 0, pending.tile);
    if (choice.kind === "ron") throw new Error("Ron was not resolved");
    seat.melds.push({ kind: choice.kind, tiles, from: pending.from, calledIndex });
    this.interrupted = true;
    seat.forbidden = choice.forbidden;
    this.turn = seatIndex;
    if (choice.kind === "kan") seat.drawn = this.drawReplacement();
    this.event = { type: "call", drawn: choice.kind === "kan" };
  }

  private nextDraw(): void {
    this.turn = (this.turn + 1) % this.seats.length;
    const seat = this.seats[this.turn];
    if (!seat.riichi) seat.missedRon = false;
    if (!this.honki) for (const other of this.seats) {
      if (other !== seat) other.ippatsu = false;
    }
    this.replacementDraw = false;
    seat.drawn = this.draw();
    this.setOpenPendingAfterDraw(seat);
    this.autoDiscardRiichi();
  }

  private canTsumo(seatIndex: number): boolean {
    const seat = this.seats[seatIndex];
    return seat.drawn !== null && isWinningHand([...seat.hand, seat.drawn], seat.melds.length) &&
      (this.honki
        ? this.honkiCanWin(seatIndex, "tsumo", seat.drawn)
        : this.hasYaku(seatIndex, "tsumo", seat.drawn));
  }

  private autoDiscardRiichi(): void {
    const seat = this.seats[this.turn];
    if (!seat.riichi || seat.drawn === null ||
      this.canTsumo(this.turn) || this.selfKanOptions().length || this.canKita()) return;
    if (seat.openPending) {
      const candidate = this.openCandidates(seat)[0];
      if (candidate === undefined) throw new Error("立直後に公開できる牌がありません。");
      const revealError = this.revealOpenTile(seat.playerId, candidate, this.revision, false);
      if (revealError) throw new Error(`立直後の自動公開に失敗しました: ${revealError}`);
    }
    const error = this.discard(seat.playerId, seat.hand.length, this.revision, false);
    if (error) throw new Error(`立直後の自動ツモ切りに失敗しました: ${error}`);
  }

  private canAbortNineTerminals(): boolean {
    const seat = this.seats[this.turn];
    if (!this.abortiveDraws || this.interrupted || seat.discards.length || seat.drawn === null) return false;
    const terminals = [...seat.hand, seat.drawn].map(tileType).filter((tile) => tile >= 27 || tile % 9 === 0 || tile % 9 === 8);
    return new Set(terminals).size >= 9;
  }

  private canKita(): boolean {
    const seat = this.seats[this.turn];
    return Boolean(this.normal?.kita && this.seats.length === 3 && this.wall.length &&
      this.mustAbortAfterDiscard() !== "fourKans" && seat.drawn !== null &&
      (seat.drawn === 30 || (!seat.riichi && seat.hand.includes(30))));
  }

  private mustAbortAfterDiscard(): AbortiveDraw["reason"] | null {
    if (!this.abortiveDraws) return null;
    if (this.seats.length === 4 && this.seats.every((seat) => seat.riichi)) return "fourRiichi";
    if (this.kanCount() === 4 && this.seats.filter((seat) => seat.melds.some((meld) =>
      meld.kind === "kan" || meld.kind === "ankan" || meld.kind === "kakan")).length > 1) return "fourKans";
    return null;
  }

  private finishDiscard(): void {
    const first = this.seats[0].discards[0];
    const fourWinds = this.seats.length === 4 && !this.interrupted && first >= 27 && first <= 30 &&
      this.seats.every((seat) => seat.discards.length === 1 && seat.discards[0] === first);
    const reason = this.mustAbortAfterDiscard() ?? (this.abortiveDraws && fourWinds ? "fourWinds" : null);
    if (reason) {
      this.abortiveDraw = { reason, seat: null };
      this.finished = true;
    } else if (this.wall.length) {
      this.nextDraw();
      if (this.event?.type === "discard") this.event.drawn = true;
      else this.event = { type: "draw", drawn: true };
    } else {
      this.settleExhaustiveDraw();
      this.finished = true;
    }
  }

  private settleExhaustiveDraw(): void {
    if (!this.match || this.abortiveDraw) return;
    const tenpai = this.seats.flatMap((_, index) => this.isTenpai(index) ? [index] : []);
    const noten = this.seats.flatMap((_, index) => tenpai.includes(index) ? [] : [index]);
    if (!tenpai.length || !noten.length) return;
    const notenPool = this.seats.length === 3 ? 2000 : 3000;
    const notenPayment = Math.floor(notenPool / noten.length / 100) * 100;
    const tenpaiPool = notenPayment * noten.length;
    const tenpaiPayment = Math.floor(tenpaiPool / tenpai.length / 100) * 100;
    noten.forEach((index) => this.changeMatchScore(this.seats[index].playerId, -notenPayment));
    tenpai.forEach((index) => {
      const payment = tenpaiPayment + (index === tenpai[0] ? tenpaiPool - tenpaiPayment * tenpai.length : 0);
      this.changeMatchScore(this.seats[index].playerId, payment);
      if (this.honki) this.honki.scores[index] += payment;
    });
    if (this.honki) noten.forEach((index) => { this.honki!.scores[index] -= notenPayment; });
  }

  private changeMatchScore(playerId: string, change: number): void {
    if (!this.match) return;
    this.match.scores[playerId] = (this.match.scores[playerId] ?? this.match.startingPoints) + change;
  }

  private markYakitoriWin(seats: number[]): void {
    if (!this.match) return;
    this.match.yakitori ??= {};
    for (const seat of seats) {
      this.match.yakitori[this.seats[seat].playerId] = false;
    }
  }

  private setOpenPendingAfterDraw(seat: Seat): void {
    seat.openPending = false;
    if (!this.normal?.open || !seat.riichi || seat.openRiichi || seat.drawn === null) return;
    const hand = [...seat.hand, seat.drawn];
    if (isWinningHand(hand, seat.melds.length)) return;
    seat.openPending = this.openCandidates(seat).length > 0;
  }

  private openCandidates(seat: Seat): number[] {
    if (!seat.openPending) return [];
    const kanTypes = new Set(seat.melds
      .filter((meld) => meld.kind === "kan" || meld.kind === "ankan" || meld.kind === "kakan")
      .map((meld) => tileType(meld.tiles[0])));
    const candidates = [...seat.hand, ...(seat.drawn === null ? [] : [seat.drawn])]
      .flatMap((tile, index) => kanTypes.has(tileType(tile)) ? [] : [index]);
    return candidates;
  }

  private kanCount(): number {
    return this.seats.flatMap((seat) => seat.melds).filter((meld) =>
      meld.kind === "kan" || meld.kind === "ankan" || meld.kind === "kakan").length;
  }

  private riichiOptions(): number[] {
    const seat = this.seats[this.turn];
    const riichiCost = 1000;
    if (seat.riichi || seat.drawn === null || this.wall.length < 4 ||
      (this.honki && this.honki.scores[this.turn] < 1000) ||
      (!this.honki && this.match && (this.match.scores[seat.playerId] ?? this.match.startingPoints) < riichiCost) ||
      seat.melds.some((meld) => meld.kind !== "ankan")) return [];
    const tiles = [...seat.hand, seat.drawn];
    return tiles.flatMap((_, index) =>
      this.waits(tiles.filter((__, i) => i !== index), seat.melds.map((meld) => meld.tiles)).length ? [index] : []);
  }

  private waits(hand: number[], melds: number[][]): number[] {
    const waits = waitingTiles(hand, melds);
    return this.normal && this.seats.length === 3 ? waits.filter((tile) => tile < 1 || tile > 7) : waits;
  }

  private isFuriten(seatIndex: number): boolean {
    const seat = this.seats[seatIndex];
    if (seat.missedRon) return true;
    const waits = this.waits(seat.hand, seat.melds.map((meld) => meld.tiles));
    return seat.discardHistory.some((tile) => waits.includes(tile));
  }

  private riichiKanAllowed(type: number): boolean {
    const seat = this.seats[this.turn];
    if (seat.drawn === null || tileType(seat.drawn) !== type) return false;
    const melds = seat.melds.map((meld) => meld.tiles);
    const before = this.waits(seat.hand, melds);
    if (before.some((tile) => isWinningHand([...seat.hand, tile], melds.length, type))) return false;
    const after = this.waits(seat.hand.filter((tile) => tileType(tile) !== type), [...melds, [type, type, type, type]]);
    return before.length > 0 && before.join(",") === after.join(",");
  }

  private scoreWin(
    seatIndex: number,
    kind: "tsumo" | "ron",
    winningTile: number,
    from?: number,
    chankan = false,
    awardPot = true,
  ): void {
    const honba = this.match?.honba ?? 0;
    const riichiSticks = awardPot && !this.normal?.raise ? this.match?.riichiPot ?? 0 : 0;
    const score = this.winScore(seatIndex, kind, winningTile, from, chankan, honba, riichiSticks);
    if (kind === "ron" && from !== undefined && this.seats[seatIndex].openRiichi &&
      this.options.openRiichiYakuman && !this.seats[from].riichi) {
      score.yaku = [{ name: "オープン立直への放銃", han: 13, yakuman: true }];
      score.han = 13;
      score.fu = 0;
      score.points = seatIndex === 0 ? 48000 : 32000;
      delete score.payment;
      score.payments = this.yakumanPayments(seatIndex, kind, from, honba, riichiSticks);
    }
    this.scoring.set(seatIndex, score);
    if (!this.honki && this.match) {
      score.payments.slice(0, this.seats.length).forEach((payment, index) =>
        this.changeMatchScore(this.seats[index].playerId, payment));
    }
  }

  private hasYaku(seatIndex: number, kind: "tsumo" | "ron", winningTile: number, from?: number, chankan = false): boolean {
    return hasWinningYaku(this.winScore(seatIndex, kind, winningTile, from, chankan));
  }

  private winScore(
    seatIndex: number,
    kind: "tsumo" | "ron",
    winningTile: number,
    from?: number,
    chankan = false,
    honba = 0,
    riichiSticks = 0,
  ): WinScore {
    const seat = this.seats[seatIndex];
    const melds = seat.melds.map((meld) => ({
      kind: meld.kind,
      tiles: [...meld.tiles].map((tile) => tile),
      from: meld.from,
      calledIndex: meld.calledIndex,
    }));
    return scoreWinningHand({
      hand: [...seat.hand],
      melds,
      winningTile,
      kind,
      riichi: seat.riichi,
      openRiichi: seat.openRiichi,
      seatWind: seatIndex,
      roundWind: this.match ? Math.floor(this.match.round / this.seats.length) % 4 :
        this.honki ? Math.floor(this.honki.round / this.seats.length) % 4 : 0,
      from,
      chankan,
      rinshan: kind === "tsumo" && this.replacementDraw,
      ippatsu: seat.ippatsu,
      doubleRiichi: seat.doubleRiichi,
      isDealer: seatIndex === 0,
      seatCount: this.seats.length,
      indicators: Array.from({ length: 1 + this.kanCount() }, (_, index) => this.deadWall[4 + index * 2]),
      atozuke: false,
      openTanyao: this.normal?.openTanyao ?? true,
      tsumoFirstTurn: kind === "tsumo" && !this.interrupted && seat.discards.length === 0,
      ronFirstTurn: kind === "ron" && !this.interrupted && seat.discardHistory.length === 0,
      haitei: kind === "tsumo" && this.wall.length === 0,
      houtei: kind === "ron" && this.wall.length === 0,
      honba,
      riichiSticks,
      sanmaTsumoLoss: this.match?.sanmaTsumoLoss,
      kuikaeEnabled: this.options.kuikaeEnabled,
      localYakuEnabled: this.options.localYakuEnabled,
    });
  }

  private yakumanPayments(seatIndex: number, kind: "tsumo" | "ron", from: number | undefined, honba: number, riichiSticks: number): number[] {
    const payments = Array<number>(4).fill(0);
    const total = seatIndex === 0 ? 48000 : 32000;
    const bonus = honba * 300;
    const pot = riichiSticks * 1000;
    if (kind === "ron") {
      payments[seatIndex] += total + bonus + pot;
      payments[from!] -= total + bonus;
      return payments;
    }
    if (seatIndex === 0) {
      for (let seat = 1; seat < 4; seat++) payments[seat] -= 16000 + honba * 100;
    } else {
      payments[0] -= 16000 + honba * 100;
      for (let seat = 1; seat < 4; seat++) {
        if (seat !== seatIndex) payments[seat] -= 8000 + honba * 100;
      }
    }
    payments[seatIndex] += total + bonus + pot;
    if (this.seats.length === 3) this.adjustSanmaPayments(payments, seatIndex);
    return payments;
  }

  private adjustSanmaPayments(payments: number[], winner: number): void {
    const absentPayment = payments[3];
    payments[3] = 0;
    if (this.match?.sanmaTsumoLoss ?? true) {
      payments[winner] += absentPayment;
      return;
    }
    const payers = [0, 1, 2].filter((seat) => seat !== winner);
    let remaining = -absentPayment;
    for (let index = 0; index < payers.length; index++) {
      const share = index === payers.length - 1
        ? remaining
        : Math.ceil(remaining / (payers.length - index) / 100) * 100;
      payments[payers[index]] -= share;
      remaining -= share;
    }
  }

  private uraIndicators(): number[] {
    return Array.from({ length: 1 + this.kanCount() }, (_, index) => this.deadWall[5 + index * 2]);
  }

  private honkiScore(seatIndex: number, kind: "tsumo" | "ron", tile: number, from?: number, chankan = false): HonkiScore {
    if (!this.honki || !this.honkiSettings) throw new Error("Not a honki game");
    const seat = this.seats[seatIndex];
    return scoreHonki({
      hand: seat.hand,
      melds: seat.melds,
      tile,
      kind,
      seat: seatIndex,
      from,
      roundWind: Math.floor(this.honki.round / this.seats.length) % 4,
      playerCount: this.seats.length,
      riichi: seat.riichi,
      doubleRiichi: seat.doubleRiichi,
      openRiichi: seat.openRiichi,
      ippatsu: seat.ippatsu,
      ippatsuUradora: this.honkiSettings.ippatsuUradora,
      openTanyao: this.honkiSettings.openTanyao,
      firstTurn: !this.interrupted && seat.discards.length === 0,
      rinshan: kind === "tsumo" && this.replacementDraw,
      chankan,
      lastTile: this.wall.length === 0,
      indicators: Array.from({ length: 1 + this.kanCount() }, (_, index) => this.deadWall[4 + index * 2]),
      uraIndicators: this.uraIndicators(),
    });
  }

  private honkiCanWin(seatIndex: number, kind: "tsumo" | "ron", tile: number, from?: number, chankan = false): boolean {
    return !this.honki || this.seats[seatIndex].riichi || this.honkiScore(seatIndex, kind, tile, from, chankan).qualifies;
  }

  private applyHonkiWin(seat: number, result: HonkiScore, kind: "ron" | "tsumo", from?: number): void {
    if (!this.honki) throw new Error("Not a honki game");
    if (!result.qualifies || result.payments[seat] <= 0) throw new Error("Invalid honki settlement");
    for (let index = 0; index < this.seats.length; index++) this.honki.scores[index] += result.payments[index];
    const honba = this.match?.honba ?? 0;
    if (!honba) return;
    if (kind === "ron") {
      if (from === undefined) throw new Error("Ron settlement has no discarder");
      this.honki.scores[seat] += honba * 300;
      this.honki.scores[from] -= honba * 300;
    } else {
      this.honki.scores[seat] += honba * 300;
      for (let index = 0; index < this.seats.length; index++) {
        if (index !== seat) this.honki.scores[index] -= honba * 100;
      }
    }
  }

  private awardHonkiDeposits(seat: number): void {
    if (!this.honki) throw new Error("Not a honki game");
    this.honki.scores[seat] += this.honki.deposits.reduce((sum, deposit) => sum + deposit, 0);
    this.honki.deposits.fill(0);
  }

  private finishChombo(offenders: number[], tile: number): void {
    if (!this.honki) throw new Error("Not a honki game");
    for (let seat = 0; seat < this.seats.length; seat++) {
      this.honki.scores[seat] += this.honki.deposits[seat];
      this.honki.deposits[seat] = 0;
    }
    for (const offender of offenders) {
      for (let seat = 0; seat < this.seats.length; seat++) {
        if (seat === offender) continue;
        const penalty = offender === 0 || seat === 0 ? 4000 : 2000;
        this.honki.scores[offender] -= penalty;
        this.honki.scores[seat] += penalty;
      }
    }
    this.honki.chombo = offenders;
    this.honki.chomboTile = tile;
    this.finished = true;
    this.event = null;
  }

  private captureRaiseResult(): void {
    if (!this.normal?.raise) return;
    const winnerStake = this.result?.winners.length ? this.seats[this.result.winners[0]].riichiStake : null;
    const bonusHan = winnerStake === null ? 0 : getRaiseBonusHan(winnerStake);
    this.raiseResult = {
      pot: this.raisePot,
      bonusHan,
    };
    if (this.result) Object.assign(this.result, {
      pot: this.raisePot,
      bonusHan,
      raisePot: this.raisePot,
      raiseBonusHan: bonusHan,
    });
    if (this.match && this.result?.winners.length) {
      this.changeMatchScore(this.seats[this.result.winners[0]].playerId, this.raisePot);
    }
    this.raisePot = 0;
  }

  private draw(): number {
    const tile = this.wall.pop();
    if (tile === undefined) throw new Error("Cannot draw from an empty wall");
    return tile;
  }

  private drawReplacement(): number {
    const index = this.kanCount() - 1;
    const replenishment = this.wall.shift();
    if (index < 0 || index >= 4 || replenishment === undefined) throw new Error("Cannot draw a replacement tile");
    const tile = this.deadWall[index];
    this.deadWall[index] = replenishment;
    this.replacementDraw = true;
    return tile;
  }
}
