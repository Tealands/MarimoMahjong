import { RED_FIVES, tileType } from "./hand";
import type { Player } from "./lobby";
import type { MatchView } from "./combo";

export interface StackView {
  match: MatchView | null;
  spectatorPerspective: number | "all" | null;
  phase: "stacking" | "dealing" | "dealt";
  deadline: number;
  columns: number;
  players: { player: Player; ready: boolean }[];
  tiles: number[];
  dice: [number, number] | null;
  opening: { seat: number; column: number } | null;
  walls: boolean[][];
  ownWall: number[];
  hand: number[];
  handCounts: number[];
  knownHands: ({ tiles: number[]; hiddenCount: number } | null)[];
  revision: number;
  disconnected: string[];
}

function randomBelow(limit: number): number {
  const max = 0x100000000 - (0x100000000 % limit);
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= max);
  return value[0] % limit;
}

export class StackGame {
  private readonly walls: number[][];
  private readonly ready: boolean[];
  private readonly revisions: number[];
  private readonly deadline: number;
  private phase: StackView["phase"] = "stacking";
  private dice: [number, number] | null = null;
  private opening: StackView["opening"] = null;
  private readonly present: boolean[][];
  private readonly hands: number[][];
  private readonly handSources: number[][];
  private drawOrder: { seat: number; index: number }[] = [];
  private deadWall: number[] = [];
  private dealStarted = 0;
  private dealStep = 0;

