/**
 * Marimo麻雀 対局サーバー（Cloudflare Workers + Durable Objects）
 *
 * - 卓ごとに MatchTable Durable Object が権威ある対局状態を保持する。
 * - クライアントは `/tables/:tableId/ws` に WebSocket で接続して同期する。
 * - ルール判定は C++ コア（engine/）を Emscripten で WebAssembly 化し、
 *   この Worker 内で実行する。WASM ビルドが用意でき次第 wrangler.toml の
 *   CompiledWasm ルールを有効化して差し替える。
 */

import { Lobby, randomLobbySeatIndex } from "./lobby";

export interface Env {
  MATCH_TABLES: DurableObjectNamespace;
  LOBBY: DurableObjectNamespace;
}

interface ClientMessage {
  type: "join" | "action";
  payload?: unknown;
}

interface SessionInfo {
  playerId: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/lobby/ws") {
      return env.LOBBY.get(env.LOBBY.idFromName("main")).fetch(request);
    }
    const match = url.pathname.match(/^\/tables\/([A-Za-z0-9_-]+)\/ws$/);
    if (match) {
      const id = env.MATCH_TABLES.idFromName(match[1]);
      return env.MATCH_TABLES.get(id).fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;

export class LobbyServer implements DurableObject {
  private readonly lobby = new Lobby(Date.now, randomLobbySeatIndex);
  private readonly sessions = new Map<WebSocket, string | null>();
  private readonly chatSnapshots = new Map<WebSocket, string>();
  private readonly tokens = new Map<string, { id: string; name: string }>();
  private readonly botTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly blockedBots = new Set<string>();
  private gameTimer: ReturnType<typeof setTimeout> | null = null;

  fetch(request: Request): Response {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const socket = pair[1];
    socket.accept();
    this.sessions.set(socket, null);
    socket.addEventListener("message", (event) => {
      let message: unknown;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        socket.send(JSON.stringify({ type: "error", reason: "不正なメッセージです。" }));
        return;
      }
      if (!message || typeof message !== "object" || Array.isArray(message)) {
        socket.send(JSON.stringify({ type: "error", reason: "不正なメッセージです。" }));
        return;
      }
      const data = message as Record<string, unknown>;
      let timedOut: boolean;
      try {
        timedOut = this.lobby.advanceTimers();
      } catch (error) {
        this.reportTimerError(error);
        return;
      }
      let id = this.sessions.get(socket);
      let error: string | undefined;
      let code: string | undefined;
      switch (data.type) {
        case "register": {
          if (id) {
            error = "登録済みです。";
            break;
          }
          if (typeof data.token === "string") {
            const existing = this.tokens.get(data.token);
            if (!existing) {
              error = "対局の復帰情報が失効しました。もう一度参加してください。";
              code = "session-expired";
            } else if (Array.from(this.sessions.values()).includes(existing.id)) {
              error = "元の接続の終了を待っています。";
              code = "already-connected";
            } else if (!this.lobby.restore(existing.id)) {
              error = "対局の復帰情報が失効しました。もう一度参加してください。";
              code = "session-expired";
            } else {
              id = existing.id;
              this.sessions.set(socket, id);
              socket.send(JSON.stringify({ type: "registered", player: existing, token: data.token }));
            }
            break;
          }
          id = BigInt(`0x${crypto.randomUUID().replace(/-/g, "")}`).toString();
          error = this.lobby.register(id, data.name);
          if (!error && typeof data.name === "string") {
            const player = { id, name: data.name.trim() };
            const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
            this.tokens.set(token, player);
            this.sessions.set(socket, id);
            socket.send(JSON.stringify({ type: "registered", player, token }));
          }
          break;
        }
        case "create":
          error = id ? this.lobby.create(id, crypto.randomUUID(), data.name, data.settings, data.mode, data.capacity, data.privateRoom, data.publicAccess) : "先に名前を登録してください。";
          break;
        case "join":
          error = id ? this.lobby.join(id, data.roomId, data.role, data.password) : "先に名前を登録してください。";
          break;
        case "joinPrivate":
          error = id ? this.lobby.joinPrivate(id, data.inviteCode, data.password, data.role) : "先に名前を登録してください。";
          break;
        case "spectatorPerspective":
          error = id ? this.lobby.setSpectatorPerspective(id, data.perspective) : "先に名前を登録してください。";
          break;
        case "chat":
          error = id ? this.lobby.sendChat(id, data.text) : "先に名前を登録してください。";
          break;
        case "addBot":
          error = id ? this.lobby.addBot(id, data.kind) : "先に名前を登録してください。";
          break;
        case "removeBot":
          error = id ? this.lobby.removeBot(id, data.botId) : "先に名前を登録してください。";
          break;
        case "leave":
          if (id) this.lobby.leave(id);
          else error = "先に名前を登録してください。";
          break;
        case "start":
          error = id ? this.lobby.start(id) : "先に名前を登録してください。";
          if (!error && id && this.lobby.stackView(id)) setTimeout(() => this.broadcast(), 30_000);
          break;
        case "stackSwap":
          error = id ? this.lobby.swapStack(id, data.from, data.to, data.revision) : "先に名前を登録してください。";
          break;
        case "stackConfirm":
          error = id ? this.lobby.confirmStack(id, data.revision) : "先に名前を登録してください。";
          break;
        case "stackTick":
          error = id ? this.lobby.stackTick(id) : "先に名前を登録してください。";
          break;
        case "discard":
          error = id ? this.lobby.discard(id, data.index, data.revision, data.riichi, data.openRiichi, data.raiseStake) : "先に名前を登録してください。";
          break;
        case "tsumo":
          error = id ? this.lobby.tsumo(id, data.revision) : "先に名前を登録してください。";
          break;
        case "revealOpenTile":
          error = id ? this.lobby.revealOpenTile(id, data.index, data.revision) : "先に名前を登録してください。";
          break;
        case "abortNineTerminals":
          error = id ? this.lobby.abortNineTerminals(id, data.revision) : "先に名前を登録してください。";
          break;
        case "call":
          error = id ? this.lobby.respond(id, data.seat, data.choice, data.revision) : "先に名前を登録してください。";
          break;
        case "kan":
          error = id ? this.lobby.kan(id, data.kind, data.tile, data.revision) : "先に名前を登録してください。";
          break;
        case "kita":
          error = id ? this.lobby.kita(id, data.revision) : "先に名前を登録してください。";
          break;
        case "end":
          error = id ? this.lobby.end(id) : "先に名前を登録してください。";
          break;
        case "continueHonki":
          error = id ? this.lobby.continueHonki(id, data.revision) : "先に名前を登録してください。";
          break;
        case "nextHand":
          error = id ? this.lobby.nextHand(id, data.revision) : "先に名前を登録してください。";
          break;
        default:
          error = "不明な操作です。";
      }
      this.pruneTokens();
      if (error) {
        socket.send(JSON.stringify({ type: "error", reason: error, code }));
        if (timedOut) this.broadcast();
      }
      else {
        if (id && ["start", "end", "continueHonki", "nextHand", "discard", "call", "kan", "kita", "tsumo", "revealOpenTile", "stackConfirm"].includes(String(data.type))) {
          const room = this.lobby.snapshot().find((item) => item.players.some((player) => player.id === id));
          if (room) this.blockedBots.delete(room.id);
        }
        if (data.type === "chat" && !timedOut) this.broadcastChat();
        else this.broadcast();
      }
    });
    const cleanup = () => {
      const id = this.sessions.get(socket);
      if (!this.sessions.delete(socket)) return;
      this.chatSnapshots.delete(socket);
      try {
        this.lobby.advanceTimers();
      } catch (error) {
        this.reportTimerError(error);
      }
      if (id) this.lobby.disconnect(id);
      this.pruneTokens();
      this.broadcast();
    };
    socket.addEventListener("close", cleanup);
    socket.addEventListener("error", cleanup);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private broadcast(): void {
    for (const [socket, id] of this.sessions) {
      if (id && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "rooms", rooms: this.lobby.snapshotFor(id) }));
        socket.send(JSON.stringify({ type: "game", game: this.lobby.gameView(id) }));
        socket.send(JSON.stringify({ type: "stack", stack: this.lobby.stackView(id) }));
        this.syncChat(socket, id);
      }
    }
    this.scheduleBots();
    this.scheduleGameTimer();
  }

  private syncChat(socket: WebSocket, id: string): void {
    const chat = JSON.stringify({ type: "chat", chat: this.lobby.chatView(id) });
    if (this.chatSnapshots.get(socket) !== chat) {
      this.chatSnapshots.set(socket, chat);
      socket.send(chat);
    }
  }

  private broadcastChat(): void {
    for (const [socket, id] of this.sessions) {
      if (id && socket.readyState === WebSocket.OPEN) this.syncChat(socket, id);
    }
  }

  private scheduleGameTimer(): void {
    if (this.gameTimer !== null) clearTimeout(this.gameTimer);
    const next = this.lobby.nextTimerAt();
    this.gameTimer = next === null ? null : setTimeout(() => {
      this.gameTimer = null;
      try {
        this.lobby.advanceTimers();
        this.broadcast();
      } catch (error) {
        this.reportTimerError(error);
      }
    }, Math.max(0, next - Date.now()));
  }

  private reportTimerError(error: unknown): void {
    console.error("時間切れの処理に失敗しました。", error);
    for (const [socket, id] of this.sessions) {
      if (id && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "error", reason: "時間切れの処理に失敗しました。対局を終了してやり直してください。" }));
      }
    }
  }

  private scheduleBots(): void {
    const rooms = this.lobby.snapshot();
    for (const roomId of this.blockedBots) {
      if (!rooms.some((room) => room.id === roomId && room.playing)) this.blockedBots.delete(roomId);
    }
    for (const roomId of this.lobby.pendingBotRooms()) {
      if (this.botTimers.has(roomId) || this.blockedBots.has(roomId)) continue;
      this.botTimers.set(roomId, setTimeout(() => {
        this.botTimers.delete(roomId);
        try {
          if (this.lobby.advanceTimers()) {
            this.broadcast();
            return;
          }
          if (this.lobby.stepBot(roomId)) this.broadcast();
        } catch (error) {
          this.blockedBots.add(roomId);
          console.error("CPUの操作に失敗しました。", error);
          const room = this.lobby.snapshot().find((item) => item.id === roomId);
          for (const [socket, id] of this.sessions) {
            if (id && (room?.players.some((player) => player.id === id) || room?.spectators.some((spectator) => spectator.id === id)) && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "error", reason: "CPUの操作に失敗しました。対局を終了してやり直してください。" }));
            }
          }
        }
      }, 700));
    }
  }

  private pruneTokens(): void {
    for (const [token, player] of this.tokens) {
      if (!this.lobby.hasPlayer(player.id)) this.tokens.delete(token);
    }
  }
}

