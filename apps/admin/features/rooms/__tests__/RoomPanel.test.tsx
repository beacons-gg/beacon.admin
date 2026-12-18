/**
 * The room screen: closed to everyone but an admin its server has confirmed, and then the room's
 * items, players and rules with nothing on it that changes the room.
 */
import { ApiError } from "@beaconsgg/client-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savedServer } from "@/features/servers/__tests__/fixtures";
import { ID, item, MAPLE, roomFixture, YARROW } from "./fixtures";

const A = savedServer("https://alpha.example", { name: "Alpha" });
const known = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const status = vi.hoisted(() => ({ value: {} as { data?: unknown; error?: unknown } }));
const asked = vi.hoisted(() => vi.fn());
const resolveRoom = vi.hoisted(() => vi.fn());

vi.mock("@/features/servers/ServersProvider", () => ({
  ServersProvider: () => null,
  useServers: () => known.value,
}));
vi.mock("@/features/servers/useAdminStatus", async (original) => ({
  ...(await original<typeof import("@/features/servers/useAdminStatus")>()),
  useAdminStatus: (origin: string) => {
    asked(origin);
    return status.value;
  },
}));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  boundedClient: { resolveRoom },
}));
vi.mock("@/features/media", async () => ({
  ImagePreview: (await import("@/features/media/ImagePreview")).ImagePreview,
  mediaUrl: (await import("@/features/media/url")).mediaUrl,
  OwnerLabel: ({ did }: { did: string }) => <span>{did}</span>,
}));

const { RoomPanel } = await import("../RoomPanel");

const refused = (code: number): ApiError =>
  Object.assign(Object.create(ApiError.prototype) as ApiError, { status: code });

function show(props: { origin?: string; id?: string; item?: string } = {}) {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <RoomPanel origin={A.origin} id={ID} {...props} />
    </SWRConfig>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  known.value = { servers: [A], identityChanged: [], checking: [] };
  status.value = { data: {} };
  resolveRoom.mockResolvedValue(roomFixture());
});

