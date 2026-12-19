/// <reference path="./majiang-core.d.ts" />
import Majiang from "@kobalab/majiang-core";
import { RED_FIVES, tileType, type WinScore } from "./hand";

type Meld = { kind: "chi" | "pon" | "kan" | "ankan" | "kakan"; tiles: number[]; from: number | null; calledIndex: number | null };

export type HonkiScore = { score: WinScore; qualifies: boolean; payments: number[] };

function tileCode(tile: number): string {
  const type = tileType(tile);
  const suit = type < 27 ? ["m", "p", "s"][Math.floor(type / 9)] : "z";
  const number = RED_FIVES.some((red) => red === tile) ? 0 : type < 27 ? type % 9 + 1 : type - 26;
  return `${suit}${number}`;
}

function meldCode(meld: Meld, seat: number): string {
  const suit = tileCode(meld.tiles[0])[0];
  if (meld.kind === "chi") {
    const digits = meld.tiles.map((tile, index) => ({ type: tileType(tile), digit: tileCode(tile)[1], called: index === meld.calledIndex }));
    digits.sort((a, b) => a.type - b.type);
    return suit + digits.map((tile) => tile.digit + (tile.called ? "-" : "")).join("");
  }
  const digits = meld.tiles.map((tile) => tileCode(tile)[1]).sort((a, b) => Number(b) - Number(a)).join("");
  if (meld.kind === "ankan") return suit + digits;
  if (meld.from === null) throw new Error("Open meld has no source");
  const direction = ["", "+", "=", "-"][(meld.from - seat + 4) % 4];
  if (!direction) throw new Error("Invalid meld source");
  return suit + digits + direction;
}

export function scoreHonki(input: {
  hand: number[];
  melds: Meld[];
  tile: number;
  kind: "ron" | "tsumo";
  seat: number;
  from?: number;
  roundWind: number;
  riichi: boolean;
  doubleRiichi: boolean;
  openRiichi: boolean;
  ippatsu: boolean;
  ippatsuUradora: boolean;
  openTanyao: boolean;
  firstTurn: boolean;
  rinshan: boolean;
  chankan: boolean;
  lastTile: boolean;
  indicators: number[];
  uraIndicators: number[];
  playerCount?: number;
}): HonkiScore {
  const concealed = input.hand.map(tileCode).join("");
  const drawn = input.kind === "tsumo" ? tileCode(input.tile) : "";
  const melds = input.melds.map((meld) => `,${meldCode(meld, input.seat)}`).join("");
  const hand = Majiang.Shoupai.fromString(concealed + drawn + melds);
  const direction = input.from === undefined ? "" : ["", "+", "=", "-"][(input.from - input.seat + 4) % 4];
  if (input.kind === "ron" && !direction) throw new Error("Invalid ron source");
  const param = Majiang.Util.hule_param({
    rule: Majiang.rule({ "クイタンあり": input.openTanyao, "ダブル役満あり": false }),
    zhuangfeng: input.roundWind,
    menfeng: input.seat,
    lizhi: input.openRiichi ? 1 : input.doubleRiichi ? 2 : input.riichi ? 1 : 0,
    yifa: input.ippatsuUradora && input.ippatsu,
    qianggang: input.chankan,
    lingshang: input.rinshan,
    haidi: input.lastTile && !input.rinshan && !input.chankan ? input.kind === "tsumo" ? 1 : 2 : 0,
    tianhu: input.firstTurn && input.kind === "tsumo" ? input.seat === 0 ? 1 : 2 : 0,
    baopai: input.indicators.map(tileCode),
    fubaopai: input.riichi && input.ippatsuUradora ? input.uraIndicators.map(tileCode) : null,
  });
  const result = Majiang.Util.hule(hand, input.kind === "ron" ? tileCode(input.tile) + direction : null, param);
  if (!result) throw new Error("Cannot score winning hand");
  const yaku = (result.hupai ?? []).map((item) => ({
    name: item.name,
    han: typeof item.fanshu === "number" ? item.fanshu : item.fanshu.length * 13,
    yakuman: typeof item.fanshu === "string",
  }));
  const yakuman = Boolean(result.damanguan);
  if (input.openRiichi && !yakuman) {
    const riichi = yaku.find((item) => item.name === "立直");
    if (riichi) {
      riichi.name = "オープン立直";
      riichi.han = 2;
    }
  }
  const han = yakuman ? yaku.reduce((sum, item) => sum + item.han, 0) : (result.fanshu ?? 0) + (input.openRiichi && result.fanshu ? 1 : 0);
  const qualifies = yakuman || han >= 13;
  const playerCount = input.playerCount ?? 4;
  let payments = (result.fenpei ?? Array(playerCount).fill(0)).slice(0, playerCount);
  while (payments.length < playerCount) payments.push(0);
  let points = result.defen;
  if (!yakuman && qualifies && result.fanshu !== undefined && result.fanshu < 13) {
    const base = input.seat === 0 ? 48000 : 32000;
    payments = Array(playerCount).fill(0);
    if (input.kind === "ron") {
      payments[input.from!] = -base;
    } else {
      for (let seat = 0; seat < playerCount; seat++) {
        if (seat !== input.seat) payments[seat] = -(input.seat === 0 || seat === 0 ? 16000 : 8000);
      }
    }
    payments[input.seat] = base;
    points = base;
  }
  return {
    score: {
      yaku, han, fu: result.fu ?? 0, points,
      payments: [...payments],
      redDora: yaku.find((item) => item.name === "赤ドラ")?.han ?? 0,
      dora: yaku.find((item) => item.name === "ドラ")?.han ?? 0,
    },
    qualifies,
    payments,
  };
}
