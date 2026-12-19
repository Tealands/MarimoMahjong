/// <reference path="./majiang-core.d.ts" />
import Majiang from "@kobalab/majiang-core";

export const RED_FIVES = [34, 35, 36] as const;
const FIVE_TYPES = [4, 13, 22] as const;
const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function isThirteenOrphans(tiles: number[]): boolean {
  if (tiles.length !== 14) return false;
  const types = tiles.map(tileType);
  return types.every((tile) => ORPHANS.includes(tile)) && ORPHANS.every((tile) => types.includes(tile));
}

export function tileType(tile: number): number {
  const redIndex = RED_FIVES.findIndex((red) => red === tile);
  return redIndex < 0 ? tile : FIVE_TYPES[redIndex];
}

export function isWinningHand(tiles: number[], meldCount: number, forbiddenTriplet?: number): boolean {
  if (tiles.length !== 14 - meldCount * 3 || meldCount < 0 || meldCount > 4) return false;
  const counts = Array<number>(34).fill(0);
  for (const tile of tiles) {
    const type = tileType(tile);
    if (!Number.isInteger(type) || type < 0 || type >= 34 || ++counts[type] > 4) return false;
  }
  if (meldCount === 0) {
    if (counts.filter((count) => count === 2).length === 7) return true;
    if (isThirteenOrphans(tiles)) return true;
  }
  function groups(remaining: number): boolean {
    const first = counts.findIndex((count) => count > 0);
    if (first < 0) return remaining === 0;
    if (remaining === 0) return false;
    if (counts[first] >= 3 && first !== forbiddenTriplet) {
      counts[first] -= 3;
      const valid = groups(remaining - 1);
      counts[first] += 3;
      if (valid) return true;
    }
    if (first < 27 && first % 9 <= 6 && counts[first + 1] && counts[first + 2]) {
      counts[first]--; counts[first + 1]--; counts[first + 2]--;
      const valid = groups(remaining - 1);
      counts[first]++; counts[first + 1]++; counts[first + 2]++;
      if (valid) return true;
    }
    return false;
  }
  for (let pair = 0; pair < 34; pair++) {
    if (counts[pair] < 2) continue;
    counts[pair] -= 2;
    const valid = groups(4 - meldCount);
    counts[pair] += 2;
    if (valid) return true;
  }
  return false;
}

export function waitingTiles(hand: number[], melds: number[][]): number[] {
  const counts = Array<number>(34).fill(0);
  for (const tile of [...hand, ...melds.flat()]) counts[tileType(tile)]++;
  return Array.from({ length: 34 }, (_, tile) => tile).filter((tile) =>
    counts[tile] < 4 && isWinningHand([...hand, tile], melds.length));
}

export type Yaku = { name: string; han: number; yakuman: boolean };
export type WinScore = {
  yaku: Yaku[];
  han: number;
  fu: number;
  points: number;
  payment?: number;
  payments: number[];
  redDora: number;
  dora: number;
};

type MeldInfo = {
  kind: "chi" | "pon" | "kan" | "ankan" | "kakan";
  tiles: number[];
  from?: number | null;
  calledIndex?: number | null;
};

const SUITS = ["m", "p", "s", "z"] as const;
const BONUS_YAKU = new Set(["ドラ", "赤ドラ", "裏ドラ"]);

function tileCode(tile: number): string {
  const type = tileType(tile);
  if (!Number.isInteger(type) || type < 0 || type >= 34) throw new RangeError(`Invalid tile: ${tile}`);
  const suit = SUITS[Math.floor(type / 9)] ?? "z";
  const number = RED_FIVES.includes(tile as typeof RED_FIVES[number]) ? 0 : type < 27 ? type % 9 + 1 : type - 26;
  return `${suit}${number}`;
}

function concealedCode(tiles: number[]): string {
  return SUITS.map((suit) => {
    const digits = tiles
      .filter((tile) => tileCode(tile)[0] === suit)
      .sort((a, b) => tileType(a) - tileType(b) || a - b)
      .map((tile) => tileCode(tile)[1])
      .join("");
    return digits ? `${suit}${digits}` : "";
  })
    .filter((group) => group.length > 0)
    .join("");
}