describe("who the room screen is for", () => {
  it.each([
    ["is not an admin", { error: refused(403) }, /You are not an admin of Alpha/],
    ["was an admin until now", { data: {}, error: refused(403) }, /You are not an admin of Alpha/],
    [
      "was an admin before the read failed",
      { data: {}, error: new Error("down") },
      /can't confirm/,
    ],
    ["is on a server with no admins", { error: refused(404) }, /You are not an admin of Alpha/],
    ["has not been confirmed yet", {}, /Checking that you are an admin of Alpha/],
    ["could not be checked", { error: new Error("down") }, /can't confirm.*down/],
  ])("reads and shows nothing when the wallet %s", async (_what, value, text) => {
    status.value = value;
    show();
    expect(screen.getByText(text)).toBeTruthy();
    await Promise.resolve();
    expect(resolveRoom).not.toHaveBeenCalled();
  });

  it("asks nothing of a server that isn't saved, whose key changed or is still unchecked", () => {
    show({ origin: "https://evil.example" });
    expect(screen.getByText(/no saved server at/)).toBeTruthy();
    known.value = { servers: [A], identityChanged: [A.origin], checking: [] };
    show();
    expect(screen.getByText(/signing with a different key/)).toBeTruthy();
    known.value = { servers: [A], identityChanged: [], checking: [A.origin] };
    show();
    expect(screen.getByText(/Checking Alpha's identity/)).toBeTruthy();
    expect(asked).not.toHaveBeenCalled();
    expect(resolveRoom).not.toHaveBeenCalled();
  });
});

describe("what the room screen shows", () => {
  const full = roomFixture({
    name: "Pier wall",
    policy: {
      ops: { claim: { role: "contributor" }, take: { role: "owner", games: ["game-b"] } },
      accept: { capacity: 40 },
      grant: { op: "claim", from: "gold", count: 1 },
    },
    state: {
      contents: [item("a", { owner: MAPLE }), item("b", { owner: null })],
      gold: [item("g1", { owner: YARROW })],
      contributors: { [MAPLE]: ["a"] },
      claimed: [],
    },
  });

  it("shows the items with their words, the pools, the players and the rules", async () => {
    resolveRoom.mockResolvedValue(full);
    show();
    expect(await screen.findByText("Pier wall")).toBeTruthy();
    expect(resolveRoom).toHaveBeenCalledWith(A.origin, ID);
    expect(screen.getByText("Contents: 2 of 40")).toBeTruthy();
    expect(screen.getByText("words of a")).toBeTruthy();
    expect(screen.getByText(/doesn't record who put in an item/)).toBeTruthy();
    expect(screen.getByText("Reward pool gold: 0 of 1 left")).toBeTruthy();
    expect(screen.getByText("Players: 2")).toBeTruthy();
    expect(screen.getByText("The player who placed the room")).toBeTruthy();
    expect(screen.getByText("game-b")).toBeTruthy();
  });

  it("offers nothing that changes the room", async () => {
    resolveRoom.mockResolvedValue(full);
    show();
    await screen.findByText("Pier wall");
    expect(screen.queryByRole("button", { name: /remove|delete|block|take|claim/i })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows a game's markup as text, and a picture only from the room's own server", async () => {
    resolveRoom.mockResolvedValue(
      roomFixture({
        state: {
          contents: [
            item("a", {
              birth: {
                text: "<img src=x>",
                media: [{ type: "image", hash: "h1", uris: ["h1@tracker.example"] }],
              },
            }),
          ],
        },
      }),
    );
    const { container } = show();
    expect(await screen.findByText("<img src=x>")).toBeTruthy();
    expect([...container.querySelectorAll("img")].map((i) => i.src)).toEqual([
      "https://alpha.example/media/h1",
    ]);
  });

  it("shows the full image for a lost thumbnail, then says neither loaded and tries again", async () => {
    const media = [
      { type: "image", role: "thumb", hash: "t", uris: ["t@x"] },
      { type: "image", role: "full", hash: "f", uris: ["f@x"] },
    ];
    resolveRoom.mockResolvedValue(
      roomFixture({ state: { contents: [item("a", { birth: { media } })] } }),
    );
    const { container } = show();
    await screen.findByTestId("room-item");
    const img = () => container.querySelector("img");
    expect(img()?.src).toMatch(/\/media\/t$/);
    fireEvent.error(img()!);
    expect(img()?.src).toMatch(/\/media\/f$/);
    fireEvent.error(img()!);
    expect(screen.getByText(/didn't load from this server/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(img()?.src).toMatch(/\/media\/t$/);
  });

  it("opens the thumbnail when the full image is lost", async () => {
    const media = [
      { type: "image", role: "thumb", hash: "t", uris: ["t@x"] },
      { type: "image", role: "full", hash: "f", uris: ["f@x"] },
    ];
    resolveRoom.mockResolvedValue(
      roomFixture({ state: { contents: [item("a", { birth: { media } })] } }),
    );
    show();
    await userEvent.click(await screen.findByRole("button", { name: /full size/ }));
    const img = () => screen.getByRole("dialog").querySelector("img");
    expect(img()?.src).toMatch(/\/media\/f$/);
    fireEvent.error(img()!);
    expect(img()?.src).toMatch(/\/media\/t$/);
  });

  it("says when a sound didn't load, and when a field was cleared", async () => {
    const birth = { name: "Old", media: [{ type: "sound", hash: "s", uris: ["s@x"] }] };
    resolveRoom.mockResolvedValue(
      roomFixture({ state: { contents: [item("a", { birth, state: { name: null } })] } }),
    );
    const { container } = show();
    expect((await screen.findByText("name (now)")).nextSibling?.textContent).toBe("None");
    fireEvent.error(container.querySelector("audio")!);
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.getByText(/didn't load from this server/)).toBeTruthy();
  });

  it("moves to the next phase with the clock, though the room's record is unchanged", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const start = Math.floor(Date.now() / 1000);
    resolveRoom.mockResolvedValue(
      roomFixture({
        policy: {
          ops: {},
          lifecycle: { phases: ["open", "shut"], transitions: { shut: "shutAt" } },
        },
        state: { phase: "open", placedAt: start, shutAt: start + 60 },
      }),
    );
    show();
    const now = () => screen.getByText("now").closest("li")?.textContent;
    await screen.findByText("now");
    expect(now()).toMatch(/^open/);
    act(() => void vi.advanceTimersByTime(70_000));
    expect(now()).toMatch(/^shut/);
    vi.useRealTimers();
  });

  it("shows the linked item first, and says when the room no longer holds it", async () => {
    resolveRoom.mockResolvedValue(full);
    show({ item: "g1" });
    expect(await screen.findByText("Linked item")).toBeTruthy();
    expect(screen.getAllByText("words of g1")).toHaveLength(2);
    show({ item: "gone" });
    expect(await screen.findByText(/no longer holds the item/)).toBeTruthy();
  });

  it("shows a long list in steps", async () => {
    resolveRoom.mockResolvedValue(
      roomFixture({ state: { contents: Array.from({ length: 50 }, (_, i) => item(`i${i}`)) } }),
    );
    show();
    expect(await screen.findAllByTestId("room-item")).toHaveLength(48);
    await userEvent.click(screen.getByRole("button", { name: "Show 2 more (2 left)" }));
    expect(screen.getAllByTestId("room-item")).toHaveLength(50);
  });

  it("says when the room is gone, and keeps the raw record of one it can't read", async () => {
    resolveRoom.mockResolvedValue(null);
    show();
    expect(await screen.findByText(/doesn't have the room/)).toBeTruthy();
    resolveRoom.mockResolvedValue({ id: ID, odd: true });
    show();
    expect(await screen.findByText(/can't read the room's record/)).toBeTruthy();
    expect(screen.getByText("Raw room")).toBeTruthy();
  });
});