export class MatchTable implements DurableObject {
  private readonly sessions = new Map<WebSocket, SessionInfo>();

  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.accept(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private accept(socket: WebSocket): void {
    socket.accept();
    const session: SessionInfo = { playerId: crypto.randomUUID() };
    this.sessions.set(socket, session);

    socket.addEventListener("message", (event) => {
      let message: ClientMessage;
      try {
        message = JSON.parse(String(event.data)) as ClientMessage;
      } catch {
        socket.send(JSON.stringify({ type: "error", reason: "invalid-json" }));
        return;
      }
      this.handleMessage(socket, session, message);
    });

    const cleanup = () => {
      this.sessions.delete(socket);
      this.broadcast({ type: "leave", playerId: session.playerId });
    };
    socket.addEventListener("close", cleanup);
    socket.addEventListener("error", cleanup);

    socket.send(
      JSON.stringify({ type: "welcome", playerId: session.playerId }),
    );
  }

  private handleMessage(
    socket: WebSocket,
    session: SessionInfo,
    message: ClientMessage,
  ): void {
    switch (message.type) {
      case "join":
        this.broadcast({ type: "join", playerId: session.playerId });
        break;
      case "action":
        // TODO: WASM 化した C++ エンジンで打牌・鳴き等を検証し、
        //       検証済みの状態差分のみを配信する。
        this.broadcast({
          type: "action",
          playerId: session.playerId,
          payload: message.payload,
        });
        break;
      default:
        socket.send(
          JSON.stringify({ type: "error", reason: "unknown-message-type" }),
        );
    }
  }

  private broadcast(message: Record<string, unknown>): void {
    const data = JSON.stringify(message);
    for (const socket of this.sessions.keys()) {
      socket.send(data);
    }
  }
}