export function doraNext(indicator: number): number {
  const type = tileType(indicator);
  if (type >= 27 && type <= 30) return 27 + (type - 27 + 1) % 4;
  if (type >= 31) return 31 + (type - 31 + 1) % 3;
  return Math.floor(type / 9) * 9 + (type % 9 + 1) % 9;
}

function countDora(tiles: number[], indicators: number[]): number {
  const doraTypes = new Set(indicators.map(doraNext));
  return tiles.reduce((count, tile) => count + (doraTypes.has(tileType(tile)) ? 1 : 0), 0);
}

function meldCode(meld: MeldInfo, seatWind: number): string {
  const tiles = [...meld.tiles].sort((a, b) => tileType(a) - tileType(b) || a - b);
  if (meld.kind === "chi") {
    const calledIndex = meld.calledIndex ?? 0;
    const calledTile = meld.tiles[calledIndex];
    const digits = tiles.map((tile) => `${tileCode(tile)[1]}${tile === calledTile ? "-" : ""}`).join("");
    return `${tileCode(tiles[0])[0]}${digits}`;
  }
  const digits = tiles.map((tile) => tileCode(tile)[1]).sort((a, b) => Number(b) - Number(a)).join("");
  if (meld.kind === "ankan") return `${tileCode(tiles[0])[0]}${digits}`;
  return `${tileCode(tiles[0])[0]}${digits}${meldDirection(meld, seatWind)}`;
}

function meldDirection(meld: MeldInfo, seatWind: number): string {
  if (meld.from === null || meld.from === undefined) return "+";
  const direction = ["", "+", "=", "-"][(meld.from - seatWind + 4) % 4];
  if (!direction) throw new Error("Invalid meld source");
  return direction;
}

function normalizedYakuName(name: string): string {
  if (name.startsWith("翻牌 ")) return `役牌：${name.slice(3)}`;
  if (name.startsWith("自風 ") || name.startsWith("場風 ")) return `役牌：${name.slice(3)}`;
  if (name.startsWith("国士無双")) return "国士無双";
  return name;
}

function doraHan(yaku: Yaku[], name: string): number {
  return yaku.find((item) => item.name === name)?.han ?? 0;
}

export function hasWinningYaku(score: WinScore): boolean {
  return score.yaku.some((item) => item.han > 0 && item.name !== "役なし" && !BONUS_YAKU.has(item.name));
}

