import type { ComboView } from "./combo";
import { tileType } from "./hand";

export const BOT_NAMES = {
  kokushi: "国士無双",
  chiitoitsu: "七対子",
  toitoi: "対々和・四暗刻",
} as const;

export type BotKind = keyof typeof BOT_NAMES;

export function isBotKind(value: unknown): value is BotKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BOT_NAMES, value);
}

export type BotAction =
  | { type: "call"; seat: number; choice: number | null; revision: number }
  | { type: "discard"; index: number; riichi: boolean; revision: number }
  | { type: "kan"; kind: "ankan" | "kakan"; tile: number; revision: number }
  | { type: "revealOpenTile"; index: number; revision: number }
  | { type: "kita" | "tsumo"; revision: number };

function handScore(kind: BotKind, tiles: number[]): number {
  const counts = Array<number>(34).fill(0);
  for (const tile of tiles) counts[tileType(tile)]++;
  if (kind === "kokushi") {
    const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    return orphans.filter((tile) => counts[tile] > 0).length * 100 +
      (orphans.some((tile) => counts[tile] >= 2) ? 40 : 0);
  }
  if (kind === "chiitoitsu") {
    return counts.filter((count) => count >= 2).length * 100 +
      counts.filter((count) => count === 1).length * 4;
  }
  return counts.reduce((score, count) => score + Math.min(count, 3) ** 2, 0);
}

export function chooseBotAction(kind: BotKind, playerId: string, view: ComboView): BotAction | null {
  if (view.finished || view.disconnected.length) return null;
  if (view.openMahjong?.pending) {
    const index = view.openMahjong.candidates[0];
    if (index !== undefined) return { type: "revealOpenTile", index, revision: view.revision };
  }
  if (view.calls) {
    const decision = view.calls.options[0];
    if (!decision) return null;
    const ron = decision.choices.findIndex((choice) => choice.kind === "ron");
    const pon = kind === "toitoi" ? decision.choices.findIndex((choice) => choice.kind === "pon" || choice.kind === "kan") : -1;
    return { type: "call", seat: decision.seat, choice: ron >= 0 ? ron : pon >= 0 ? pon : null, revision: view.revision };
  }
  const seat = view.seats[view.turn];
  if (seat.player.id !== playerId) return null;
  if (!seat.hand) throw new Error("Bot hand is unavailable");
  if (view.canTsumo) return { type: "tsumo", revision: view.revision };
  if (view.canKita && kind !== "kokushi" &&
    (seat.riichi || [...seat.hand, seat.drawn].filter((tile) => tile === 30).length === 1)) {
    return { type: "kita", revision: view.revision };
  }
  if (kind === "toitoi" && view.selfKans.length) {
    return { type: "kan", ...view.selfKans[0], revision: view.revision };
  }
  const tiles = seat.drawn === null ? seat.hand : [...seat.hand, seat.drawn];
  const candidates = tiles.flatMap((tile, index) =>
    (!seat.riichi || index === seat.hand!.length) && !seat.forbidden.includes(tileType(tile))
      ? [{ index, score: handScore(kind, tiles.filter((_, i) => i !== index)) }] : []);
  if (!candidates.length) throw new Error("Bot has no legal discard");
  const best = Math.max(...candidates.map((candidate) => candidate.score));
  const riichi = candidates.find((candidate) => candidate.score === best && view.riichiDiscards.includes(candidate.index));
  const discard = riichi ?? [...candidates].reverse().find((candidate) => candidate.score === best)!;
  return { type: "discard", index: discard.index, riichi: Boolean(riichi), revision: view.revision };
}
