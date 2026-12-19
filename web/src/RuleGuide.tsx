import { useEffect, useRef, useState } from "react";
import { TABLE_SETTING_DEFS, type TableSettings } from "./tableSettings";
import { selectableModes, type ModeId } from "./modes";

const SETTING_DETAILS: Record<keyof TableSettings, { title: string; text: string }> = {
  matchLength: {
    title: "対局形式",
    text: "東風戦は東1局から東4局まで、半荘戦は東1局から南4局まで進みます。三人卓ではラウンド数が変わる場合があります。",
  },
  startingPoints: {
    title: "持ち点",
    text: "対局開始時の持ち点です。10,000点以上100,000点以下を1,000点単位で設定できます。",
  },
  umaTop: {
    title: "ウマ（1位）",
    text: "最終順位の1位に加算または減算するウマです。",
  },
  umaSecond: {
    title: "ウマ（2位）",
    text: "最終順位の2位に加算または減算するウマです。",
  },
  umaThird: {
    title: "ウマ（3位）",
    text: "最終順位の3位に加算または減算するウマです。",
  },
  umaFourth: {
    title: "ウマ（4位）",
    text: "最終順位の4位に加算または減算するウマです。",
  },
  oka: {
    title: "オカ",
    text: "開始持ち点を基準にして順位精算へ加算する持ち点基準です。",
  },
  yakitoriEnabled: {
    title: "焼き鳥",
    text: "半荘終了まで和了を1回も作れなかった人へ罰符を加算します。",
  },
  yakitoriPenalty: {
    title: "焼き鳥罰符",
    text: "焼き鳥に指定されたとき支払う罰符です。",
  },
  simultaneousWin: {
    title: "ダブロン・頭ハネ",
    text: "複数の和了者がある場合、ダブロン・トリロンを認めるか、捨て牌に最も近い席を頭ハネするかを選べます。",
  },
  redFives: {
    title: "赤ドラ",
    text: "5萬・5筒・5索から各1枚を赤牌に置き換えます。三人麻雀では赤五筒・赤五索を採用します。",
  },
  openTanyao: {
    title: "喰いタン",
    text: "鳴いて完成した手のタンヤオを有効にします。鳴きなしのタンヤオは常に役として数えます。",
  },
  atozuke: {
    title: "後付け",
    text: "和了時に役を後から付けられるかを設定します。鳴きや待ちを見て役を成立させる通常の麻雀で有効です。",
  },
  ippatsuUradora: {
    title: "一発・裏ドラ",
    text: "リーチ後の一発成立を認め、裏ドラ表示牌を和了時に公開します。漢気麻雀では裏ドラを数えません。",
  },
  bust: {
    title: "トビ終了",
    text: "精算後に持ち点がマイナスになった参加者を出した時点で対局を終了します。",
  },
  abortiveDraws: {
    title: "途中流局",
    text: "九種九牌・四風連打・四家立直・四開槓などの途中流局を有効にします。初期設定では有効です。",
  },
  sanmaKitaNuki: {
    title: "北抜き",
    text: "三人麻雀でツモった北を抜き、北抜きの数をドラ相当として加算します。リーチ後はツモった北のみ抜けます。",
  },
  openRiichi: {
    title: "オープン立直",
    text: "通常のリーチの代わりに、手牌を公開して2翻のリーチを宣言します。公開したために和了できない場合があります。",
  },
  openRiichiYakuman: {
    title: "オープン立直への放銃を役満払い",
    text: "オープン立直に対して未立直者がロンした場合の処理を役満払いにします。",
  },
  kuikaeEnabled: {
    title: "食い替え",
    text: "鳴いた直後に、鳴きの牌筋や同じ種類の牌を捨てられるルールを有効にします。",
  },
  localYakuEnabled: {
    title: "ローカル役",
    text: "人和などのローカル役を有効にします。卓内で採用内容を確認してください。",
  },
  sanmaTsumoLoss: {
    title: "三麻のツモ損",
    text: "三人麻雀で子のツモ和了時、親以外の支払いを調整するツモ損ルールを有効にします。",
  },
  dealerTenpaiRepeat: {
    title: "親テンパイ連荘",
    text: "流局時に親がテンパイなら親を交代せず、次の局も親を続けます。",
  },
  agariYame: {
    title: "オーラス親トップ時の和了止め",
    text: "オーラスで親が和了し、その時点でトップなら対局を終了します。",
  },
  timeLimitEnabled: {
    title: "打牌・鳴きの時間制限",
    text: "打牌や鳴きの選択に制限時間を設けます。時間切れ時は自動打牌または鳴きの見送りになります。",
  },
  timeLimitSeconds: {
    title: "制限時間",
    text: "打牌・鳴きごとの制限時間です。1秒から300秒までの整数で設定できます。",
  },
  playerChat: {
    title: "プレイヤーのチャット",
    text: "対局中のプレイヤーがチャットを閲覧・発言できる範囲を設定します。",
  },
  spectatorChat: {
    title: "観客のチャット",
    text: "対局中の観客がチャットを閲覧・発言できる範囲を設定します。",
  },
};

