import { expect, it, vi } from "vitest";
import { LobbyServer } from "../../server/src/index";
import { M_LEAGUE_DEFAULTS } from "./tableSettings";

it("schedules automatic play without waiting for another client message", () => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  const server = new LobbyServer();
  const lobby = server.lobby;
  try {
    lobby.register("a", "Alice");
    lobby.register("b", "Bob");
    lobby.create("a", "room", "Room", { ...M_LEAGUE_DEFAULTS, timeLimitEnabled: true, timeLimitSeconds: 30 }, "combo", 2, undefined);
    lobby.join("b", "room");
    lobby.start("a");
    server.broadcast();
    vi.advanceTimersByTime(29_999);
    expect(lobby.gameView("a").seats[0].discards).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(lobby.gameView("a").seats[0].discards).toHaveLength(1);
  } finally {
    if (server.gameTimer !== null) clearTimeout(server.gameTimer);
    vi.useRealTimers();
  }
});
