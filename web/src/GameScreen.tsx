import { useEffect, useRef, useState } from "react";
import TileFace, { type Suit, type TileData } from "./TileFace";
import "./game.css";

const tile = (suit: Suit, value: string, label: string): TileData => ({
  suit,
  value,
  label,
});

const hand: TileData[] = [
  tile("man", "一", "一萬"), tile("man", "二", "二萬"),
  tile("man", "三", "三萬"), tile("man", "五", "五萬"),
  tile("man", "六", "六萬"), tile("man", "七", "七萬"),
  tile("pin", "2", "二筒"), tile("pin", "3", "三筒"),
  tile("pin", "4", "四筒"), tile("sou", "6", "六索"),
  tile("sou", "7", "七索"), tile("sou", "8", "八索"),
  tile("honor", "南", "南"), tile("honor", "南", "南"),
];

const discards: Record<"top" | "left" | "right" | "bottom", TileData[]> = {
  top: [tile("honor", "北", "北"), tile("man", "九", "九萬"), tile("pin", "1", "一筒")],
  left: [tile("honor", "西", "西"), tile("sou", "1", "一索"), tile("man", "一", "一萬")],
  right: [tile("honor", "白", "白"), tile("pin", "9", "九筒"), tile("sou", "9", "九索")],
  bottom: [tile("honor", "北", "北"), tile("man", "九", "九萬"), tile("pin", "8", "八筒")],
};

const players = [
  { wind: "東", name: "あなた", points: "25,000", position: "bottom", dealer: true },
  { wind: "南", name: "PLAYER 02", points: "25,000", position: "right" },
  { wind: "西", name: "PLAYER 03", points: "25,000", position: "top" },
  { wind: "北", name: "PLAYER 04", points: "25,000", position: "left" },
] as const;

function Discards({ tiles, position }: { tiles: TileData[]; position: string }) {
  return (
    <div className={`discard-row discard-${position}`} aria-label={`${position === "bottom" ? "あなた" : position === "top" ? "対面" : position === "left" ? "左のプレイヤー" : "右のプレイヤー"}の捨て牌`}>
      {tiles.map((current, index) => (
        <span className="game-tile discard-tile" key={index} role="img" aria-label={current.label}>
          <TileFace tile={current} />
        </span>
      ))}
    </div>
  );
}

function Player({ player }: { player: (typeof players)[number] }) {
  return (
    <div className={`board-player player-${player.position}`}>
      <span className="player-wind">{player.wind}</span>
      <span className="player-info">
        <span className="player-name">{player.name}{"dealer" in player && player.dealer && <span className="dealer-tag">親</span>}</span>
        <strong>{player.points}</strong>
      </span>
    </div>
  );
}

