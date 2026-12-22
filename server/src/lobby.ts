import { getMode, type ModeId } from "../../web/src/modes";
import { ComboGame, type ComboView, type MatchState } from "./combo";
import { StackGame, type StackView } from "./stack";
import { BOT_NAMES, chooseBotAction, isBotKind, type BotAction, type BotKind } from "./bot";
import { CHAT_MAX_LENGTH, type ChatPermission, type TableSettings } from "../../web/src/tableSettings";
import { ROOM_PASSWORD_MAX_LENGTH } from "../../web/src/privateRoom";

export interface Player {
  id: string;
  name: string;
  bot?: BotKind;
}

export interface ChatMessage {
  id: string;
  name: string;
  role: "player" | "spectator";
  text: string;
}

export interface ChatView {
  roomId: string;
  messages: ChatMessage[];
}

export interface Room {
  id: string;
  name: string;
  hostId: string;
  players: Player[];
  spectators: Player[];
  settings: TableSettings;
  mode: ModeId;
  capacity: number;
  playing?: boolean;
  notice?: string;
  privateRoom?: { inviteCode: string; spectatorPasswordRequired: boolean };
  publicAccess?: { playerPasswordRequired: boolean; spectatorPasswordRequired: boolean };
}

const settingKeys = [
  "redFives", "openTanyao", "atozuke", "ippatsuUradora",
  "bust", "abortiveDraws", "sanmaKitaNuki",
  "openRiichi", "openRiichiYakuman", "sanmaTsumoLoss",
  "kuikaeEnabled", "localYakuEnabled",
  "dealerTenpaiRepeat", "agariYame",
  "timeLimitEnabled",
  "yakitoriEnabled",
] as const;

function validName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 30;
}

function validSettings(value: unknown): value is TableSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const settings = value as Record<string, unknown>;
  const validChat = (permission: unknown): permission is ChatPermission =>
    permission === "send" || permission === "view" || permission === "none";
  return Object.keys(settings).length === settingKeys.length + 12 &&
    settingKeys.every((key) => typeof settings[key] === "boolean") &&
    (settings.matchLength === "east" || settings.matchLength === "half") &&
    (settings.simultaneousWin === "double" || settings.simultaneousWin === "head") &&
    ["umaTop", "umaSecond", "umaThird", "umaFourth", "oka", "yakitoriPenalty"].every((key) =>
      typeof settings[key] === "number" && Number.isFinite(settings[key])) &&
    typeof settings.startingPoints === "number" && Number.isInteger(settings.startingPoints) &&
    settings.startingPoints >= 10000 && settings.startingPoints <= 100000 && settings.startingPoints % 1000 === 0 &&
    typeof settings.timeLimitSeconds === "number" && Number.isInteger(settings.timeLimitSeconds) &&
    settings.timeLimitSeconds >= 1 && settings.timeLimitSeconds <= 300 &&
    validChat(settings.playerChat) && validChat(settings.spectatorChat);
}

export function randomLobbySeatIndex(limit: number): number {
  const max = 0x100000000 - (0x100000000 % limit);
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value); while (value[0] >= max);
  return value[0] % limit;
}

export class Lobby {
  private readonly players = new Map<string, Player>();
  private readonly rooms = new Map<string, Room>();
  private readonly roomPasswords = new Map<string, string>();
  private readonly games = new Map<string, ComboGame>();
  private readonly stackGames = new Map<string, StackGame>();
  private readonly matches = new Map<string, MatchState>();
  private readonly chats = new Map<string, ChatMessage[]>();
  private readonly disconnected = new Set<string>();
  private readonly disconnectedSpectators = new Set<string>();
  private readonly spectatorPerspectives = new Map<string, number | "all">();
  private readonly disconnectTimes = new Map<string, number>();
  private readonly timers = new Map<string, { game: ComboGame; decision: object | string; deadline: number; pauseUntil: number | null }>();

  constructor(private readonly now: () => number = Date.now, private readonly randomIndex: (limit: number) => number = () => 0) {}

