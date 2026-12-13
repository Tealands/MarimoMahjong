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
