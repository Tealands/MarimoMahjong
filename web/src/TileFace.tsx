export type Suit = "man" | "pin" | "sou" | "honor";
export type TileData = { suit: Suit; value: string; label: string; red?: boolean };

const redFiveImages: Record<Exclude<Suit, "honor">, string> = {
  man: new URL("../../assets/images/manzu_all/red-5m.png", import.meta.url).href,
  pin: new URL("../../assets/images/pinzu_all/red-5p.png", import.meta.url).href,
  sou: new URL("../../assets/images/sozu_all/red-5s.png", import.meta.url).href,
};

const tileImages: Record<Suit, Record<string, string>> = {
  man: {
    一: new URL("../../assets/images/manzu_all/1m.png", import.meta.url).href,
    二: new URL("../../assets/images/manzu_all/2m.png", import.meta.url).href,
    三: new URL("../../assets/images/manzu_all/3m.png", import.meta.url).href,
    四: new URL("../../assets/images/manzu_all/4m.png", import.meta.url).href,
    五: new URL("../../assets/images/manzu_all/5m.png", import.meta.url).href,
    六: new URL("../../assets/images/manzu_all/6m.png", import.meta.url).href,
    七: new URL("../../assets/images/manzu_all/7m.png", import.meta.url).href,
    八: new URL("../../assets/images/manzu_all/8m.png", import.meta.url).href,
    九: new URL("../../assets/images/manzu_all/9m.png", import.meta.url).href,
  },
  pin: {
    "1": new URL("../../assets/images/pinzu_all/1p.png", import.meta.url).href,
    "2": new URL("../../assets/images/pinzu_all/2p.png", import.meta.url).href,
    "3": new URL("../../assets/images/pinzu_all/3p.png", import.meta.url).href,
    "4": new URL("../../assets/images/pinzu_all/4p.png", import.meta.url).href,
    "5": new URL("../../assets/images/pinzu_all/5p.png", import.meta.url).href,
    "6": new URL("../../assets/images/pinzu_all/6p.png", import.meta.url).href,
    "7": new URL("../../assets/images/pinzu_all/7p.png", import.meta.url).href,
    "8": new URL("../../assets/images/pinzu_all/8p.png", import.meta.url).href,
    "9": new URL("../../assets/images/pinzu_all/9p.png", import.meta.url).href,
  },
  sou: {
    "1": new URL("../../assets/images/sozu_all/1s.png", import.meta.url).href,
    "2": new URL("../../assets/images/sozu_all/2s.png", import.meta.url).href,
    "3": new URL("../../assets/images/sozu_all/3s.png", import.meta.url).href,
    "4": new URL("../../assets/images/sozu_all/4s.png", import.meta.url).href,
    "5": new URL("../../assets/images/sozu_all/5s.png", import.meta.url).href,
    "6": new URL("../../assets/images/sozu_all/6s.png", import.meta.url).href,
    "7": new URL("../../assets/images/sozu_all/7s.png", import.meta.url).href,
    "8": new URL("../../assets/images/sozu_all/8s.png", import.meta.url).href,
    "9": new URL("../../assets/images/sozu_all/9s.png", import.meta.url).href,
  },
  honor: {
    東: new URL("../../assets/images/tupai2_all/p_ji_e_1.gif", import.meta.url).href,
    南: new URL("../../assets/images/tupai2_all/p_ji_s_1.gif", import.meta.url).href,
    西: new URL("../../assets/images/tupai2_all/p_ji_w_1.gif", import.meta.url).href,
    北: new URL("../../assets/images/tupai2_all/p_ji_n_1.gif", import.meta.url).href,
    白: new URL("../../assets/images/tupai2_all/p_no_1.gif", import.meta.url).href,
    發: new URL("../../assets/images/tupai2_all/p_ji_h_1.gif", import.meta.url).href,
    中: new URL("../../assets/images/tupai2_all/p_ji_c_1.gif", import.meta.url).href,
  },
};

export default function TileFace({ tile }: { tile: TileData }) {
  if (tile.red && (tile.suit === "honor" || tile.value !== (tile.suit === "man" ? "五" : "5"))) {
    throw new Error(`Unknown red tile: ${tile.suit} ${tile.value}`);
  }
  const image = tile.red && tile.suit !== "honor" ? redFiveImages[tile.suit] : tileImages[tile.suit][tile.value];
  if (!image) throw new Error(`Unknown tile: ${tile.suit} ${tile.value}`);
  return <img className={`tile-image${tile.suit === "honor" ? "" : " tile-image-suited"}`} src={image} alt="" aria-hidden="true" />;
}
