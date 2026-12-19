export interface TableSettingDef {
  id: BooleanSettingKey;
  label: string;
  description: string;
  sanmaOnly?: boolean;
  detailedOnly?: boolean;
}

export type ChatPermission = "send" | "view" | "none";
export type MatchLength = "east" | "half";
export type SimultaneousWin = "double" | "head";
export type BooleanSettingKey = Exclude<keyof TableSettings,
  "matchLength" | "startingPoints" | "timeLimitSeconds" | "playerChat" | "spectatorChat" |
  "simultaneousWin" | "umaTop" | "umaSecond" | "umaThird" | "umaFourth" | "oka" | "yakitoriPenalty">;
export const CHAT_MAX_LENGTH = 200;
export const CHAT_PERMISSION_LABELS: Record<ChatPermission, string> = {
  send: "発言・閲覧可",
  view: "閲覧のみ",
  none: "使用不可",
};
export function isChatPermission(value: string): value is ChatPermission {
  return value === "send" || value === "view" || value === "none";
}

export interface TableSettings {
  matchLength: MatchLength;
  simultaneousWin: SimultaneousWin;
  startingPoints: number;
  umaTop: number;
  umaSecond: number;
  umaThird: number;
  umaFourth: number;
  oka: number;
  yakitoriEnabled: boolean;
  yakitoriPenalty: number;
  redFives: boolean;
  openTanyao: boolean;
  atozuke: boolean;
  ippatsuUradora: boolean;
  bust: boolean;
  abortiveDraws: boolean;
  sanmaKitaNuki: boolean;
  openRiichi: boolean;
  openRiichiYakuman: boolean;
  kuikaeEnabled: boolean;
  localYakuEnabled: boolean;
  sanmaTsumoLoss: boolean;
  dealerTenpaiRepeat: boolean;
  agariYame: boolean;
  timeLimitEnabled: boolean;
  timeLimitSeconds: number;
  playerChat: ChatPermission;
  spectatorChat: ChatPermission;
}

// 途中流局は選択できるよう初期設定で有効にする。
export const M_LEAGUE_DEFAULTS: TableSettings = {
  matchLength: "half",
  simultaneousWin: "double",
  startingPoints: 25000,
  umaTop: 10,
  umaSecond: 5,
  umaThird: -5,
  umaFourth: -10,
  oka: 30000,
  yakitoriEnabled: false,
  yakitoriPenalty: 1000,
  redFives: true,
  openTanyao: true,
  atozuke: true,
  ippatsuUradora: true,
  bust: false,
  abortiveDraws: true,
  sanmaKitaNuki: true,
  openRiichi: false,
  openRiichiYakuman: false,
  kuikaeEnabled: false,
  localYakuEnabled: false,
  sanmaTsumoLoss: true,
  dealerTenpaiRepeat: true,
  agariYame: false,
  timeLimitEnabled: false,
  timeLimitSeconds: 30,
  playerChat: "send",
  spectatorChat: "send",
};

export const TABLE_SETTING_DEFS: TableSettingDef[] = [
  { id: "redFives", label: "赤ドラ", description: "5萬・5筒・5索 各1枚" },
  { id: "openTanyao", label: "喰いタン", description: "鳴いた断么九を認める" },
  { id: "atozuke", label: "後付け", description: "役の後付けを認める" },
  { id: "ippatsuUradora", label: "一発・裏ドラ", description: "一発と裏ドラを採用", detailedOnly: true },
  { id: "bust", label: "トビ終了", description: "持ち点マイナスで終局" },
  { id: "abortiveDraws", label: "途中流局", description: "九種九牌などの途中流局" },
  { id: "sanmaKitaNuki", label: "北抜き", description: "北を抜きドラとして扱う", sanmaOnly: true },
  { id: "openRiichi", label: "オープン立直", description: "手牌を公開して2翻の立直を宣言できる", detailedOnly: true },
  { id: "openRiichiYakuman", label: "オープン立直への放銃を役満払い", description: "未立直者の放銃を役満払いとする", detailedOnly: true },
  { id: "kuikaeEnabled", label: "食い替え", description: "鳴いた直後に同じ牌筋を捨てることを許可", detailedOnly: true },
  { id: "localYakuEnabled", label: "ローカル役", description: "人和などのローカル役を有効にする", detailedOnly: true },
  { id: "timeLimitEnabled", label: "打牌・鳴きの時間制限", description: "時間切れで自動打牌・見送り" },
];