  constructor(private readonly players: Player[], redFives: boolean, private readonly now = Date.now, private readonly randomIndex = randomBelow) {
    if (players.length !== 3 && players.length !== 4) throw new Error("Stack games require three or four players");
    const tiles = Array.from({ length: 136 }, (_, index) => Math.floor(index / 4))
      .filter((tile) => players.length === 4 || tile < 1 || tile > 7);
    if (redFives) {
      for (const [index, type] of [4, 13, 22].entries()) {
        const tileIndex = tiles.indexOf(type);
        if (tileIndex >= 0) tiles[tileIndex] = RED_FIVES[index];
      }
    }
    for (let i = tiles.length - 1; i > 0; i--) {
      const j = this.randomIndex(i + 1);
      [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
    }
    const count = tiles.length / players.length;
    this.walls = players.map((_, index) => tiles.slice(index * count, (index + 1) * count));
    this.ready = players.map(() => false);
    this.revisions = players.map(() => 0);
    this.present = this.walls.map((wall) => wall.map(() => true));
    this.hands = players.map(() => []);
    this.handSources = players.map(() => []);
    this.deadline = this.now() + 30_000;
  }

  private advance(): void {
    const now = this.now();
    if (this.phase === "stacking" && now >= this.deadline) this.startDealing(this.deadline);
    if (this.phase !== "dealing") return;
    const target = Math.min(this.players.length * 4, Math.floor((now - this.dealStarted) / 800));
    while (this.dealStep < target) {
      const seat = this.dealStep % this.players.length;
      const lastRound = this.dealStep >= this.players.length * 3;
      const count = lastRound ? (seat === 0 ? 2 : 1) : 4;
      for (let i = 0; i < count; i++) {
        const source = this.drawOrder.splice(lastRound && seat === 0 && i === 1 ? 1 : 0, 1)[0];
        if (!source) throw new Error("Not enough tiles to deal");
        this.present[source.seat][source.index] = false;
        this.hands[seat].push(this.walls[source.seat][source.index]);
        this.handSources[seat].push(source.seat);
      }
      this.dealStep++;
    }
    if (this.dealStep === this.players.length * 4) this.phase = "dealt";
  }

  private startDealing(start: number): void {
    this.phase = "dealing";
    this.dealStarted = start;
    this.dice = [this.randomIndex(6) + 1, this.randomIndex(6) + 1];
    const sum = this.dice[0] + this.dice[1];
    const seat = (sum - 1) % this.players.length;
    const columns = this.walls[seat].length / 2;
    const column = columns - 1 - sum;
    this.opening = { seat, column };
    for (let offset = 0; offset < this.players.length; offset++) {
      const wallSeat = (seat + offset) % this.players.length;
      const startColumn = offset === 0 ? column : columns - 1;
      for (let col = startColumn; col >= 0; col--) {
        this.drawOrder.push({ seat: wallSeat, index: col }, { seat: wallSeat, index: columns + col });
      }
    }
    for (let col = columns - 1; col > column; col--) {
      this.drawOrder.push({ seat, index: col }, { seat, index: columns + col });
    }
    this.deadWall = this.drawOrder.splice(-14).map((source) => this.walls[source.seat][source.index]);
  }

  gameData(): { hands: number[][]; liveWall: number[]; deadWall: number[] } {
    this.advance();
    if (this.phase !== "dealt") throw new Error("The stack is not dealt yet");
    return {
      hands: this.hands.map((hand) => [...hand]),
      liveWall: this.drawOrder.map((source) => this.walls[source.seat][source.index]),
      deadWall: [...this.deadWall],
    };
  }

  swap(playerId: string, from: unknown, to: unknown, revision: unknown, paused: boolean): string | undefined {
    this.advance();
    const seat = this.players.findIndex((player) => player.id === playerId);
    if (seat < 0 || paused || this.phase !== "stacking" || this.ready[seat]) return "山を並べ替えできません。";
    if (revision !== this.revisions[seat]) return "山の状態が更新されています。";
    const tiles = this.walls[seat];
    if (typeof from !== "number" || typeof to !== "number" || !Number.isInteger(from) || !Number.isInteger(to) ||
      from < 0 || from >= tiles.length || to < 0 || to >= tiles.length || from === to) return "選択した牌が正しくありません。";
    [tiles[from], tiles[to]] = [tiles[to], tiles[from]];
    this.revisions[seat]++;
  }

  confirm(playerId: string, revision: unknown, paused: boolean): string | undefined {
    this.advance();
    const seat = this.players.findIndex((player) => player.id === playerId);
    if (seat < 0 || paused || this.phase !== "stacking" || this.ready[seat]) return "山を確定できません。";
    if (revision !== this.revisions[seat]) return "山の状態が更新されています。";
    this.ready[seat] = true;
    this.revisions[seat]++;
    if (this.ready.every(Boolean)) this.startDealing(this.now());
  }

  playerAt(seat: number): Player {
    const player = this.players[seat];
    if (!player) throw new Error("Seat is not in this stack game");
    return player;
  }

  view(playerId: string, disconnected: string[], revealAll = false): StackView {
    this.advance();
    const seat = this.players.findIndex((player) => player.id === playerId);
    if (seat < 0) throw new Error("Player is not in this stack game");
    return {
      spectatorPerspective: null,
      phase: this.phase,
      deadline: this.deadline,
      columns: this.walls[seat].length / 2,
      match: null,
      players: this.players.map((player, index) => ({ player, ready: this.ready[index] || this.phase !== "stacking" })),
      tiles: this.phase === "stacking" && !revealAll ? [...this.walls[seat]] : [],
      dice: this.dice ? [...this.dice] : null,
      opening: this.opening ? { ...this.opening } : null,
      walls: this.present.map((wall) => [...wall]),
      ownWall: revealAll ? [] : [...this.walls[seat]],
      hand: [...this.hands[seat]].sort((a, b) => tileType(a) - tileType(b) || a - b),
      handCounts: this.hands.map((hand) => hand.length),
      knownHands: this.hands.map((hand, owner) => {
        if (owner === seat) return null;
        const tiles = hand.filter((_, index) => revealAll || this.handSources[owner][index] === seat)
          .sort((a, b) => tileType(a) - tileType(b) || a - b);
        return { tiles, hiddenCount: hand.length - tiles.length };
      }),
      revision: this.revisions[seat],
      disconnected: [...disconnected],
    };
  }
}
