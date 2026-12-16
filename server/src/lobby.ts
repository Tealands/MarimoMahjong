import { getMode, type ModeId } from "../../web/src/modes";
import { RAISE_STAKES } from "../../web/src/raise";
import { ComboGame, type ComboView } from "./combo";
import { StackGame, type StackView } from "./stack";
import { BOT_NAMES, chooseBotAction, isBotKind, type BotAction, type BotKind } from "./bot";

export interface Player {
  id: string;
  name: string;
  bot?: BotKind;
}

export interface Room {
  id: string;
  name: string;
  hostId: string;
  players: Player[];
  settings: Record<string, boolean>;
  mode: ModeId;
  capacity: number;
  raiseStake?: number;
  playing?: boolean;
  notice?: string;
}

const settingKeys = [
  "redFives", "openTanyao", "atozuke", "ippatsuUradora",
  "bust", "abortiveDraws", "sanmaKitaNuki",
  "openRiichi", "openRiichiYakuman",
] as const;

function validName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 30;
}

function validSettings(value: unknown): value is Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const settings = value as Record<string, unknown>;
  return Object.keys(settings).length === settingKeys.length &&
    settingKeys.every((key) => typeof settings[key] === "boolean");
}

export class Lobby {
  private readonly players = new Map<string, Player>();
  private readonly rooms = new Map<string, Room>();
  private readonly games = new Map<string, ComboGame>();
  private readonly stackGames = new Map<string, StackGame>();
  private readonly disconnected = new Set<string>();

  register(id: string, name: unknown): string | undefined {
    if (this.players.has(id)) return "登録済みです。";
    if (!validName(name)) return "名前は1〜30文字で入力してください。";
    this.players.set(id, { id, name: name.trim() });
  }

  create(id: string, roomId: string, name: unknown, settings: unknown, modeId: unknown, capacity: unknown, raiseStake: unknown): string | undefined {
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
    if (mode.id === "raise" && (typeof raiseStake !== "number" || !RAISE_STAKES.some((stake) => stake === raiseStake))) {
      return "リーチ供託額が正しくありません。";
    }
    this.rooms.set(roomId, {
      id: roomId, name: name.trim(), hostId: id, players: [player],
      settings: { ...settings }, mode: mode.id, capacity,
      ...(mode.id === "raise" && typeof raiseStake === "number" ? { raiseStake } : {}),
    });
  }

  join(id: string, roomId: unknown): string | undefined {
    const player = this.players.get(id);
    if (!player) return "先に名前を登録してください。";
    if (this.findRoom(id)) return "既にルームに参加しています。";
    const room = typeof roomId === "string" ? this.rooms.get(roomId) : undefined;
    if (!room) return "ルームが見つかりません。";
    if (room.players.length >= room.capacity) return "このルームは満員です。";
    room.players.push(player);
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
    if (this.games.delete(room.id) || this.stackGames.delete(room.id)) {
      room.playing = false;
      room.notice = "プレイヤーが退出したため、対局を終了しました。";
      for (const player of room.players) {
        if (this.disconnected.delete(player.id)) this.players.delete(player.id);
      }
      room.players = room.players.filter((player) => this.players.has(player.id));
    }
    room.players = room.players.filter((player) => player.id !== id);
    const humans = room.players.filter((player) => !player.bot);
    if (humans.length === 0) {
      for (const player of room.players) this.players.delete(player.id);
      this.rooms.delete(room.id);
    } else if (room.hostId === id) room.hostId = humans[0].id;
  }

  disconnect(id: string): boolean {
    const room = this.findRoom(id);
    if (room && (this.games.has(room.id) || this.stackGames.has(room.id))) {
      this.disconnected.add(id);
      return true;
    }
    this.leave(id);
    this.players.delete(id);
    return false;
  }

  restore(id: string): boolean {
    return this.disconnected.delete(id);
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
    if (room.mode === "stack") this.stackGames.set(room.id, new StackGame([...room.players], room.settings.redFives));
    else this.games.set(room.id, new ComboGame([...room.players], room.settings.redFives, undefined, room.settings.abortiveDraws,
      room.mode === "combo"
        ? undefined
        : {
            kita: room.settings.sanmaKitaNuki,
            openTanyao: room.settings.openTanyao,
            ...(room.mode === "raise" ? { raiseStake: room.raiseStake } : {}),
            ...(room.mode === "open" ? { open: true } : {}),
          }, { openRiichi: room.settings.openRiichi, openRiichiYakuman: room.settings.openRiichiYakuman },
      room.mode === "honki" ? {
        round: 0, scores: [25000, 25000, 25000, 25000], revision: 0,
        openTanyao: room.settings.openTanyao, ippatsuUradora: room.settings.ippatsuUradora,
      } : undefined));
    room.playing = true;
    delete room.notice;
  }