  private syncTimers(): void {
    for (const room of this.rooms.values()) {
      const game = this.games.get(room.id);
      const decision = game?.timeDecision();
      if (!room.settings.timeLimitEnabled || !game || !decision) {
        this.timers.delete(room.id);
        continue;
      }
      const current = this.timers.get(room.id);
      if (current?.game === game && current.decision === decision) continue;
      const now = this.now();
      const disconnects = room.players.flatMap((player) => {
        const time = this.disconnectTimes.get(player.id);
        return time === undefined ? [] : [time];
      });
      const pauseUntil = current?.game === game ? current.pauseUntil :
        disconnects.length ? Math.max(...disconnects) + 10_000 : null;
      this.timers.set(room.id, {
        game, decision,
        deadline: Math.max(now, pauseUntil ?? now) + room.settings.timeLimitSeconds * 1000,
        pauseUntil,
      });
    }
    for (const id of this.timers.keys()) {
      if (!this.rooms.has(id)) this.timers.delete(id);
    }
  }

  private isPaused(room: Room): boolean {
    if (!room.players.some((player) => this.disconnected.has(player.id))) return false;
    if (!room.settings.timeLimitEnabled || !this.games.has(room.id)) return true;
    return room.players.some((player) => {
      const time = this.disconnectTimes.get(player.id);
      return time !== undefined && this.now() < time + 10_000;
    });
  }

  advanceTimers(): boolean {
    this.syncTimers();
    let changed = false;
    const now = this.now();
    for (const [roomId, timer] of this.timers) {
      if (now < timer.deadline) continue;
      timer.game.expireTimeDecision();
      this.timers.delete(roomId);
      changed = true;
    }
    this.syncTimers();
    return changed;
  }

  nextTimerAt(): number | null {
    this.syncTimers();
    const now = this.now();
    let next: number | null = null;
    for (const timer of this.timers.values()) {
      const wake = timer.pauseUntil !== null && timer.pauseUntil > now ? timer.pauseUntil : timer.deadline;
      if (next === null || wake < next) next = wake;
    }
    return next;
  }

  register(id: string, name: unknown): string | undefined {
    if (this.players.has(id)) return "登録済みです。";
    if (!validName(name)) return "名前は1〜30文字で入力してください。";
    this.players.set(id, { id, name: name.trim() });
  }

