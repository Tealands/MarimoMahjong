import { describe, expect, it } from "vitest";
import { getRaiseBonusHan } from "./raise";
import { Lobby } from "../../server/src/lobby";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";
import { hasWinningYaku, scoreWinningHand } from "../../server/src/hand";

describe("getRaiseBonusHan", () => {
  it.each([
    [1000, 0],
    [2000, 2],
    [4000, 4],
    [8000, 6],
    [16000, 8],
  ])("returns %i han for a %i point raise", (stake, bonus) => {
    expect(getRaiseBonusHan(stake)).toBe(bonus);
  });

  it.each([0, 999, 1001, -1000, 3000, 5000, 6000])(
    "rejects invalid raise amount %i",
    (stake) => {
      expect(() => getRaiseBonusHan(stake)).toThrow(RangeError);
    },
  );
});

describe("raise mahjong game", () => {
  it.each([[3, 8000], [4, 2000]] as const)(
    "starts a %i-player game with raise stake %i",
    (capacity, stake) => {
      const lobby = new Lobby();
      for (let index = 0; index < capacity; index++) {
        lobby.register(String(index), `Player ${index}`);
      }
      lobby.create("0", "room", "Raise Table", M_LEAGUE_DEFAULTS, "raise", capacity, stake);
      for (let index = 1; index < capacity; index++) {
        lobby.join(String(index), "room");
      }
      expect(lobby.start("0")).toBeUndefined();
      const view = lobby.gameView("0")!;
      expect(view.raise).toEqual({
        stake,
        bonusHan: getRaiseBonusHan(stake),
        pot: 0,
      });
      expect(view.raiseStake).toBe(stake);
      expect(view.raisePot).toBe(0);
      expect(view.raiseBonusHan).toBe(getRaiseBonusHan(stake));
    },
  );
});

describe("yaku and dora scoring", () => {
  it("calculates dora and red dora for a winning hand", () => {
    const hand = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 27];
    const score = scoreWinningHand({
      hand,
      melds: [],
      winningTile: 27,
      kind: "tsumo",
      riichi: true,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: false,
      seatCount: 4,
      indicators: [1],
      atozuke: false,
      openTanyao: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    });
    expect(score.yaku.map((item) => item.name)).toContain("立直");
    expect(score.dora).toBe(1);
  });

  it("counts red dora in the winning tiles", () => {
    const score = scoreWinningHand({
      hand: [34, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 27],
      melds: [],
      winningTile: 27,
      kind: "ron",
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: false,
      seatCount: 4,
      indicators: [33],
      atozuke: false,
      openTanyao: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    });
    expect(score.redDora).toBe(1);
  });

  it("recognizes thirteen orphans as a yakuman", () => {
    const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    const score = scoreWinningHand({
      hand: orphans,
      melds: [],
      winningTile: 0,
      kind: "tsumo",
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: false,
      seatCount: 4,
      indicators: [],
      atozuke: false,
      openTanyao: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    });
    expect(score.yaku).toContainEqual({ name: "国士無双", han: 13, yakuman: true });
  });

  it("counts both round and seat wind yakuhai", () => {
    const score = scoreWinningHand({
      hand: [27, 27, 0, 1, 2, 9, 10, 11, 18, 19, 20, 28, 28],
      melds: [],
      winningTile: 27,
      kind: "ron",
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: true,
      seatWind: 0,
      roundWind: 0,
      seatCount: 4,
      indicators: [],
      atozuke: false,
      openTanyao: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    });

    expect(score.yaku.filter((item) => item.name === "役牌：東")).toHaveLength(2);
    expect(score.han).toBeGreaterThanOrEqual(4);
    expect(hasWinningYaku(score)).toBe(true);
  });

  it("recognizes yaku from an open meld", () => {
    const score = scoreWinningHand({
      hand: [9, 10, 11, 18, 19, 20, 21, 22, 23, 27],
      melds: [{ kind: "pon", tiles: [31, 31, 31], from: 0, calledIndex: 0 }],
      winningTile: 27,
      kind: "tsumo",
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: false,
      seatWind: 1,
      roundWind: 0,
      seatCount: 4,
      indicators: [],
      atozuke: false,
      openTanyao: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    });

    expect(score.yaku).toContainEqual({ name: "役牌：白", han: 1, yakuman: false });
  });

  it("applies the open tanyao setting to an open hand", () => {
    const input = {
      hand: [11, 12, 13, 21, 22, 23, 22, 23, 24, 19],
      melds: [{ kind: "chi" as const, tiles: [10, 11, 12], from: 0, calledIndex: 0 }],
      winningTile: 19,
      kind: "ron" as const,
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: false,
      seatWind: 1,
      roundWind: 0,
      seatCount: 4,
      indicators: [],
      atozuke: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    };

    expect(hasWinningYaku(scoreWinningHand({ ...input, openTanyao: true }))).toBe(true);
    expect(hasWinningYaku(scoreWinningHand({ ...input, openTanyao: false }))).toBe(false);
  });

  it("does not treat dora as a yaku when no other yaku is present", () => {
    const input = {
      hand: [0, 1, 2, 12, 13, 14, 24, 25, 26, 1, 2, 3, 30],
      melds: [],
      winningTile: 30,
      kind: "ron" as const,
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      isDealer: false,
      seatCount: 4,
      indicators: [29],
      atozuke: false,
      openTanyao: false,
      tsumoFirstTurn: false,
      ronFirstTurn: false,
      haitei: false,
      houtei: false,
    };
    const score = scoreWinningHand(input);

    expect(score.yaku).toContainEqual({ name: "役なし", han: 0, yakuman: false });
    expect(score.dora).toBe(2);
    expect(hasWinningYaku(score)).toBe(false);
    expect(hasWinningYaku(scoreWinningHand({ ...input, chankan: true }))).toBe(true);
  });
});
