import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";

const fakes = vi.hoisted(() => ({ create: vi.fn(), joinPrivate: vi.fn() }));
vi.mock("./useLobby", () => ({
  debugPlayerNumber: () => null,
  useLobby: () => ({
    player: { id: "host", name: "Host" }, rooms: [], game: null, stack: null,
    connected: true, connecting: false, error: "", create: fakes.create, joinPrivate: fakes.joinPrivate,
  }),
}));
vi.mock("./bgm", () => ({ startBgm: () => () => {} }));
vi.mock("./device", () => ({ useBrowserDevice: () => ({ kind: "desktop" }) }));

import App from "./App";

function label(renderer: ReactTestRenderer, text: string): ReactTestInstance {
  return renderer.root.findAllByType("label").find((item) => item.children[0] === text)!;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("configures private creation and submits player or spectator credentials", () => {
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === "shigers-room-name" ? "Room" : null, setItem: vi.fn() });
  let renderer!: ReactTestRenderer;
  act(() => { renderer = create(createElement(App)); });
  const visibility = label(renderer, "公開範囲").findByType("select");
  expect(visibility.props.value).toBe("public");
  act(() => { visibility.props.onChange({ target: { value: "private" } }); });
  const creationPassword = renderer.root.findAllByType("label").filter((item) => item.children[0] === "パスワード")[1].findByType("input");
  const createButton = renderer.root.findAllByType("button").find((button) => button.findAllByType("span").some((span) => span.children.includes("対局ルームを作成")))!;
  expect(createButton.props.disabled).toBe(true);
  act(() => { creationPassword.props.onChange({ target: { value: "test-password" } }); });
  const spectatorSetting = renderer.root.findAllByType("label").find((item) => item.children.includes("観客にもパスワードを要求"))!.findByType("input");
  expect(spectatorSetting.props.checked).toBe(false);
  act(() => { spectatorSetting.props.onChange({ target: { checked: true } }); });
  act(() => { createButton.props.onClick(); });
  expect(fakes.create.mock.calls[0][5]).toEqual({ password: "test-password", spectatorPasswordRequired: true });

  act(() => { label(renderer, "参加コード").findByType("input").props.onChange({ target: { value: "ABCD" } }); });
  const joinPassword = renderer.root.findAllByType("label").filter((item) => item.children[0] === "パスワード")[0].findByType("input");
  act(() => { joinPassword.props.onChange({ target: { value: "test-password" } }); });
  const form = renderer.root.findByType("form");
  act(() => { form.props.onSubmit({ preventDefault() {} }); });
  expect(fakes.joinPrivate).toHaveBeenLastCalledWith("ABCD", "test-password", "player");
  act(() => { label(renderer, "参加方法").findByType("select").props.onChange({ target: { value: "spectator" } }); });
  act(() => { joinPassword.props.onChange({ target: { value: "" } }); });
  expect(joinPassword.props.required).toBe(false);
  act(() => { form.props.onSubmit({ preventDefault() {} }); });
  expect(fakes.joinPrivate).toHaveBeenLastCalledWith("ABCD", "", "spectator");
  act(() => { renderer.unmount(); });
});

it("defaults public rooms to player-only passwords and permits changing both roles", () => {
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === "shigers-room-name" ? "Room" : null, setItem: vi.fn() });
  let renderer!: ReactTestRenderer;
  act(() => { renderer = create(createElement(App)); });
  const playerSetting = renderer.root.findAllByType("label").find((item) => item.children.includes("プレイヤーにパスワードを要求"))!.findByType("input");
  const spectatorSetting = renderer.root.findAllByType("label").find((item) => item.children.includes("観客にもパスワードを要求"))!.findByType("input");
  const createButton = renderer.root.findAllByType("button").find((button) => button.findAllByType("span").some((span) => span.children.includes("対局ルームを作成")))!;
  expect(playerSetting.props.checked).toBe(true);
  expect(spectatorSetting.props.checked).toBe(false);
  expect(createButton.props.disabled).toBe(true);
  const creationPassword = renderer.root.findAllByType("label").filter((item) => item.children[0] === "パスワード")[1].findByType("input");
  act(() => { creationPassword.props.onChange({ target: { value: "test-password" } }); });
  act(() => { createButton.props.onClick(); });
  expect(fakes.create.mock.calls[0][6]).toEqual({ password: "test-password", playerPasswordRequired: true, spectatorPasswordRequired: false });
  act(() => { playerSetting.props.onChange({ target: { checked: false } }); });
  expect(createButton.props.disabled).toBe(false);
  act(() => { createButton.props.onClick(); });
  expect(fakes.create.mock.calls[1][6]).toEqual({ password: "", playerPasswordRequired: false, spectatorPasswordRequired: false });
  act(() => { spectatorSetting.props.onChange({ target: { checked: true } }); });
  act(() => { createButton.props.onClick(); });
  expect(fakes.create.mock.calls[2][6]).toEqual({ password: "test-password", playerPasswordRequired: false, spectatorPasswordRequired: true });
  act(() => { renderer.unmount(); });
});
