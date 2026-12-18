import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { Lobby } from "../../server/src/lobby";
import ChatPanel from "./ChatPanel";
import { CHAT_MAX_LENGTH, M_LEAGUE_DEFAULTS, type ChatPermission } from "./tableSettings";

function setup(playerChat: ChatPermission, spectatorChat: ChatPermission, mode: "combo" | "stack" = "combo") {
  const lobby = new Lobby();
  for (const id of ["host", "guest", "watcher", "outsider"]) lobby.register(id, id);
  const settings = { ...M_LEAGUE_DEFAULTS, playerChat, spectatorChat };
  expect(lobby.create("host", "room", "Room", settings, mode, mode === "combo" ? 2 : 3, undefined)).toBeUndefined();
  lobby.join("guest", "room");
  if (mode === "stack") {
    lobby.register("third", "third");
    lobby.join("third", "room");
  }
  lobby.join("watcher", "room", "spectator");
  return lobby;
}

describe("chat permissions", () => {
  it.each(["send", "view", "none"] as const)("enforces %s independently for players and spectators", (permission) => {
    for (const role of ["player", "spectator"] as const) {
      const lobby = setup(role === "player" ? permission : "send", role === "spectator" ? permission : "send");
      expect(lobby.sendChat("host", "before start")).toBeDefined();
      expect(lobby.start("host")).toBeUndefined();
      const restricted = role === "player" ? "host" : "watcher";
      const allowed = role === "player" ? "watcher" : "host";
      expect(lobby.sendChat(allowed, "hello")).toBeUndefined();
      expect(lobby.chatView(restricted)?.messages.map((message) => message.text) ?? null)
        .toEqual(permission === "none" ? null : ["hello"]);
      expect(lobby.sendChat(restricted, "reply") === undefined).toBe(permission === "send");
      expect(lobby.chatView("outsider")).toBeNull();
      expect(lobby.sendChat("outsider", "intrusion")).toBeDefined();
    }
  });

  it("validates text and settings, bounds history, and clears it after a game", () => {
    const lobby = setup("send", "send");
    expect(lobby.start("host")).toBeUndefined();
    for (const text of ["", "  ", "x".repeat(CHAT_MAX_LENGTH + 1), null, 123]) {
      expect(lobby.sendChat("host", text)).toBeDefined();
    }
    expect(lobby.sendChat("watcher", ` ${"x".repeat(CHAT_MAX_LENGTH - 2)} `)).toBeUndefined();
    expect(lobby.chatView("host")!.messages[0]).toMatchObject({ name: "watcher", role: "spectator", text: "x".repeat(CHAT_MAX_LENGTH - 2) });
    for (let i = 0; i < 101; i++) expect(lobby.sendChat("host", String(i))).toBeUndefined();
    expect(lobby.chatView("host")!.messages).toHaveLength(100);
    expect(lobby.chatView("host")!.messages[0].text).toBe("1");
    lobby.leave("guest");
    expect(lobby.chatView("host")).toBeNull();
    lobby.register("new", "new");
    lobby.join("new", "room");
    lobby.start("host");
    expect(lobby.chatView("host")!.messages).toEqual([]);
    const another = new Lobby();
    another.register("x", "x");
    expect(another.create("x", "r", "R", { ...M_LEAGUE_DEFAULTS, playerChat: "invalid" }, "combo", 2, undefined)).toBeDefined();
  });

  it("works throughout hand stacking and restores history after reconnect", () => {
    const lobby = setup("send", "view", "stack");
    lobby.start("host");
    expect(lobby.sendChat("host", "stacking")).toBeUndefined();
    lobby.disconnect("watcher");
    lobby.sendChat("guest", "while away");
    expect(lobby.restore("watcher")).toBe(true);
    expect(lobby.chatView("watcher")!.messages.map((message) => message.text)).toEqual(["stacking", "while away"]);
  });

  it("keeps history after dealing and clears it when a stack game ends or a player leaves", () => {
    vi.useFakeTimers();
    try {
      const lobby = setup("send", "send", "stack");
      lobby.start("host");
      lobby.sendChat("host", "hello");
      for (const id of ["host", "guest", "third"]) expect(lobby.confirmStack(id, 0)).toBeUndefined();
      vi.advanceTimersByTime(3 * 4 * 800);
      expect(lobby.gameView("host")).not.toBeNull();
      expect(lobby.chatView("host")!.messages[0].text).toBe("hello");
      lobby.leave("guest");
      expect(lobby.gameView("host")).toBeNull();
      expect(lobby.stackView("host")).toBeNull();
      expect(lobby.chatView("host")).toBeNull();

      const ended = setup("send", "send", "stack");
      ended.start("host");
      ended.sendChat("host", "hello");
      for (const id of ["host", "guest", "third"]) ended.confirmStack(id, 0);
      vi.advanceTimersByTime(3 * 4 * 800);
      expect(ended.end("host")).toBeUndefined();
      expect(ended.chatView("host")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

it("renders and submits chat only with the appropriate permission", () => {
  const chat = { roomId: "room", messages: [{ id: "1", name: "Watcher", role: "spectator" as const, text: "<hello>" }] };
  const onSend = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
  const props = { chat, connected: true, onSend };
  expect(renderToStaticMarkup(createElement(ChatPanel, { ...props, permission: "none" }))).toBe("");
  const readOnly = renderToStaticMarkup(createElement(ChatPanel, { ...props, permission: "view" }));
  expect(readOnly).toContain("閲覧のみ");
  expect(readOnly).toContain("&lt;hello&gt;");
  expect(readOnly).not.toContain("<input");
  let renderer!: ReturnType<typeof create>;
  act(() => { renderer = create(createElement(ChatPanel, { ...props, permission: "send" })); });
  act(() => { renderer.root.findByType("input").props.onChange({ target: { value: "Hello" } }); });
  act(() => { renderer.root.findByType("form").props.onSubmit({ preventDefault() {} }); });
  expect(onSend).toHaveBeenCalledWith("Hello");
  expect(renderer.root.findByType("input").props.value).toBe("Hello");
  act(() => { renderer.root.findByType("form").props.onSubmit({ preventDefault() {} }); });
  expect(renderer.root.findByType("input").props.value).toBe("");
  act(() => { renderer.unmount(); });
});