  create(id: string, roomId: string, name: unknown, settings: unknown, modeId: unknown, capacity: unknown, privacy?: unknown, publicAccess?: unknown): string | undefined {
    const player = this.players.get(id);
    if (!player) return "先に名前を登録してください。";
    if (this.findRoom(id)) return "既にルームに参加しています。";
    if (!validName(name)) return "ルーム名は1〜30文字で入力してください。";
    if (!validSettings(settings)) return "卓設定が正しくありません。";
    const mode = getMode(modeId);
    if (!mode) return "対戦モードが正しくありません。";
    if (typeof capacity !== "number" || !mode.capacities.some((count) => count === capacity)) {
      return "参加人数が正しくありません。";
    }
    if (privacy !== undefined && publicAccess !== undefined) return "ルームの公開設定が正しくありません。";
    let privateRoom: Room["privateRoom"];
    let publicPolicy: Room["publicAccess"];
    if (privacy !== undefined) {
      if (!privacy || typeof privacy !== "object" || Array.isArray(privacy)) return "非公開ルームの設定が正しくありません。";
      const options = privacy as Record<string, unknown>;
      if (typeof options.password !== "string" || !options.password.trim() || options.password.length > ROOM_PASSWORD_MAX_LENGTH) {
        return `パスワードは1〜${ROOM_PASSWORD_MAX_LENGTH}文字で入力してください。`;
      }
      if (typeof options.spectatorPasswordRequired !== "boolean") return "観客のパスワード設定が正しくありません。";
      let inviteCode: string;
      do {
        inviteCode = Array.from(crypto.getRandomValues(new Uint8Array(10)), (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
      } while (this.snapshot().some((room) => room.privateRoom?.inviteCode === inviteCode));
      privateRoom = { inviteCode, spectatorPasswordRequired: options.spectatorPasswordRequired };
      this.roomPasswords.set(roomId, options.password);
    }
    if (publicAccess !== undefined) {
      if (!publicAccess || typeof publicAccess !== "object" || Array.isArray(publicAccess)) return "パスワード設定が正しくありません。";
      const options = publicAccess as Record<string, unknown>;
      if (typeof options.playerPasswordRequired !== "boolean" || typeof options.spectatorPasswordRequired !== "boolean") {
        return "パスワード設定が正しくありません。";
      }
      if (typeof options.password !== "string" || options.password.length > ROOM_PASSWORD_MAX_LENGTH ||
        ((options.playerPasswordRequired || options.spectatorPasswordRequired) && !options.password.trim())) {
        return `パスワードは1〜${ROOM_PASSWORD_MAX_LENGTH}文字で入力してください。`;
      }
      publicPolicy = {
        playerPasswordRequired: options.playerPasswordRequired,
        spectatorPasswordRequired: options.spectatorPasswordRequired,
      };
      if (options.playerPasswordRequired || options.spectatorPasswordRequired) this.roomPasswords.set(roomId, options.password);
    }
    this.rooms.set(roomId, {
      id: roomId, name: name.trim(), hostId: id, players: [player], spectators: [],
      settings: { ...settings }, mode: mode.id, capacity,
      ...(privateRoom ? { privateRoom } : {}),
      ...(publicPolicy ? { publicAccess: publicPolicy } : {}),
    });
  }

  join(id: string, roomId: unknown, role: unknown = "player", password?: unknown): string | undefined {
    const player = this.players.get(id);
    if (!player) return "先に名前を登録してください。";
    if (this.findRoom(id)) return "既にルームに参加しています。";
    const room = typeof roomId === "string" ? this.rooms.get(roomId) : undefined;
    if (!room) return "ルームが見つかりません。";
    if (role !== "player" && role !== "spectator") return "参加方法が正しくありません。";
    const needsPassword = room.privateRoom
      ? role === "player" || room.privateRoom.spectatorPasswordRequired
      : role === "player" ? room.publicAccess?.playerPasswordRequired : room.publicAccess?.spectatorPasswordRequired;
    if (needsPassword) {
      const expectedPassword = this.roomPasswords.get(room.id);
      if (expectedPassword === undefined) throw new Error("Room password not found");
      if (password !== expectedPassword) return room.privateRoom ? "参加コードまたはパスワードが正しくありません。" : "パスワードが正しくありません。";
    }
    if (role === "spectator") {
      room.spectators.push(player);
      this.spectatorPerspectives.set(id, 0);
      return;
    }
    if (room.playing) return "対局中はプレイヤーとして参加できません。";
    if (room.players.length >= room.capacity) return "このルームは満員です。";
    room.players.push(player);
  }

  joinPrivate(id: string, inviteCode: unknown, password: unknown, role: unknown): string | undefined {
    const code = typeof inviteCode === "string" ? inviteCode.trim().toUpperCase() : "";
    const room = this.snapshot().find((item) => item.privateRoom?.inviteCode === code);
    if (!room) return "参加コードまたはパスワードが正しくありません。";
    return this.join(id, room.id, role, password);
  }

  setSpectatorPerspective(id: string, perspective: unknown): string | undefined {
    const room = this.findRoom(id);
    if (!room || !room.spectators.some((spectator) => spectator.id === id)) return "観客として参加してください。";
    const seats = room.mode === "combo" ? 4 : room.capacity;
    if (perspective !== "all" && (typeof perspective !== "number" || !Number.isInteger(perspective) || perspective < 0 || perspective >= seats)) {
      return "観戦する視点が正しくありません。";
    }
    this.spectatorPerspectives.set(id, perspective);
  }

  sendChat(id: string, text: unknown): string | undefined {
    const room = this.findRoom(id);
    if (!room?.playing) return "チャットは対局中のみ利用できます。";
    const player = this.players.get(id);
    if (!player) return "ルームに参加してください。";
    const role = room.spectators.some((spectator) => spectator.id === id) ? "spectator" : "player";
    const permission = role === "spectator" ? room.settings.spectatorChat : room.settings.playerChat;
    if (permission !== "send") return "チャットの発言権限がありません。";
    if (typeof text !== "string" || !text.trim() || text.length > CHAT_MAX_LENGTH) {
      return `チャットは1〜${CHAT_MAX_LENGTH}文字で入力してください。`;
    }
    const messages = this.chats.get(room.id);
    if (!messages) throw new Error("Chat history not found for active room");
    messages.push({ id: crypto.randomUUID(), name: player.name, role, text: text.trim() });
    if (messages.length > 100) messages.shift();
  }

  chatView(id: string): ChatView | null {
    const room = this.findRoom(id);
    if (!room?.playing) return null;
    const spectator = room.spectators.some((item) => item.id === id);
    if ((spectator ? room.settings.spectatorChat : room.settings.playerChat) === "none") return null;
    const messages = this.chats.get(room.id);
    if (!messages) throw new Error("Chat history not found for active room");
    return { roomId: room.id, messages: [...messages] };
  }

  addBot(id: string, kind: unknown): string | undefined {
    const room = this.findRoom(id);
    if (!room || room.hostId !== id) return "CPUを追加できるのはホストだけです。";
    if (room.playing) return "対局中はCPUを追加できません。";
    if (room.players.length >= room.capacity) return "このルームは満員です。";
    if (!isBotKind(kind)) return "CPUの種類が正しくありません。";
    const bot: Player = { id: `bot-${crypto.randomUUID()}`, name: `CPU・${BOT_NAMES[kind]}`, bot: kind };
    this.players.set(bot.id, bot);
    room.players.push(bot);
  }

  removeBot(id: string, botId: unknown): string | undefined {
    const room = this.findRoom(id);
    if (!room || room.hostId !== id) return "CPUを削除できるのはホストだけです。";
    if (room.playing) return "対局中はCPUを削除できません。";
    const bot = room.players.find((player) => player.id === botId && player.bot);
    if (!bot) return "CPUが見つかりません。";
    room.players = room.players.filter((player) => player.id !== bot.id);
    this.players.delete(bot.id);
  }

  leave(id: string): void {
    const room = this.findRoom(id);
    if (!room) return;
    if (room.spectators.some((spectator) => spectator.id === id)) {
      room.spectators = room.spectators.filter((spectator) => spectator.id !== id);
      this.disconnectedSpectators.delete(id);
      this.spectatorPerspectives.delete(id);
      return;
    }
    const hadGame = this.games.delete(room.id);
    const hadStack = this.stackGames.delete(room.id);
    if (hadGame || hadStack) {
      this.matches.delete(room.id);
      room.playing = false;
      this.chats.delete(room.id);
      room.notice = "プレイヤーが退出したため、対局を終了しました。";
      for (const player of room.players) {
        if (this.disconnected.delete(player.id)) this.players.delete(player.id);
        this.disconnectTimes.delete(player.id);
      }
      this.timers.delete(room.id);
      room.players = room.players.filter((player) => this.players.has(player.id));
    }
    room.players = room.players.filter((player) => player.id !== id);
    const humans = room.players.filter((player) => !player.bot);
    if (humans.length === 0) {
      for (const player of room.players) this.players.delete(player.id);
      for (const spectator of room.spectators) {
        this.spectatorPerspectives.delete(spectator.id);
        if (this.disconnectedSpectators.delete(spectator.id)) this.players.delete(spectator.id);
      }
      this.rooms.delete(room.id);
      this.roomPasswords.delete(room.id);
      this.matches.delete(room.id);
    } else if (room.hostId === id) room.hostId = humans[0].id;
  }

  disconnect(id: string): boolean {
    const room = this.findRoom(id);
    if (room?.spectators.some((spectator) => spectator.id === id) && (this.games.has(room.id) || this.stackGames.has(room.id))) {
      this.disconnectedSpectators.add(id);
      return true;
    }
    if (room && (this.games.has(room.id) || this.stackGames.has(room.id))) {
      if (this.disconnected.has(id)) return true;
      this.syncTimers();
      const now = this.now();
      this.disconnected.add(id);
      this.disconnectTimes.set(id, now);
      const timer = this.timers.get(room.id);
      if (timer) {
        const pauseUntil = now + 10_000;
        timer.deadline += pauseUntil - Math.max(now, timer.pauseUntil ?? now);
        timer.pauseUntil = pauseUntil;
      }
      return true;
    }
    this.leave(id);
    this.players.delete(id);
    return false;
  }

  restore(id: string): boolean {
    if (this.disconnectedSpectators.delete(id)) return true;
    const room = this.findRoom(id);
    if (!this.disconnected.delete(id)) return false;
    this.disconnectTimes.delete(id);
    if (room) {
      const timer = this.timers.get(room.id);
      if (timer?.pauseUntil !== null && timer?.pauseUntil !== undefined) {
        const disconnects = room.players.flatMap((player) => {
          const time = this.disconnectTimes.get(player.id);
          return time === undefined ? [] : [time];
        });
        const pauseUntil = disconnects.length ? Math.max(...disconnects) + 10_000 : null;
        const now = this.now();
        timer.deadline -= Math.max(0, timer.pauseUntil - now) - Math.max(0, (pauseUntil ?? now) - now);
        timer.pauseUntil = pauseUntil;
      }
    }
    return true;
  }

  hasPlayer(id: string): boolean {
    return this.players.has(id);
  }

  start(id: string): string | undefined {
    const room = this.findRoom(id);
    if (!room) return "ルームに参加してください。";
    if (room.hostId !== id) return "対局を開始できるのはホストだけです。";
    if (room.mode !== "combo" && room.mode !== "stack" && room.mode !== "three" && room.mode !== "four" && room.mode !== "raise" && room.mode !== "open" && room.mode !== "honki") return "このモードの対局はまだ実装されていません。";
    if (this.games.has(room.id) || this.stackGames.has(room.id)) return "対局は既に開始しています。";
    if (room.players.length !== room.capacity) return "プレイヤーが揃うまでお待ちください。";
    const dealerOffset = this.randomIndex(room.players.length);
    if (!Number.isInteger(dealerOffset) || dealerOffset < 0 || dealerOffset >= room.players.length) {
      throw new Error("Invalid dealer offset");
    }
    if (dealerOffset > 0) {
      room.players = [
        ...room.players.slice(dealerOffset),
        ...room.players.slice(0, dealerOffset),
      ];
    }
    const scores: Record<string, number> = {};
    const yakitori: Record<string, boolean> = {};
    for (const player of room.players) {
      scores[player.id] = room.settings.startingPoints;
      yakitori[player.id] = true;
    }
    const match: MatchState = {
      matchLength: room.settings.matchLength,
      startingPoints: room.settings.startingPoints,
      sanmaTsumoLoss: room.settings.sanmaTsumoLoss,
      dealerTenpaiRepeat: room.settings.dealerTenpaiRepeat,
      agariYame: room.settings.agariYame,
      bust: room.settings.bust,
      umaTop: room.settings.umaTop,
      umaSecond: room.settings.umaSecond,
      umaThird: room.settings.umaThird,
      umaFourth: room.settings.umaFourth,
      oka: room.settings.oka,
      yakitoriEnabled: room.settings.yakitoriEnabled,
      yakitoriPenalty: room.settings.yakitoriPenalty,
      round: 0,
      honba: 0,
      riichiPot: 0,
      scores,
      yakitori,
      seatCycle: 0,
    };
    this.matches.set(room.id, match);
    if (room.mode === "stack") this.stackGames.set(room.id, new StackGame([...room.players], room.settings.redFives));
    else {
      const honki = room.mode === "honki" ? {
        round: 0,
        scores: room.players.map((player) => match.scores[player.id]),
        revision: 0,
        openTanyao: room.settings.openTanyao,
        ippatsuUradora: room.settings.ippatsuUradora,
      } : undefined;
      this.games.set(room.id, this.createMatchGame(room, [...room.players], match, honki));
    }
    room.playing = true;
    this.chats.set(room.id, []);
    delete room.notice;
  }

  private botAction(room: Room): { player: Player; action: BotAction | "confirmStack" } | null {
    this.syncTimers();
    if (this.isPaused(room)) return null;
    this.transitionStackGame(room);
    const game = this.games.get(room.id);
    const stack = this.stackGames.get(room.id);
    for (const player of room.players) {
      if (!player.bot) continue;
      if (game) {
        const action = chooseBotAction(player.bot, player.id, game.view(player.id, []));
        if (action) return { player, action };
      } else if (stack) {
        const view = stack.view(player.id, []);
        const bot = view.players.find((item) => item.player.id === player.id);
        if (view.phase === "stacking" && bot && !bot.ready) return { player, action: "confirmStack" };
      }
    }
    return null;
  }

  pendingBotRooms(): string[] {
    return this.snapshot().filter((room) => this.botAction(room) !== null).map((room) => room.id);
  }

  stepBot(roomId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    const next = this.botAction(room);
    if (!next) return false;
    const { player, action } = next;
    let error: string | undefined;
    if (action === "confirmStack") {
      const stack = this.stackGames.get(room.id);
      if (!stack) throw new Error("Bot stack game not found");
      error = stack.confirm(player.id, stack.view(player.id, []).revision, false);
    } else {
      const game = this.games.get(room.id);
      if (!game) throw new Error("Bot game not found");
      switch (action.type) {
        case "call": error = game.respond(player.id, action.seat, action.choice, action.revision, false); break;
        case "discard": error = game.discard(player.id, action.index, action.revision, false, action.riichi, false, action.riichi && room.mode === "raise" ? 1000 : undefined); break;
        case "kan": error = game.kan(player.id, action.kind, action.tile, action.revision, false); break;
        case "kita": error = game.kita(player.id, action.revision, false); break;
        case "tsumo": error = game.tsumo(player.id, action.revision, false); break;
        case "revealOpenTile": error = game.revealOpenTile(player.id, action.index, action.revision, false); break;
      }
    }
    if (error) throw new Error(`CPUの操作に失敗しました: ${error}`);
    return true;
  }

  discard(id: string, index: unknown, revision: unknown, riichi: unknown = false, openRiichi: unknown = false, raiseStake?: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.discard(id, index, revision, this.isPaused(room), riichi, openRiichi, raiseStake);
  }

  tsumo(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.tsumo(id, revision, this.isPaused(room));
  }

  revealOpenTile(id: string, index: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.revealOpenTile(id, index, revision, this.isPaused(room));
  }

  abortNineTerminals(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.abortNineTerminals(id, revision, this.isPaused(room));
  }

  respond(id: string, seat: unknown, choice: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.respond(id, seat, choice, revision, this.isPaused(room));
  }

  kan(id: string, kind: unknown, tile: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.kan(id, kind, tile, revision, this.isPaused(room));
  }

  kita(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.kita(id, revision, this.isPaused(room));
  }

  gameView(id: string): ComboView | null {
    const room = this.findRoom(id);
    if (room) this.transitionStackGame(room);
    const game = room && this.games.get(room.id);
    if (!room || !game) return null;
    this.syncTimers();
    const perspective = this.spectatorPerspectives.get(id);
    const disconnected = room.players.filter((player) => this.disconnected.has(player.id)).map((player) => player.id);
    const seat = perspective === "all" ? 0 : perspective;
    const viewedPlayer = seat === undefined ? id : game.view(id, []).seats[seat].player.id;
    const view = game.view(viewedPlayer, disconnected, perspective === "all");
    if (perspective !== undefined) {
      view.spectatorPerspective = perspective;
      if (view.calls) view.calls.options = [];
      view.selfKans = [];
      view.riichiDiscards = [];
      view.canTsumo = false;
      view.canAbortNineTerminals = false;
      view.canKita = false;
    }
    const timer = this.timers.get(room.id);
    view.pausedForDisconnect = this.isPaused(room);
    view.timeLimit = timer ? { deadline: timer.deadline, pauseUntil: timer.pauseUntil, serverNow: this.now() } : null;
    return view;
  }

  stackView(id: string): StackView | null {
    const room = this.findRoom(id);
    const game = room && this.stackGames.get(room.id);
    if (!room || !game) return null;
    const perspective = this.spectatorPerspectives.get(id);
    const seat = perspective === "all" ? 0 : perspective;
    const viewedPlayer = seat === undefined ? id : game.playerAt(seat).id;
    const view = game.view(viewedPlayer, room.players.filter((player) => this.disconnected.has(player.id)).map((player) => player.id), perspective === "all");
    view.spectatorPerspective = perspective ?? null;
    const match = this.matches.get(room.id);
    if (match) view.match = {
      length: match.matchLength,
      round: match.round,
      honba: match.honba,
      riichiPot: match.riichiPot,
      scores: view.players.map(({ player }) => match.scores[player.id] ?? match.startingPoints),
      seatCycle: match.seatCycle ?? 0,
      finished: false,
      canContinue: false,
    };
    return view;
  }

  stackTick(id: string): string | undefined {
    const room = this.findRoom(id);
    if (!room) return "ルームに参加してください。";
    this.transitionStackGame(room);
  }

  private transitionStackGame(room: Room): void {
    if (room.mode !== "stack" || this.games.has(room.id)) return;
    const stack = this.stackGames.get(room.id);
    if (!stack) return;
    const view = stack.view(room.players[0].id, []);
    if (view.phase !== "dealt") return;
    const data = stack.gameData();
    const match = this.matches.get(room.id);
    if (!match) throw new Error("Match state not found for stack game");
    this.games.set(room.id, this.createMatchGame(room, [...room.players], match, undefined, data));
  }

  private createMatchGame(
    room: Room,
    players: Player[],
    match: MatchState,
    honki?: { round: number; scores: number[]; revision: number; openTanyao: boolean; ippatsuUradora: boolean },
    stacked?: { hands: number[][]; liveWall: number[]; deadWall: number[] },
    seatPlayers?: Player[],
  ): ComboGame {
    const normal = room.mode === "combo" ? undefined : {
      kita: room.mode === "stack" || (room.mode === "honki" && room.capacity === 4) ? false : room.settings.sanmaKitaNuki,
      openTanyao: room.settings.openTanyao,
      ...(room.mode === "raise" ? { raise: true } : {}),
      ...(room.mode === "open" ? { open: true } : {}),
    };
    return new ComboGame(players, room.settings.redFives, undefined, room.settings.abortiveDraws, normal,
      {
        openRiichi: room.settings.openRiichi,
        openRiichiYakuman: room.settings.openRiichiYakuman,
        kuikaeEnabled: room.settings.kuikaeEnabled,
        localYakuEnabled: room.settings.localYakuEnabled,
        simultaneousWin: room.settings.simultaneousWin,
      },
      honki, stacked, match, seatPlayers);
  }

  nextHand(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    if (room.hostId !== id) return "次の局を開始できるのはホストだけです。";
    if (this.isPaused(room)) return "プレイヤーの復帰を待っています。";
    const view = game.view(id, []);
    if (revision !== view.revision) return "対局状態が更新されています。";
    const nextMatch = game.nextMatchState();
    if (!view.finished || !nextMatch) return "次の局を開始できません。";
    const currentMatch = this.matches.get(room.id);
    if (!currentMatch) return "対局設定が見つかりません。";
    let seatPlayers = view.seats.map((seat) => seat.player);
    const dealerContinues = nextMatch.round === currentMatch.round;
    if (!dealerContinues) seatPlayers.push(seatPlayers.shift()!);
    this.matches.set(room.id, nextMatch);
    this.timers.delete(room.id);
    if (room.mode === "stack") {
      this.games.delete(room.id);
      this.stackGames.set(room.id, new StackGame(seatPlayers, room.settings.redFives));
      return;
    }
    let honki: { round: number; scores: number[]; revision: number; openTanyao: boolean; ippatsuUradora: boolean } | undefined;
    if (room.mode === "honki" && view.honki) {
      const scores = [...view.honki.scores];
      if (!dealerContinues) scores.push(scores.shift()!);
      honki = {
        round: nextMatch.round,
        scores,
        revision: view.revision + 1,
        openTanyao: room.settings.openTanyao,
        ippatsuUradora: room.settings.ippatsuUradora,
      };
    }
    this.games.set(room.id, this.createMatchGame(room, room.mode === "combo" ? [...room.players] : seatPlayers,
      nextMatch, honki, undefined, room.mode === "combo" ? seatPlayers : undefined));
  }

  continueHonki(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game || room.mode !== "honki") return "漢気麻雀の対局が見つかりません。";
    if (game.view(id, []).match) return this.nextHand(id, revision);
    if (room.hostId !== id) return "次の局を開始できるのはホストだけです。";
    if (this.isPaused(room)) return "プレイヤーの復帰を待っています。";
    const view = game.view(id, []);
    if (revision !== view.revision) return "対局状態が更新されています。";
    if (!view.finished || !view.honki?.chombo.length) return "次の局を開始できません。";
    const rotate = view.honki.chombo.includes(0);
    const players = view.seats.map((seat) => seat.player);
    const scores = [...view.honki.scores];
    if (rotate) {
      players.push(players.shift()!);
      scores.push(scores.shift()!);
    }
    this.games.set(room.id, new ComboGame(players, room.settings.redFives, undefined, room.settings.abortiveDraws,
      { kita: false }, {
        openRiichi: room.settings.openRiichi,
        openRiichiYakuman: room.settings.openRiichiYakuman,
        kuikaeEnabled: room.settings.kuikaeEnabled,
        localYakuEnabled: room.settings.localYakuEnabled,
        simultaneousWin: room.settings.simultaneousWin,
      },
      { round: view.honki.round + (rotate ? 1 : 0), scores, revision: view.revision + 1,
        openTanyao: room.settings.openTanyao, ippatsuUradora: room.settings.ippatsuUradora }));
  }

  swapStack(id: string, from: unknown, to: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.stackGames.get(room.id);
    if (!room || !game) return "山積みが見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.swap(id, from, to, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  confirmStack(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.stackGames.get(room.id);
    if (!room || !game) return "山積みが見つかりません。";
    if (!room.players.some((player) => player.id === id)) return "観客は対局を操作できません。";
    return game.confirm(id, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  end(id: string): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    const stack = room && this.stackGames.get(room.id);
    if (!room || (!game && !stack)) return "対局が見つかりません。";
    if (room.hostId !== id) return "待機画面に戻せるのはホストだけです。";
    if (this.isPaused(room)) return "プレイヤーの復帰を待っています。";
    if (game && !game.view(id, []).finished || stack && stack.view(id, []).phase !== "dealt") return "対局はまだ終了していません。";
    this.games.delete(room.id);
    this.stackGames.delete(room.id);
    this.matches.delete(room.id);
    room.playing = false;
    this.chats.delete(room.id);
    room.notice = "対局が終了しました。";
  }

  snapshot(): Room[] {
    return Array.from(this.rooms.values());
  }

  snapshotFor(id: string): Room[] {
    return this.snapshot().filter((room) => !room.privateRoom ||
      room.players.some((player) => player.id === id) || room.spectators.some((spectator) => spectator.id === id));
  }

  private findRoom(id: string): Room | undefined {
    return this.snapshot().find((room) => room.players.some((player) => player.id === id) || room.spectators.some((spectator) => spectator.id === id));
  }
}

