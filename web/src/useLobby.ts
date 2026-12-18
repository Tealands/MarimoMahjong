import { useEffect, useRef, useState } from "react";
import type { ChatView, Player, Room } from "../../server/src/lobby";
import type { TableSettings } from "./tableSettings";
import type { ModeId } from "./modes";
import type { ComboView } from "../../server/src/combo";
import type { StackView } from "../../server/src/stack";
import { gameSounds, playSounds } from "./sounds";
import type { BotKind } from "../../server/src/bot";
import type { PrivateRoomOptions, PublicRoomOptions } from "./privateRoom";

type ServerMessage =
  | { type: "registered"; player: Player; token: string }
  | { type: "rooms"; rooms: Room[] }
  | { type: "game"; game: ComboView | null }
  | { type: "stack"; stack: StackView | null }
  | { type: "chat"; chat: ChatView | null }
  | { type: "error"; reason: string; code?: string };

const RESUME_KEY = "shigers-combo-resume";

export function debugPlayerNumber(name: string) {
  return /^shigers-debug-player-([1-4])$/.exec(name)?.[1] ?? null;
}

export function resumeKeyForWindow(name: string) {
  return debugPlayerNumber(name) ? `${RESUME_KEY}-${name}` : RESUME_KEY;
}

export function useLobby() {
  const resumeKey = resumeKeyForWindow(typeof window === "undefined" ? "" : window.name);
  const socketRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(null);
  const gameRef = useRef<ComboView | null>(null);
  const stackRef = useRef<StackView | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [player, setPlayer] = useState<Player | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [game, setGame] = useState<ComboView | null>(null);
  const [stack, setStack] = useState<StackView | null>(null);
  const [chat, setChat] = useState<ChatView | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");

  function connect(name?: string, resumeToken?: string) {
    if (socketRef.current) return;
    setError("");
    setConnecting(true);
    const configuredUrl = import.meta.env.VITE_LOBBY_WS_URL?.trim();
    const socketUrl = configuredUrl
      ? configuredUrl
      : (() => {
          const protocol = location.protocol === "https:" ? "wss:" : "ws:";
          return `${protocol}//${location.host}/lobby/ws`;
        })();
    const socket = new WebSocket(socketUrl);
    let registered = false;
    let expired = false;
    let skipResumeSounds = Boolean(resumeToken);
    socketRef.current = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "register", name, token: resumeToken }));
    socket.onmessage = (event: MessageEvent<string>) => {
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.type === "registered") {
        registered = true;
        tokenRef.current = message.token;
        setPlayer(message.player);
        setConnected(true);
        setConnecting(false);
        setError("");
      } else if (message.type === "rooms") {
        setRooms(message.rooms);
      } else if (message.type === "game") {
        if (skipResumeSounds) skipResumeSounds = false;
        else playSounds(...gameSounds(gameRef.current, message.game));
        gameRef.current = message.game;
        setGame(message.game);
        if (message.game && tokenRef.current) sessionStorage.setItem(resumeKey, tokenRef.current);
        else if (!stackRef.current) sessionStorage.removeItem(resumeKey);
      } else if (message.type === "stack") {
        stackRef.current = message.stack;
        setStack(message.stack);
        if (message.stack && tokenRef.current) sessionStorage.setItem(resumeKey, tokenRef.current);
        else if (!gameRef.current) sessionStorage.removeItem(resumeKey);
      } else if (message.type === "chat") {
        setChat(message.chat);
      } else if (message.type === "error") {
        setError(message.reason);
        if (message.code === "session-expired") {
          expired = true;
          sessionStorage.removeItem(resumeKey);
        }
        if (!registered && socket.readyState === WebSocket.OPEN) socket.close();
      }
    };
    socket.onclose = () => {
      if (socketRef.current !== socket) return;
      socketRef.current = null;
      setConnected(false);
      const token = sessionStorage.getItem(resumeKey);
      if (!expired && token && (gameRef.current || stackRef.current || resumeToken)) {
        setError("接続が切れました。再接続しています。");
        timerRef.current = setTimeout(() => connect(undefined, token), 1500);
        return;
      }
      setConnecting(false);
      setPlayer(null);
      setRooms([]);
      gameRef.current = null;
      stackRef.current = null;
      setGame(null);
      setStack(null);
      setChat(null);
      setError((current) => current || "サーバーとの接続が切れました。もう一度参加してください。");
    };
  }

  useEffect(() => {
    const token = sessionStorage.getItem(resumeKey);
    if (token) connect(undefined, token);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.close();
    };
  }, []);

  function send(message: object) {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      setError("サーバーに接続されていません。");
      return false;
    }
    setError("");
    socket.send(JSON.stringify(message));
    return true;
  }

  return {
    player, rooms, game, stack, chat, connecting, connected, error, connect,
    create: (name: string, settings: TableSettings, mode: ModeId, capacity: number, raiseStake?: number, privateRoom?: PrivateRoomOptions, publicAccess?: PublicRoomOptions) =>
      send({ type: "create", name, settings, mode, capacity, raiseStake, privateRoom, publicAccess }),
    join: (roomId: string, role: "player" | "spectator", password?: string) => send({ type: "join", roomId, role, password }),
    joinPrivate: (inviteCode: string, password: string, role: "player" | "spectator") => send({ type: "joinPrivate", inviteCode, password, role }),
    setSpectatorPerspective: (perspective: number | "all") => send({ type: "spectatorPerspective", perspective }),
    sendChat: (text: string) => send({ type: "chat", text }),
    addBot: (kind: BotKind) => send({ type: "addBot", kind }),
    removeBot: (botId: string) => send({ type: "removeBot", botId }),
    leave: () => send({ type: "leave" }),
    start: () => send({ type: "start" }),
    stackSwap: (from: number, to: number, revision: number) => send({ type: "stackSwap", from, to, revision }),
    stackConfirm: (revision: number) => send({ type: "stackConfirm", revision }),
    stackTick: () => send({ type: "stackTick" }),
    discard: (index: number, revision: number, riichi = false, openRiichi = false) => send({ type: "discard", index, revision, riichi, openRiichi }),
    call: (seat: number, choice: number | null, revision: number) => send({ type: "call", seat, choice, revision }),
    kan: (kind: "ankan" | "kakan", tile: number, revision: number) => send({ type: "kan", kind, tile, revision }),
    kita: (revision: number) => send({ type: "kita", revision }),
    tsumo: (revision: number) => send({ type: "tsumo", revision }),
    abortNineTerminals: (revision: number) => send({ type: "abortNineTerminals", revision }),
    revealOpenTile: (index: number, revision: number) => send({ type: "revealOpenTile", index, revision }),
    end: () => send({ type: "end" }),
    continueHonki: (revision: number) => send({ type: "continueHonki", revision }),
    nextHand: (revision: number, raiseStake?: number) => send({ type: "nextHand", revision, raiseStake }),
  };
}
