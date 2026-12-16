export interface TableSettingDef {
  id: keyof TableSettings;
  label: string;
  description: string;
  sanmaOnly?: boolean;
}

export interface TableSettings {
  redFives: boolean;
  openTanyao: boolean;
  atozuke: boolean;
  ippatsuUradora: boolean;
  bust: boolean;
  abortiveDraws: boolean;
  sanmaKitaNuki: boolean;
  openRiichi: boolean;
  openRiichiYakuman: boolean;
}

// 途中流局は選択できるよう初期設定で有効にする。
export const M_LEAGUE_DEFAULTS: TableSettings = {
  redFives: true,
  openTanyao: true,
  atozuke: true,
  ippatsuUradora: true,
  bust: false,
  abortiveDraws: true,
  sanmaKitaNuki: true,
  openRiichi: false,
  openRiichiYakuman: false,
};

export const TABLE_SETTING_DEFS: TableSettingDef[] = [
  { id: "redFives", label: "赤ドラ", description: "5萬・5筒・5索 各1枚" },
  { id: "openTanyao", label: "喰いタン", description: "鳴いた断么九を認める" },
  { id: "atozuke", label: "後付け", description: "役の後付けを認める" },
  { id: "ippatsuUradora", label: "一発・裏ドラ", description: "一発と裏ドラを採用" },
  { id: "bust", label: "トビ終了", description: "持ち点マイナスで終局" },
  { id: "abortiveDraws", label: "途中流局", description: "九種九牌などの途中流局" },
  { id: "sanmaKitaNuki", label: "北抜き", description: "北を抜きドラとして扱う", sanmaOnly: true },
  { id: "openRiichi", label: "オープン立直", description: "手牌を公開して2翻の立直を宣言できる" },
  { id: "openRiichiYakuman", label: "オープン立直への放銃を役満払い", description: "未立直者の放銃を役満払いとする" },
];
