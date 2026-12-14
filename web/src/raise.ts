export function getRaiseBonusHan(stake: number): number {
  if (!Number.isSafeInteger(stake) || stake < 1000 || stake % 1000 !== 0) {
    throw new RangeError("レイズ額は1000点以上の1000点単位で指定してください。");
  }

  let multiplier = stake / 1000;
  if ((multiplier & (multiplier - 1)) !== 0) {
    throw new RangeError("レイズ額は1000点×2の累乗のみ指定できます。");
  }

  let doublings = 0;
  while (multiplier >= 2) {
    multiplier /= 2;
    doublings += 1;
  }
  return doublings * 2;
}

export const RAISE_STAKES = [1000, 2000, 4000, 8000, 16000, 32000] as const;
