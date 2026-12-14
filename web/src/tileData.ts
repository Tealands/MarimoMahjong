import { RED_FIVES, tileType } from "../../server/src/hand";
import type { TileData } from "./TileFace";

const numbers = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
const honors = ["東", "南", "西", "北", "白", "發", "中"];

export function tileData(tile: number): TileData {
  if (!Number.isInteger(tile) || tile < 0 || tile > RED_FIVES[RED_FIVES.length - 1]) {
    throw new Error(`Unknown tile: ${tile}`);
  }
  const base = tileType(tile);
  const red = base !== tile;
  if (base >= 27) return { suit: "honor", value: honors[base - 27], label: honors[base - 27] };
  const number = base % 9;
  const suit = Math.floor(base / 9);
  const prefix = red ? "赤" : "";
  if (suit === 0) return { suit: "man", value: numbers[number], label: `${prefix}${numbers[number]}萬`, red };
  return {
    suit: suit === 1 ? "pin" : "sou",
    value: String(number + 1),
    label: `${prefix}${numbers[number]}${suit === 1 ? "筒" : "索"}`,
    red,
  };
}