export default function GameScreen({ onBack }: { onBack: () => void }) {
  const [selectedTile, setSelectedTile] = useState<number | null>(null);
  const [showResult, setShowResult] = useState(false);
  const resultDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = resultDialog.current;
    if (!dialog) return;
    if (showResult && !dialog.open) dialog.showModal();
    if (!showResult && dialog.open) dialog.close();
  }, [showResult]);

  return (
    <main className="game-page">
      <header className="game-header">
        <button className="back-button" onClick={onBack}><span aria-hidden="true">←</span> 卓設定に戻る</button>
        <div className="game-brand"><span>雀</span> SHIGERS MAHJONG</div>
        <div className="preview-badge"><span /> プレビュー</div>
      </header>

      <div className="game-layout">
        <section className="game-main" aria-labelledby="game-title">
          <div className="game-heading">
            <div>
              <p className="eyebrow"><span /> THE TABLE</p>
              <h1 id="game-title">対局画面 <span>四人麻雀</span></h1>
            </div>
            <p className="game-heading-note">SAMPLE TABLE <span> / </span> 01</p>
          </div>

          <div className="mahjong-board" aria-label="四人麻雀のサンプル卓">
            <div className="board-inset" aria-hidden="true" />
            {players.map((player) => <Player key={player.wind} player={player} />)}
            <div className="hidden-hand hidden-top" aria-label="対面の手牌は非公開">
              {Array.from({ length: 13 }, (_, index) => <span key={index} />)}
            </div>
            <div className="hidden-hand hidden-left" aria-label="左のプレイヤーの手牌は非公開">
              {Array.from({ length: 13 }, (_, index) => <span key={index} />)}
            </div>
            <div className="hidden-hand hidden-right" aria-label="右のプレイヤーの手牌は非公開">
              {Array.from({ length: 13 }, (_, index) => <span key={index} />)}
            </div>
            {(["top", "left", "right", "bottom"] as const).map((position) => (
              <Discards key={position} position={position} tiles={discards[position]} />
            ))}

            <div className="round-center">
              <span className="center-label">ROUND</span>
              <strong>東一局</strong>
              <span className="center-line" />
              <span>残り <b>57</b> 牌</span>
              <div className="center-counters"><span>本場 <b>0</b></span><span>供託 <b>0</b></span></div>
            </div>
            <div className="own-hand" aria-label="あなたの手牌">
              {hand.map((current, index) => (
                <button
                  type="button"
                  className={`game-tile hand-tile ${index === 13 ? "drawn-tile" : ""} ${selectedTile === index ? "tile-selected" : ""}`}
                  key={index}
                  aria-label={`${current.label}${index === 13 ? "（ツモ牌）" : ""}`}
                  aria-pressed={selectedTile === index}
                  onClick={() => setSelectedTile(selectedTile === index ? null : index)}
                >
                  <TileFace tile={current} />
                </button>
              ))}
            </div>
          </div>
          <div className="board-caption">
            <span><i /> SAMPLE GAME</span>
            <span>牌を選択して表示を確認できます</span>
          </div>
        </section>

        <aside className="game-sidebar" aria-label="対局情報">
          <div className="sidebar-heading">
            <p className="eyebrow">TABLE INFORMATION</p>
            <h2>卓の情報</h2>
          </div>
          <div className="info-block">
            <div className="info-title"><span>局情報</span><span>ROUND 01</span></div>
            <div className="info-round"><strong>東一局</strong><span>0本場</span></div>
            <div className="info-detail"><span>ドラ表示牌</span><span className="game-tile indicator-tile" role="img" aria-label="三萬"><TileFace tile={tile("man", "三", "三萬")} /></span></div>
            <div className="info-detail"><span>供託</span><strong>0 点</strong></div>
          </div>
          <div className="info-block score-block">
            <div className="info-title"><span>持ち点</span><span>POINTS</span></div>
            {players.map((player) => (
              <div className={`score-row ${player.position === "bottom" ? "score-you" : ""}`} key={player.wind}>
                <span className="score-wind">{player.wind}</span><span>{player.name}</span><strong>{player.points}</strong>
              </div>
            ))}
          </div>
          <div className="info-block action-block">
            <div className="info-title"><span>アクション</span><span>ACTIONS</span></div>
            <div className="action-buttons">
              {["リーチ", "ポン", "チー", "カン", "ロン", "ツモ"].map((action) => (
                <button disabled key={action}>{action}</button>
              ))}
            </div>
          </div>
          <div className="result-preview-entry">
            <button type="button" data-sound="result" onClick={() => setShowResult(true)}>
              <span>和了結果のサンプルを見る</span><span aria-hidden="true">→</span>
            </button>
          </div>
          <p className="preview-notice"><strong>画面プレビュー</strong><br />表示はサンプルです。選択中の卓設定は反映されません。対局・オンライン接続は準備中です。</p>
        </aside>
      </div>

      <dialog
        className="result-dialog"
        ref={resultDialog}
        aria-labelledby="result-title"
        aria-describedby="result-notice"
        onCancel={(event) => {
          event.preventDefault();
          setShowResult(false);
        }}
      >
        <div className="result-header">
          <div><p className="result-eyebrow">HAND RESULT <span> / </span> SAMPLE</p><p className="result-round">東一局 <span>·</span> 0本場</p></div>
          <button type="button" className="result-close" onClick={() => setShowResult(false)} aria-label="和了結果を閉じる">×</button>
        </div>

        <div className="result-hero">
          <div>
            <p className="result-outcome">自摸和了 <span>TSUMO</span></p>
            <h2 id="result-title">和了結果</h2>
            <p className="result-winner"><span>東</span> あなた <b>親</b></p>
          </div>
          <div className="result-total"><span>獲得点数</span><strong>+1,500 <small>点</small></strong><span>500点 オール</span></div>
        </div>

        <section className="result-hand-section" aria-labelledby="result-hand-title">
          <div className="result-section-title"><h3 id="result-hand-title">和了形</h3><span>WINNING HAND</span></div>
          <div className="result-hand-scroll">
            <div className="result-hand" aria-label="和了した手牌">
              {hand.map((current, index) => (
                <span
                  className={`game-tile result-tile ${index === 13 ? "result-winning-tile" : ""}`}
                  key={index}
                  role="img"
                  aria-label={`${current.label}${index === 13 ? "（ツモ牌）" : ""}`}
                >
                  <TileFace tile={current} />
                </span>
              ))}
            </div>
          </div>
          <div className="result-indicator">
            <span>ドラ表示牌</span>
            <span className="game-tile result-indicator-tile" role="img" aria-label="三萬">
              <TileFace tile={tile("man", "三", "三萬")} />
            </span>
          </div>
        </section>

        <div className="result-details">
          <section className="result-detail-section" aria-labelledby="result-yaku-title">
            <div className="result-section-title"><h3 id="result-yaku-title">役・点数</h3><span>SCORING</span></div>
            <div className="result-yaku"><span>門前清自摸和</span><strong>1翻</strong></div>
            <div className="result-yaku"><span>ドラ</span><strong>0翻</strong></div>
            <div className="result-fu"><span>合計</span><strong>1翻 <i> / </i> 30符</strong></div>
          </section>
          <section className="result-detail-section" aria-labelledby="result-points-title">
            <div className="result-section-title"><h3 id="result-points-title">点数移動</h3><span>POINTS</span></div>
            {players.map((player) => (
              <div className="result-score" key={player.wind}>
                <span className="result-score-player"><b>{player.wind}</b> {player.name}</span>
                <span className={player.position === "bottom" ? "result-positive" : "result-negative"}>{player.position === "bottom" ? "+1,500" : "−500"}</span>
                <strong>{player.position === "bottom" ? "26,500" : "24,500"}</strong>
              </div>
            ))}
          </section>
        </div>

        <div className="result-footer">
          <p id="result-notice">サンプル表示です。実際の和了判定・点数計算には接続されていません。</p>
          <button type="button" onClick={() => setShowResult(false)}>卓に戻る <span aria-hidden="true">→</span></button>
        </div>
      </dialog>
    </main>
  );
}