  private botAction(room: Room): { player: Player; action: BotAction | "confirmStack" } | null {
    if (room.players.some((player) => this.disconnected.has(player.id))) return null;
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
        case "discard": error = game.discard(player.id, action.index, action.revision, false, action.riichi); break;
        case "kan": error = game.kan(player.id, action.kind, action.tile, action.revision, false); break;
        case "kita": error = game.kita(player.id, action.revision, false); break;
        case "tsumo": error = game.tsumo(player.id, action.revision, false); break;
        case "revealOpenTile": error = game.revealOpenTile(player.id, action.index, action.revision, false); break;
      }
    }
    if (error) throw new Error(`CPUの操作に失敗しました: ${error}`);
    return true;
  }

  discard(id: string, index: unknown, revision: unknown, riichi: unknown = false, openRiichi: unknown = false): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.discard(id, index, revision, room.players.some((player) => this.disconnected.has(player.id)), riichi, openRiichi);
  }

  tsumo(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.tsumo(id, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  revealOpenTile(id: string, index: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.revealOpenTile(id, index, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  abortNineTerminals(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.abortNineTerminals(id, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  respond(id: string, seat: unknown, choice: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.respond(id, seat, choice, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  kan(id: string, kind: unknown, tile: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.kan(id, kind, tile, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  kita(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game) return "対局が見つかりません。";
    return game.kita(id, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  gameView(id: string): ComboView | null {
    const room = this.findRoom(id);
    if (room) this.transitionStackGame(room);
    const game = room && this.games.get(room.id);
    if (!room || !game) return null;
    return game.view(id, room.players.filter((player) => this.disconnected.has(player.id)).map((player) => player.id));
  }

  stackView(id: string): StackView | null {
    const room = this.findRoom(id);
    const game = room && this.stackGames.get(room.id);
    if (!room || !game) return null;
    return game.view(id, room.players.filter((player) => this.disconnected.has(player.id)).map((player) => player.id));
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
    this.games.set(room.id, new ComboGame(
      [...room.players],
      room.settings.redFives,
      undefined,
      room.settings.abortiveDraws,
      { kita: false },
      { openRiichi: room.settings.openRiichi, openRiichiYakuman: room.settings.openRiichiYakuman },
      undefined,
      data,
    ));
  }

  continueHonki(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    if (!room || !game || room.mode !== "honki") return "漢気麻雀の対局が見つかりません。";
    if (room.hostId !== id) return "次の局を開始できるのはホストだけです。";
    if (room.players.some((player) => this.disconnected.has(player.id))) return "プレイヤーの復帰を待っています。";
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
      { kita: false }, { openRiichi: room.settings.openRiichi, openRiichiYakuman: room.settings.openRiichiYakuman },
      { round: view.honki.round + (rotate ? 1 : 0), scores, revision: view.revision + 1,
        openTanyao: room.settings.openTanyao, ippatsuUradora: room.settings.ippatsuUradora }));
  }

  swapStack(id: string, from: unknown, to: unknown, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.stackGames.get(room.id);
    if (!room || !game) return "山積みが見つかりません。";
    return game.swap(id, from, to, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  confirmStack(id: string, revision: unknown): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.stackGames.get(room.id);
    if (!room || !game) return "山積みが見つかりません。";
    return game.confirm(id, revision, room.players.some((player) => this.disconnected.has(player.id)));
  }

  end(id: string): string | undefined {
    const room = this.findRoom(id);
    const game = room && this.games.get(room.id);
    const stack = room && this.stackGames.get(room.id);
    if (!room || (!game && !stack)) return "対局が見つかりません。";
    if (room.hostId !== id) return "待機画面に戻せるのはホストだけです。";
    if (room.players.some((player) => this.disconnected.has(player.id))) return "プレイヤーの復帰を待っています。";
    if (game && !game.view(id, []).finished || stack && stack.view(id, []).phase !== "dealt") return "対局はまだ終了していません。";
    this.games.delete(room.id);
    this.stackGames.delete(room.id);
    room.playing = false;
    room.notice = "対局が終了しました。";
  }

  snapshot(): Room[] {
    return Array.from(this.rooms.values());
  }

  private findRoom(id: string): Room | undefined {
    return this.snapshot().find((room) => room.players.some((player) => player.id === id));
  }
}