export default function RuleGuide({ mode, isSanma, settings, onToggle, onUpdate }: {
  mode: ModeId;
  isSanma: boolean;
  settings: TableSettings;
  onToggle: (id: import("./tableSettings").BooleanSettingKey) => void;
  onUpdate: <K extends keyof TableSettings>(id: K, value: TableSettings[K]) => void;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const modeInfo = selectableModes.find((item) => item.id === mode);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  const displayedSettings = TABLE_SETTING_DEFS.filter((setting) => setting.detailedOnly && (!setting.sanmaOnly || isSanma));

  return (
    <>
      <button
        type="button"
        className="rule-guide-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        詳細ルールを見る
      </button>
      <dialog
        ref={dialog}
        className="rule-guide-dialog"
        aria-labelledby="rule-guide-title"
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === dialog.current) setOpen(false);
        }}
      >
        <div className="rule-guide-header">
          <div>
            <p className="eyebrow">RULE GUIDE</p>
            <h2 id="rule-guide-title">卓設定の詳細</h2>
          </div>
          <button type="button" className="rule-guide-close" aria-label="詳細ルールを閉じる" onClick={() => setOpen(false)}>×</button>
        </div>

        <div className="rule-guide-selected">
          <span>選択中のモード</span>
          <strong>{modeInfo?.title ?? "通常麻雀"}</strong>
        </div>

        <section className="rule-guide-section" aria-labelledby="rule-guide-progress-title">
          <h3 id="rule-guide-progress-title">対局進行</h3>
          <div className="rule-guide-grid">
            <article className="rule-guide-card rule-guide-setting-card">
              <label>
                <span className="rule-guide-setting-heading">
                  <h4>{SETTING_DETAILS.simultaneousWin.title}</h4>
                </span>
                <select
                  value={settings.simultaneousWin}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "double" || value === "head") onUpdate("simultaneousWin", value);
                  }}
                >
                  <option value="double">ダブロン・トリロン</option>
                  <option value="head">頭ハネ</option>
                </select>
                <p>{SETTING_DETAILS.simultaneousWin.text}</p>
              </label>
            </article>
            <article className="rule-guide-card rule-guide-setting-card">
              <label>
                <span className="rule-guide-setting-heading">
                  <h4>{SETTING_DETAILS.dealerTenpaiRepeat.title}</h4>
                  <input type="checkbox" checked={settings.dealerTenpaiRepeat} onChange={() => onToggle("dealerTenpaiRepeat")} />
                </span>
                <p>{SETTING_DETAILS.dealerTenpaiRepeat.text}</p>
              </label>
            </article>
            <article className="rule-guide-card rule-guide-setting-card">
              <label>
                <span className="rule-guide-setting-heading">
                  <h4>{SETTING_DETAILS.agariYame.title}</h4>
                  <input type="checkbox" checked={settings.agariYame} onChange={() => onToggle("agariYame")} />
                </span>
                <p>{SETTING_DETAILS.agariYame.text}</p>
              </label>
            </article>
          </div>
        </section>

        <section className="rule-guide-section" aria-labelledby="rule-guide-settings-title">
          <h3 id="rule-guide-settings-title">卓ルール</h3>
          <div className="rule-guide-grid">
            {displayedSettings.map((setting) => (
              <article className={`rule-guide-card rule-guide-setting-card ${setting.id === "openRiichiYakuman" && !settings.openRiichi ? "disabled" : ""}`} key={setting.id}>
                <label>
                  <span className="rule-guide-setting-heading">
                    <h4>{setting.label}</h4>
                    <input
                      type="checkbox"
                      checked={settings[setting.id]}
                      disabled={setting.id === "openRiichiYakuman" && !settings.openRiichi}
                      onChange={() => onToggle(setting.id)}
                    />
                  </span>
                  <p>{SETTING_DETAILS[setting.id].text}</p>
                </label>
              </article>
            ))}
          </div>
        </section>

        <p className="rule-guide-note">詳細な役・流局・点数計算は、ルール文書に記載されています。</p>
      </dialog>
    </>
  );
}
