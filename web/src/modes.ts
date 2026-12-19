export const modes = [
  {
    id: "four", number: "01", title: "四人麻雀",
    description: "Mリーグルール準拠で、4人の真剣勝負。",
    players: "4 PLAYERS", icon: "四", capacities: [4],
  },
  {
    id: "three", number: "02", title: "三人麻雀",
    description: "スピード感ある三麻。3人で卓を囲もう。",
    players: "3 PLAYERS", icon: "三", capacities: [3],
  },
  {
    id: "combo", number: "03", title: "コンビ麻雀",
    description: "1人で2人分の手牌を操作する1vs1の対戦モード。",
    players: "2 PLAYERS", icon: "双", capacities: [2],
  },
  {
    id: "honki", number: "04", title: "漢気麻雀",
    description: "役満・数え役満のみで和了を目指す三麻・四麻。",
    players: "3 / 4 PLAYERS", icon: "漢", capacities: [3, 4],
  },
  {
    id: "stack", number: "05", title: "手積麻雀",
    description: "自分側の壁を自分で積み上げる、予測不能な卓。",
    players: "3 / 4 PLAYERS", icon: "積", capacities: [3, 4],
  },
  {
    id: "raise", number: "06", title: "レイズ麻雀",
    description: "リーチの供託額を2の累乗で選び、和了時の翻数を上乗せ。",
    players: "3 / 4 PLAYERS", icon: "倍", capacities: [3, 4],
  },
  {
    id: "open", number: "07", title: "オープン麻雀",
    description: "リーチ後の無駄づもごとに、手牌の一つを公開する。",
    players: "3 / 4 PLAYERS", icon: "開", capacities: [3, 4],
  },
] as const;

export type ModeId = (typeof modes)[number]["id"];

export function getMode(id: unknown): (typeof modes)[number] | undefined {
  return modes.find((mode) => mode.id === id);
}

export const selectableModes = [
  {
    id: "four", title: "通常麻雀",
    description: "三人麻雀・四人麻雀で卓を囲もう。",
    players: "3 / 4 PLAYERS", icon: "麻", capacities: [3, 4],
  },
  ...modes.filter((mode) => mode.id !== "four" && mode.id !== "three"),
] as const;

export function modeForCapacity(mode: ModeId, capacity: number): ModeId {
  return mode === "four" && capacity === 3 ? "three" : mode;
}
