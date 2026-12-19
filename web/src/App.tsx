import { useEffect, useState } from "react";
import GameScreen from "./GameScreen";
import WaitingScreen from "./WaitingScreen";
import ComboScreen from "./ComboScreen";
import StackScreen from "./StackScreen";
import TileFace from "./TileFace";
import { modeForCapacity, selectableModes, type ModeId } from "./modes";
import { debugPlayerNumber, useLobby } from "./useLobby";
import { playSounds } from "./sounds";
import { startBgm, type BgmScene } from "./bgm";
import AudioSettings from "./AudioSettings";
import ChatPanel from "./ChatPanel";
import PublicRoomItem from "./PublicRoomItem";
import RuleGuide from "./RuleGuide";
import { useBrowserDevice } from "./device";
import { ROOM_PASSWORD_MAX_LENGTH } from "./privateRoom";
import {
  M_LEAGUE_DEFAULTS,
  TABLE_SETTING_DEFS,
  CHAT_PERMISSION_LABELS,
  isChatPermission,
  type BooleanSettingKey,
  type TableSettings,
} from "./tableSettings";

const PLAYER_NAME_KEY = "marimo-player-name";
const ROOM_NAME_KEY = "marimo-room-name";

function App() {
  const device = useBrowserDevice();
  const debugPlayer = debugPlayerNumber(typeof window === "undefined" ? "" : window.name);
  const playerNameKey = debugPlayer ? `${PLAYER_NAME_KEY}-debug-${debugPlayer}` : PLAYER_NAME_KEY;
  const defaultPlayerName = debugPlayer ? `player${debugPlayer}` : "";
  const [selectedMode, setSelectedMode] = useState<ModeId>("four");
  const [selectedCapacity, setSelectedCapacity] = useState(4);
  const [settings, setSettings] = useState<TableSettings>(M_LEAGUE_DEFAULTS);
  const [timeLimitInput, setTimeLimitInput] = useState(String(M_LEAGUE_DEFAULTS.timeLimitSeconds));
  const [roomVisibility, setRoomVisibility] = useState<"public" | "private">("public");
  const [roomPassword, setRoomPassword] = useState("");
  const [playerPasswordRequired, setPlayerPasswordRequired] = useState(true);
  const [spectatorPasswordRequired, setSpectatorPasswordRequired] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [joinRole, setJoinRole] = useState<"player" | "spectator">("player");
  const [showGamePreview, setShowGamePreview] = useState(false);
  const [savedNames] = useState(() => {
    try {
      return {
        playerName: localStorage.getItem(playerNameKey) ?? defaultPlayerName,
        roomName: localStorage.getItem(ROOM_NAME_KEY) ?? "",
        error: "",
      };
    } catch (error) {
      console.error("保存された名前を読み込めませんでした。", error);
      return { playerName: defaultPlayerName, roomName: "", error: "保存された名前を読み込めませんでした。ブラウザーの保存設定を確認してください。" };
    }
  });
  const [playerName, setPlayerName] = useState(savedNames.playerName);
  const [roomName, setRoomName] = useState(savedNames.roomName);
  const [storageError, setStorageError] = useState(savedNames.error);
  const lobby = useLobby();
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!(event.target instanceof Element) || !document.getElementById("root")?.contains(event.target)) return;
      const button = event.target.closest("button");
      if (!button || button.disabled || button.dataset.sound === "none") return;
      playSounds(button.dataset.sound === "result" ? "result" : "switch");
    }

    function onChange(event: Event) {
      const target = event.target;
      if (!(target instanceof Element) || !document.getElementById("root")?.contains(target)) return;
      if ((target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type === "checkbox")) && !target.disabled) {
        playSounds("switch");
      }
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
    };
  }, []);
  const activeMode = selectableModes.find((mode) => mode.id === selectedMode)!;
  const timeLimitSeconds = Number(timeLimitInput);
  const validTimeLimit = timeLimitInput.trim() !== "" && Number.isInteger(timeLimitSeconds) && timeLimitSeconds >= 1 && timeLimitSeconds <= 300;
  const validStartingPoints = Number.isInteger(settings.startingPoints) && settings.startingPoints >= 10000 &&
    settings.startingPoints <= 100000 && settings.startingPoints % 1000 === 0;
  const passwordRequired = roomVisibility === "private" || playerPasswordRequired || spectatorPasswordRequired;
  const capacity = activeMode.capacities.length === 1 ? activeMode.capacities[0] : selectedCapacity;
  const isSanma = (selectedMode === "four" || selectedMode === "honki" || selectedMode === "stack" || selectedMode === "raise" || selectedMode === "open") && capacity === 3;
  const roundSeatCount = selectedMode === "combo" ? 4 : capacity;
  const currentRoom = lobby.rooms.find((room) => room.players.some((player) => player.id === lobby.player?.id) || room.spectators.some((spectator) => spectator.id === lobby.player?.id));
  const bgmScene: BgmScene = showGamePreview || (currentRoom && lobby.player && (lobby.game || lobby.stack)) ? "game" :
    currentRoom && lobby.player ? "waiting" : "opening";

  useEffect(() => startBgm(bgmScene), [bgmScene]);

  useEffect(() => {
    if (currentRoom) {
      setRoomPassword("");
      setJoinPassword("");
      setInviteCode("");
    }
  }, [currentRoom?.id]);

  const toggleSetting = (id: BooleanSettingKey) =>
    setSettings((current) => {
      const next = { ...current, [id]: !current[id] };
      if (id === "openRiichi" && !next.openRiichi) next.openRiichiYakuman = false;
      return next;
    });

  function saveName(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
      setStorageError("");
    } catch (error) {
      console.error("名前を保存できませんでした。", error);
      setStorageError("名前を保存できませんでした。ブラウザーの保存設定を確認してください。");
    }
  }

  if (showGamePreview) {
    return <><GameScreen onBack={() => setShowGamePreview(false)} /><AudioSettings /></>;
  }
  if (currentRoom && lobby.player && lobby.game) {
    return <><ComboScreen room={currentRoom} player={lobby.player} game={lobby.game} connected={lobby.connected} error={lobby.error} isMobile={device.kind === "mobile"} onSpectatorPerspective={lobby.setSpectatorPerspective} onDiscard={lobby.discard} onCall={lobby.call} onKan={lobby.kan} onKita={lobby.kita} onTsumo={lobby.tsumo} onAbortNineTerminals={lobby.abortNineTerminals} onRevealOpenTile={lobby.revealOpenTile} onLeave={lobby.leave} onEnd={lobby.end} onContinueHonki={lobby.continueHonki} onNextHand={lobby.nextHand} /><ChatPanel key={currentRoom.id} chat={lobby.chat?.roomId === currentRoom.id ? lobby.chat : null} permission={currentRoom.spectators.some((spectator) => spectator.id === lobby.player?.id) ? currentRoom.settings.spectatorChat : currentRoom.settings.playerChat} connected={lobby.connected} onSend={lobby.sendChat} /><AudioSettings /></>;
  }
  if (currentRoom && lobby.player && lobby.stack) {
    return <><StackScreen room={currentRoom} player={lobby.player} stack={lobby.stack} connected={lobby.connected} error={lobby.error} onSpectatorPerspective={lobby.setSpectatorPerspective} onSwap={lobby.stackSwap} onConfirm={lobby.stackConfirm} onTick={lobby.stackTick} onLeave={lobby.leave} onEnd={lobby.end} /><ChatPanel key={currentRoom.id} chat={lobby.chat?.roomId === currentRoom.id ? lobby.chat : null} permission={currentRoom.spectators.some((spectator) => spectator.id === lobby.player?.id) ? currentRoom.settings.spectatorChat : currentRoom.settings.playerChat} connected={lobby.connected} onSend={lobby.sendChat} /><AudioSettings /></>;
  }
  if (currentRoom && lobby.player) {
    return <><WaitingScreen room={currentRoom} player={lobby.player} error={lobby.error} onBack={lobby.leave} onStart={lobby.start} onAddBot={lobby.addBot} onRemoveBot={lobby.removeBot} /><AudioSettings /></>;
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Marimo麻雀 home">
          <span className="brand-mark">雀</span>
          <span>MARIMO<span className="brand-light">麻雀</span></span>
        </a>
        <div className="topbar-right">
          <span className="status-dot" />
          <span>ONLINE TABLES</span>
          <span className="device-indicator" aria-label={`ブラウザー判定: ${device.kind}`}>
            {device.kind === "mobile" ? "スマートフォン" : device.kind === "tablet" ? "タブレット" : "PC"}
          </span>
          <span className="topbar-count">{lobby.player ? `${lobby.rooms.length} ROOMS` : "未接続"}</span>
        </div>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow"><span /> THE TABLE IS YOURS</p>
          <h1>一局に、<br /><em>すべてを。</em></h1>
          <p className="hero-description">
            Mリーグルール準拠の三麻・四麻から、常識を覆す4つの特殊ルールまで。
            自分だけの卓を選んで、勝負を始めよう。
          </p>
          <div className="hero-meta">
            <span><b>{String(selectableModes.length).padStart(2, "0")}</b> GAME MODES</span>
            <i />
            <span>M-LEAGUE RULESET</span>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="halo halo-one" />
          <div className="halo halo-two" />
          <div className="hero-tile tile-back"><TileFace tile={{ suit: "honor", value: "白", label: "白" }} /></div>
          <div className="hero-tile tile-mid"><TileFace tile={{ suit: "honor", value: "發", label: "發" }} /></div>
          <div className="hero-tile tile-front"><TileFace tile={{ suit: "honor", value: "中", label: "中" }} /></div>
          <div className="hero-caption">牌を選ぶ。<br />流れをつかむ。</div>
          <span className="art-index">東一局 — 01</span>
        </div>
      </section>

      <section className="lobby-section" aria-labelledby="lobby-title">
        <div className="section-heading">
          <div><p className="eyebrow">LOBBY</p><h2 id="lobby-title">対局ロビー</h2></div>
        </div>
        {lobby.error && <p className="lobby-error" role="alert">{lobby.error}</p>}
        {storageError && <p className="lobby-error" role="alert">{storageError}</p>}
        {!lobby.player ? (
          <form className="lobby-form" onSubmit={(event) => { event.preventDefault(); lobby.connect(playerName); }}>
            <label>プレイヤー名
              <input value={playerName} onChange={(event) => { setPlayerName(event.target.value); saveName(playerNameKey, event.target.value); }} maxLength={30} required placeholder="名前を入力" />
            </label>
            <button className="create-button" disabled={lobby.connecting || !playerName.trim()}>{lobby.connecting ? "接続中..." : "ロビーに参加"}</button>
            <p>プレイヤー名とルーム名はこのブラウザーに保存されます。接続し直すと新しい番号が発行されます。</p>
          </form>
        ) : (
          <>
            <p className="lobby-identity">参加中: <strong>{lobby.player.name}</strong> <span>番号: {lobby.player.id}</span></p>
            <h3>ルーム一覧</h3>
            {lobby.rooms.length === 0 ? <p className="lobby-empty">募集中のルームはありません。卓設定を選んで作成できます。</p> : (
              <ul className="lobby-rooms">
                {lobby.rooms.map((room) => (
                  <PublicRoomItem key={room.id} room={room} onJoin={lobby.join} />
                ))}
              </ul>
            )}
            <h3>プライベートルームに参加</h3>
            <form className="lobby-form" onSubmit={(event) => {
              event.preventDefault();
              lobby.joinPrivate(inviteCode, joinPassword, joinRole);
            }}>
              <label>参加コード
                <input value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} maxLength={20} autoComplete="off" required />
              </label>
              <label>パスワード
                <input type="password" value={joinPassword} onChange={(event) => setJoinPassword(event.target.value)} maxLength={ROOM_PASSWORD_MAX_LENGTH} autoComplete="off" required={joinRole === "player"} />
              </label>
              <label>参加方法
                <select value={joinRole} onChange={(event) => setJoinRole(event.target.value === "spectator" ? "spectator" : "player")}>
                  <option value="player">プレイヤー</option>
                  <option value="spectator">観客</option>
                </select>
              </label>
              <button className="create-button" type="submit" disabled={!inviteCode.trim() || (joinRole === "player" && !joinPassword.trim())}>参加する</button>
              <p>観客はルーム設定によってパスワードが不要です。</p>
            </form>
          </>
        )}
      </section>

      <section className="mode-section" aria-labelledby="mode-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">CHOOSE YOUR TABLE</p>
            <h2 id="mode-title">対戦モードを選ぶ</h2>
          </div>
          <p className="section-note">ALL MODES · M-LEAGUE RULES</p>
        </div>
        <div className="mode-grid">
          {selectableModes.map((mode, index) => (
            <button
              className={`mode-card ${selectedMode === mode.id ? "selected" : ""}`}
              key={mode.id}
              onClick={() => setSelectedMode(mode.id)}
              aria-pressed={selectedMode === mode.id}
            >
              <span className="mode-number">{String(index + 1).padStart(2, "0")}</span>
              <span className="mode-icon" aria-hidden="true">{mode.icon}</span>
              <span className="mode-title">{mode.title}</span>
              <span className="mode-description">{mode.description}</span>
              <span className="mode-footer">
                <span>{mode.players}</span>
                <span className="arrow">↗</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section" aria-labelledby="settings-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">TABLE SETTINGS</p>
            <h2 id="settings-title">卓設定</h2>
          </div>
          <div className="settings-heading-actions">
            <p className="section-note">途中流局は初期設定で有効</p>
            <RuleGuide
              mode={selectedMode}
              isSanma={isSanma}
              settings={settings}
              onToggle={toggleSetting}
              onUpdate={(key, value) => setSettings((current) => ({ ...current, [key]: value }))}
            />
          </div>
        </div>
        <div className="settings-grid">
          {TABLE_SETTING_DEFS.filter(
            (def) => !def.detailedOnly && (!def.sanmaOnly || isSanma),
          ).map((def) => (
            <label className="setting-row" key={def.id}>
              <input
                type="checkbox"
                checked={settings[def.id]}
                onChange={() => toggleSetting(def.id)}
              />
              <span className="setting-text">
                <span className="setting-label">{def.label}</span>
                <span className="setting-description">{def.description}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="match-settings" aria-label="対局形式と詳細ルール">
          <label>対局形式
            <select value={settings.matchLength} onChange={(event) => {
              const matchLength = event.target.value;
              if (matchLength === "east" || matchLength === "half") setSettings((current) => ({ ...current, matchLength }));
            }}>
              <option value="east">東風戦（東1局〜東{roundSeatCount}局）</option>
              <option value="half">半荘戦（東1局〜南{roundSeatCount}局）</option>
            </select>
          </label>
          <label>持ち点
            <input type="number" min="10000" max="100000" step="1000" value={settings.startingPoints}
              onChange={(event) => setSettings((current) => ({ ...current, startingPoints: Number(event.target.value) }))} />
          </label>
          <label>ウマ（1位 / 2位）
            <span className="uma-inputs">
              <input type="number" step="1" value={settings.umaTop} aria-label="1位のウマ"
                onChange={(event) => setSettings((current) => ({ ...current, umaTop: Number(event.target.value) }))} />
              <input type="number" step="1" value={settings.umaSecond} aria-label="2位のウマ"
                onChange={(event) => setSettings((current) => ({ ...current, umaSecond: Number(event.target.value) }))} />
            </span>
          </label>
          <label>ウマ（3位 / 4位）
            <span className="uma-inputs">
              <input type="number" step="1" value={settings.umaThird} aria-label="3位のウマ"
                onChange={(event) => setSettings((current) => ({ ...current, umaThird: Number(event.target.value) }))} />
              <input type="number" step="1" value={settings.umaFourth} aria-label="4位のウマ"
                onChange={(event) => setSettings((current) => ({ ...current, umaFourth: Number(event.target.value) }))} />
            </span>
          </label>
          <label>オカ（持ち点基準）
            <input type="number" min="0" max="100000" step="1000" value={settings.oka}
              onChange={(event) => setSettings((current) => ({ ...current, oka: Number(event.target.value) }))} />
          </label>
          <label className="match-setting-check">
            <input type="checkbox" checked={settings.yakitoriEnabled}
              onChange={() => toggleSetting("yakitoriEnabled")} />
            焼き鳥あり
          </label>
          {settings.yakitoriEnabled && <label>焼き鳥罰符
            <input type="number" min="0" max="10000" step="100" value={settings.yakitoriPenalty}
              onChange={(event) => setSettings((current) => ({ ...current, yakitoriPenalty: Number(event.target.value) }))} />
          </label>}
          <label>和了が複数ある場合
            <select value={settings.simultaneousWin} onChange={(event) => {
              const value = event.target.value;
              if (value === "double" || value === "head") setSettings((current) => ({ ...current, simultaneousWin: value }));
            }}>
              <option value="double">ダブロン・トリロン</option>
              <option value="head">頭ハネ</option>
            </select>
          </label>
          {!validStartingPoints && <span role="alert">持ち点は10,000〜100,000の1,000点単位で入力してください。</span>}
          {isSanma && <label className="match-setting-check">
            <input type="checkbox" checked={settings.sanmaTsumoLoss} onChange={() => toggleSetting("sanmaTsumoLoss")} />
            三麻のツモ損あり
          </label>}
          <label className="match-setting-check">
            <input type="checkbox" checked={settings.dealerTenpaiRepeat} onChange={() => toggleSetting("dealerTenpaiRepeat")} />
            流局時に親テンパイなら連荘
          </label>
          <label className="match-setting-check">
            <input type="checkbox" checked={settings.agariYame} onChange={() => toggleSetting("agariYame")} />
            オーラス親トップ時に和了止め
          </label>
        </div>
        {settings.timeLimitEnabled && (
          <label className="time-limit-setting">
            制限時間（1〜300秒）
            <input
              type="number" min="1" max="300" step="1"
              value={timeLimitInput}
              onChange={(event) => setTimeLimitInput(event.target.value)}
            />
            {!validTimeLimit && <span role="alert">1〜300の整数を入力してください。</span>}
          </label>
        )}
        <div className="chat-settings" aria-label="チャット権限">
          {(["playerChat", "spectatorChat"] as const).map((key) => (
            <label key={key}>
              {key === "playerChat" ? "プレイヤーのチャット" : "観客のチャット"}
              <select value={settings[key]} onChange={(event) => {
                const value = event.target.value;
                if (isChatPermission(value)) setSettings((current) => ({ ...current, [key]: value }));
              }}>
                {(["send", "view", "none"] as const).map((permission) => <option key={permission} value={permission}>{CHAT_PERMISSION_LABELS[permission]}</option>)}
              </select>
            </label>
          ))}
        </div>
      </section>

      <section className="setup-bar" aria-live="polite">
        <div className="setup-selected">
          <span className="setup-label">SELECTED TABLE</span>
          <span className="setup-name">{activeMode.title}</span>
        </div>
        {activeMode.capacities.length > 1 && (
          <label className="raise-setting">
            <span>参加人数</span>
            <select value={selectedCapacity} onChange={(event) => setSelectedCapacity(Number(event.target.value))}>
              <option value={3}>3人</option>
              <option value={4}>4人</option>
            </select>
          </label>
        )}
        <p className="setup-hint">
          {selectedMode === "raise"
            ? "供託額はリーチ宣言の直前に選択します"
            : selectedMode === "honki"
              ? "役満パートナーBotの設定は対局前に選択できます"
              : selectedMode === "stack"
                ? "四麻は17枚×2段、三麻は18枚×2段の壁を自分で積みます"
                : selectedMode === "open"
                  ? "リーチ後の無駄づもごとに、カン以外の手牌を公開します"
                : `${capacity}人で対局するルームを作成します`}
        </p>
        <button className="preview-button" onClick={() => setShowGamePreview(true)}>
          四人卓の画面を見る
        </button>
        <label className="lobby-room-name">ルーム名
          <input value={roomName} onChange={(event) => { setRoomName(event.target.value); saveName(ROOM_NAME_KEY, event.target.value); }} maxLength={30} placeholder="ルーム名を入力" />
        </label>
        <label className="lobby-room-name">公開範囲
          <select value={roomVisibility} onChange={(event) => {
            const visibility = event.target.value === "private" ? "private" : "public";
            setRoomVisibility(visibility);
          }}>
            <option value="public">パブリック</option>
            <option value="private">プライベート</option>
          </select>
        </label>
        <label className="private-spectator-setting">
          <input type="checkbox" checked={roomVisibility === "private" || playerPasswordRequired} disabled={roomVisibility === "private"} onChange={(event) => setPlayerPasswordRequired(event.target.checked)} />
          プレイヤーにパスワードを要求{roomVisibility === "private" ? "（プライベートでは必須）" : ""}
        </label>
        <label className="private-spectator-setting">
          <input type="checkbox" checked={spectatorPasswordRequired} onChange={(event) => setSpectatorPasswordRequired(event.target.checked)} />
          観客にもパスワードを要求
        </label>
        {passwordRequired &&
          <label className="lobby-room-name">パスワード
            <input type="password" value={roomPassword} onChange={(event) => setRoomPassword(event.target.value)} maxLength={ROOM_PASSWORD_MAX_LENGTH} autoComplete="new-password" />
          </label>
        }
        <button className="create-button" disabled={!lobby.player || !roomName.trim() || (passwordRequired && !roomPassword.trim()) || (settings.timeLimitEnabled && !validTimeLimit) || !validStartingPoints} onClick={() => lobby.create(roomName, { ...settings, timeLimitSeconds: validTimeLimit ? timeLimitSeconds : M_LEAGUE_DEFAULTS.timeLimitSeconds }, modeForCapacity(selectedMode, capacity), capacity, roomVisibility === "private" ? { password: roomPassword, spectatorPasswordRequired } : undefined, roomVisibility === "public" ? { password: passwordRequired ? roomPassword : "", playerPasswordRequired, spectatorPasswordRequired } : undefined)}>
          <span>対局ルームを作成</span>
          <span aria-hidden="true">→</span>
        </button>
      </section>

      <footer>
        <span>© 2026 MARIMO麻雀</span>
        <span>PLAY WITH HONOR. WIN WITH STYLE.</span>
        <span className="footer-status"><i /> MATCH PLAY COMING SOON</span>
      </footer>
      <AudioSettings />
    </main>
  );
}

export default App;