export function scoreWinningHand(options: {
  hand: number[];
  melds: MeldInfo[];
  winningTile: number;
  kind: "tsumo" | "ron";
  riichi: boolean;
  openRiichi?: boolean;
  seatWind?: number;
  roundWind?: number;
  from?: number;
  chankan?: boolean;
  rinshan?: boolean;
  ippatsu: boolean;
  doubleRiichi: boolean;
  isDealer: boolean;
  seatCount: number;
  indicators: number[];
  atozuke: boolean;
  openTanyao: boolean;
  tsumoFirstTurn: boolean;
  ronFirstTurn: boolean;
  haitei: boolean;
  houtei: boolean;
  honba?: number;
  riichiSticks?: number;
  sanmaTsumoLoss?: boolean;
  kuikaeEnabled?: boolean;
  localYakuEnabled?: boolean;
}): WinScore {
  const seatWind = options.seatWind ?? (options.isDealer ? 0 : 1);
  if (options.hand.length !== 13 - options.melds.length * 3 ||
    options.melds.length > 4 || options.seatCount < 3 || options.seatCount > 4 ||
    !Number.isInteger(seatWind) || seatWind < 0 || seatWind > 3) {
    throw new RangeError("Invalid winning hand");
  }

  const concealed = concealedCode(options.hand);
  const drawn = options.kind === "tsumo" ? tileCode(options.winningTile) : "";
  const melds = options.melds.map((meld) => `,${meldCode(meld, seatWind)}`).join("");
  const hand = Majiang.Shoupai.fromString(concealed + drawn + melds);
  const direction = options.from === undefined
    ? "+"
    : ["", "+", "=", "-"][(options.from - seatWind + 4) % 4];
  if (options.kind === "ron" && !direction) throw new Error("Invalid ron source");
  const result = Majiang.Util.hule(hand, options.kind === "ron" ? `${tileCode(options.winningTile)}${direction}` : null,
    Majiang.Util.hule_param({
      rule: Majiang.rule({
        "クイタンあり": options.openTanyao,
        "ダブル役満あり": false,
        "喰い替え許可レベル": options.kuikaeEnabled ? 2 : 0,
      }),
      zhuangfeng: options.roundWind ?? 0,
      menfeng: seatWind,
      lizhi: options.openRiichi ? 1 : options.doubleRiichi ? 2 : options.riichi ? 1 : 0,
      yifa: options.ippatsu && options.riichi,
      qianggang: options.chankan ?? false,
      lingshang: options.rinshan ?? false,
      haidi: options.haitei && options.kind === "tsumo" ? 1 :
        options.houtei && options.kind === "ron" ? 2 : 0,
      tianhu: options.tsumoFirstTurn ? options.isDealer ? 1 : 2 : 0,
      baopai: options.indicators.map(tileCode),
      fubaopai: null,
      changbang: options.honba ?? 0,
      lizhibang: options.riichiSticks ?? 0,
    }));

  const tiles = [...options.hand, ...options.melds.flatMap((meld) => meld.tiles), options.winningTile];
  const redDora = tiles.filter((tile) => RED_FIVES.includes(tile as typeof RED_FIVES[number])).length;
  const yaku: Yaku[] = (result?.hupai ?? []).map((item) => ({
    name: normalizedYakuName(item.name),
    han: typeof item.fanshu === "number" ? item.fanshu : 13,
    yakuman: typeof item.fanshu === "string",
  }));
  let hasYaku = yaku.some((item) => item.han > 0 && !BONUS_YAKU.has(item.name));
  let localYakuman = false;
  if (options.openRiichi && hasYaku && !yaku.some((item) => item.yakuman)) {
    const riichi = yaku.find((item) => item.name === "立直");
    if (riichi) {
      riichi.name = "オープン立直";
      riichi.han = 2;
    }
  }
  if (options.localYakuEnabled && options.kind === "ron" && options.ronFirstTurn) {
    yaku.push({ name: "人和", han: 13, yakuman: true });
    hasYaku = true;
    localYakuman = true;
  }
  if (!hasYaku) {
    yaku.push({ name: "役なし", han: 0, yakuman: false });
    const doraCount = countDora(tiles, options.indicators);
    if (doraCount && !yaku.some((item) => item.name === "ドラ")) {
      yaku.push({ name: "ドラ", han: doraCount, yakuman: false });
    }
    if (redDora && !yaku.some((item) => item.name === "赤ドラ")) {
      yaku.push({ name: "赤ドラ", han: redDora, yakuman: false });
    }
  }

  const dora = countDora(tiles, options.indicators);
  const payments = [...(result?.fenpei ?? Array<number>(4).fill(0))] as number[];
  if (options.kind === "tsumo" && options.seatCount === 3) {
    const absentPayment = payments[3] ?? 0;
    if (options.sanmaTsumoLoss ?? true) {
      payments[seatWind] += absentPayment;
    } else {
      const payers = [0, 1, 2].filter((seat) => seat !== seatWind);
      let remaining = -absentPayment;
      for (let index = 0; index < payers.length; index++) {
        const share = index === payers.length - 1
          ? remaining
          : Math.ceil(remaining / (payers.length - index) / 100) * 100;
        payments[payers[index]] -= share;
        remaining -= share;
      }
    }
  }
  const han = localYakuman
    ? 13
    : hasYaku && result?.damanguan
    ? yaku.filter((item) => item.yakuman).reduce((sum, item) => sum + item.han, 0)
    : hasYaku
      ? (result?.fanshu ?? 0) + (options.openRiichi && result?.fanshu ? 1 : 0)
      : dora + redDora;
  return {
    yaku,
    han,
    fu: hasYaku ? result?.fu ?? 0 : 0,
    points: localYakuman ? (seatWind === 0 ? 48000 : 32000) : hasYaku ? result?.defen ?? 0 : 0,
    payments,
    redDora: doraHan(yaku, "赤ドラ") || redDora,
    dora,
  };
}
