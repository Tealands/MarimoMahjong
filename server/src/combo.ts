import type { Player } from "./lobby";
import { RED_FIVES, isThirteenOrphans, isWinningHand, tileType, waitingTiles } from "./hand";
export { RED_FIVES, tileType } from "./hand";
const FIVE_TYPES = [4, 13, 22] as const;

function sortTiles(a: number, b: number): number {
  return tileType(a) - tileType(b) || a - b;
}

type CallKind = "chi" | "pon" | "kan";
type Meld = { kind: CallKind | "ankan" | "kakan"; tiles: number[]; from: number | null; calledIndex: number | null };
type Seat = {
  playerId: string;
  hand: number[];
  drawn: number | null;
  discards: number[];
  melds: Meld[];
  forbidden: number[];
  riichi: boolean;
  riichiDiscard: number | null;
  kita: number;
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

export interface ComboView {
  seats: {
    player: Player;
    hand: number[] | null;
    drawn: number | null;
    handCount: number;
    hasDrawn: boolean;
    discards: number[];
    melds: { kind: Meld["kind"]; tiles: (number | null)[]; from: number | null; calledIndex: number | null }[];
    forbidden: number[];
    riichi: boolean;
    riichiDiscard: number | null;
    kita: number;
  }[];
  turn: number;
  revision: number;
  remainingTiles: number;
  doraIndicators: number[];
  finished: boolean;
  disconnected: string[];
  calls: { from: number; tile: number; source: "discard" | "kan"; options: { seat: number; choices: CallOption[] }[] } | null;
  selfKans: SelfKan[];
  riichiDiscards: number[];
  canTsumo: boolean;
  canAbortNineTerminals: boolean;
  canKita: boolean;
  abortiveDraw: AbortiveDraw | null;
  result: { kind: "ron" | "tsumo"; winners: number[]; from: number | null; tile: number } | null;
  event: { type: "discard" | "call" | "draw" | "pass" | "ron" | "tsumo"; drawn: boolean } | null;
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

  constructor(
    private readonly players: Player[],
    redFives: boolean,
    randomIndex = randomBelow,
    private readonly abortiveDraws = false,
    private readonly normal?: { kita: boolean },
  ) {
    if (normal ? players.length !== 3 && players.length !== 4 : players.length !== 2) {
      throw new Error("Invalid player count");
    }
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
    this.seats = (normal ? players : [players[0], players[0], players[1], players[1]]).map((player) => ({
      playerId: player.id,
      hand: this.wall.splice(-13).sort(sortTiles),
      drawn: null,
      discards: [],
      melds: [],
      forbidden: [],
      riichi: false,
      riichiDiscard: null,
      kita: 0,
    }));
    this.seats[0].drawn = this.draw();
  }

  discard(playerId: string, index: unknown, revision: unknown, paused: boolean, riichi: unknown = false): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (this.finished) return "対局は終了しています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    if (this.pending) return "鳴きの選択を待っています。";
    const seat = this.seats[this.turn];
    if (seat.playerId !== playerId) return "あなたの順番ではありません。";
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 ||
      index >= seat.hand.length + (seat.drawn === null ? 0 : 1)) return "選択した牌が正しくありません。";
    if (typeof riichi !== "boolean") return "リーチの指定が正しくありません。";
    if (seat.riichi && index !== seat.hand.length) return "リーチ後はツモ牌を捨ててください。";
    if (riichi && !this.riichiOptions().includes(index)) return "その牌ではリーチできません。";
    const discarded = index === seat.hand.length ? seat.drawn! : seat.hand[index];
    if (seat.forbidden.includes(tileType(discarded))) return "鳴いた直後にその牌は捨てられません。";
    if (index === seat.hand.length) seat.drawn = null;
    else if (seat.drawn === null) seat.hand.splice(index, 1);
    else {
      seat.hand.splice(index, 1, seat.drawn);
      seat.drawn = null;
    }
    seat.hand.sort(sortTiles);
    seat.forbidden = [];
    seat.discards.push(discarded);
    if (riichi) {
      seat.riichi = true;
      seat.riichiDiscard = seat.discards.length - 1;
    }
    this.revision++;
    this.event = { type: "discard", drawn: false };
    const options = new Map<number, CallOption[]>();
    for (let distance = 1; distance < this.seats.length; distance++) {
      const index = (this.turn + distance) % this.seats.length;
      const choices = this.callOptions(index, discarded, distance === 1 && this.seats.length === 4);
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
    this.pending.responses.set(seatIndex, typeof choice === "number" ? options[choice] : null);
    this.revision++;
    this.event = { type: "pass", drawn: false };
    if (this.pending.responses.size === this.pending.options.size) this.resolveCalls();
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
      if (option.kind === "kakan" ? isWinningHand(tiles, other.melds.length) :
        other.melds.length === 0 && isThirteenOrphans(tiles)) {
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
    this.event = { type: "call", drawn: true };
  }

  tsumo(playerId: string, revision: unknown, paused: boolean): string | undefined {
    if (paused) return "接続が切れたプレイヤーの復帰を待っています。";
    if (revision !== this.revision) return "対局状態が更新されています。";
    const seat = this.seats[this.turn];
    if (this.finished || this.pending || seat.playerId !== playerId || seat.drawn === null ||
      !isWinningHand([...seat.hand, seat.drawn], seat.melds.length)) return "ツモ和了できません。";
    this.result = { kind: "tsumo", winners: [this.turn], from: null, tile: seat.drawn };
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
    this.revision++;
    this.event = { type: "call", drawn: true };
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

  view(playerId: string, disconnected: string[]): ComboView {
    const pending = this.pending;
    return {
      seats: this.seats.map((seat, index) => {
        const own = seat.playerId === playerId;
        const revealed = own || Boolean(this.result?.winners.includes(index)) || this.abortiveDraw?.seat === index;
        return {
          player: this.normal ? this.players[index] : this.players[index < 2 ? 0 : 1],
          hand: revealed ? [...seat.hand] : null,
          drawn: revealed ? seat.drawn : null,
          handCount: seat.hand.length,
          hasDrawn: seat.drawn !== null,
          discards: [...seat.discards],
          melds: seat.melds.map((meld) => ({
            ...meld,
            tiles: meld.tiles.map((tile, tileIndex) =>
              !own && meld.kind === "ankan" && (tileIndex === 0 || tileIndex === 3) ? null : tile),
          })),
          forbidden: own ? [...seat.forbidden] : [],
          riichi: seat.riichi,
          riichiDiscard: seat.riichiDiscard,
          kita: seat.kita,
        };
      }),
      turn: this.turn,
      revision: this.revision,
      remainingTiles: this.wall.length,
      doraIndicators: Array.from({ length: 1 + this.kanCount() }, (_, index) => this.deadWall[4 + index * 2]),
      finished: this.finished,
      disconnected: [...disconnected],
      calls: pending ? {
        from: pending.from, tile: pending.tile, source: pending.kan ? "kan" : "discard",
        options: [...pending.options].flatMap(([seat, choices]) =>
          this.seats[seat].playerId === playerId && !pending.responses.has(seat)
            ? [{ seat, choices: choices.map((choice) => ({ ...choice, indices: [...choice.indices], tiles: [...choice.tiles], forbidden: [...choice.forbidden] })) }]
            : []),
      } : null,
      selfKans: !pending && !this.finished && this.seats[this.turn].playerId === playerId ? this.selfKanOptions() : [],
      riichiDiscards: !pending && !this.finished && this.seats[this.turn].playerId === playerId ? this.riichiOptions() : [],
      canTsumo: !pending && !this.finished && this.seats[this.turn].playerId === playerId &&
        this.seats[this.turn].drawn !== null && isWinningHand([...this.seats[this.turn].hand, this.seats[this.turn].drawn!], this.seats[this.turn].melds.length),
      canAbortNineTerminals: !pending && !this.finished && this.seats[this.turn].playerId === playerId && this.canAbortNineTerminals(),
      canKita: !pending && !this.finished && this.seats[this.turn].playerId === playerId && this.canKita(),
      abortiveDraw: this.abortiveDraw ? { ...this.abortiveDraw } : null,
      result: this.result ? { ...this.result, winners: [...this.result.winners] } : null,
      event: this.event ? { ...this.event } : null,
    };
  }

  private callOptions(seatIndex: number, discarded: number, canChi: boolean): CallOption[] {
    const hand = this.seats[seatIndex].hand;
    const type = tileType(discarded);
    const matching = hand.flatMap((tile, index) => tileType(tile) === type ? [index] : []);
    const choices: CallOption[] = [];
    if (isWinningHand([...hand, discarded], this.seats[seatIndex].melds.length)) {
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
        const forbidden = [type];
        if (type === start && start + 3 < suit * 9 + 9) forbidden.push(start + 3);
        if (type === start + 2 && start - 1 >= suit * 9) forbidden.push(start - 1);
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
    const winners = calls.filter(([, choice]) => choice.kind === "ron").map(([seat]) => seat);
    if (winners.length) {
      this.pending = null;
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
        from.riichiDiscard = null;
      }
      this.result = { kind: "ron", winners, from: pending.from, tile: pending.tile };
      this.finished = true;
      this.event = { type: "ron", drawn: false };
      return;
    }
    calls.sort(([seatA, a], [seatB, b]) =>
      Number(a.kind === "chi") - Number(b.kind === "chi") ||
      (seatA - pending.from + this.seats.length) % this.seats.length - (seatB - pending.from + this.seats.length) % this.seats.length);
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
    const seat = this.seats[seatIndex];
    const tiles = choice.indices.map((index) => seat.hand[index]);
    for (const index of [...choice.indices].sort((a, b) => b - a)) seat.hand.splice(index, 1);
    const from = this.seats[pending.from];
    if (from.riichiDiscard === from.discards.length - 1) from.riichiDiscard = null;
    from.discards.pop();
    tiles.sort(sortTiles);
    const distance = (pending.from - seatIndex + this.seats.length) % this.seats.length;
    const calledIndex = distance === this.seats.length - 1 ? 0 : this.seats.length === 4 && distance === 2 ? 1 : tiles.length;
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
    this.seats[this.turn].drawn = this.draw();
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
    } else this.finished = true;
  }

  private kanCount(): number {
    return this.seats.flatMap((seat) => seat.melds).filter((meld) =>
      meld.kind === "kan" || meld.kind === "ankan" || meld.kind === "kakan").length;
  }

  private riichiOptions(): number[] {
    const seat = this.seats[this.turn];
    if (seat.riichi || seat.drawn === null || this.wall.length < 4 ||
      seat.melds.some((meld) => meld.kind !== "ankan")) return [];
    const tiles = [...seat.hand, seat.drawn];
    return tiles.flatMap((_, index) =>
      this.waits(tiles.filter((__, i) => i !== index), seat.melds.map((meld) => meld.tiles)).length ? [index] : []);
  }

  private waits(hand: number[], melds: number[][]): number[] {
    const waits = waitingTiles(hand, melds);
    return this.normal && this.seats.length === 3 ? waits.filter((tile) => tile < 1 || tile > 7) : waits;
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
    return tile;
  }
}
