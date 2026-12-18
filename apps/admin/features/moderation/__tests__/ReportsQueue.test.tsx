import { REPORTS_MARKER, type AdminReport } from "@beaconsgg/protocol-types";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { savedServer, WALLET } from "@/features/servers/__tests__/fixtures";
import { ADMIN, OTHER_REPORTER, PLAYER, reportFixture, ROOM, SCOUT_OWNER } from "./fixtures";

/*
 * The report queue as an operator meets it on the Moderation screen: open reports grouped by
 * target with their snapshot, the one action each target takes and then the resolve, a resolve that
 * failed after the action sent again alone, the resolved reports, and a server too old for reports.
 * The signed calls are stubbed; the gate and the panel run for real.
 */

const api = vi.hoisted(() => ({
  fetchReports: vi.fn(),
  resolveReports: vi.fn(),
  removeRoom: vi.fn(),
  blocklistAdd: vi.fn(),
  blocklistFetch: vi.fn(),
  blocklistRemove: vi.fn(),
  removeMedia: vi.fn(),
  wholeCase: vi.fn(),
}));
const servers = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));

vi.mock("../api", async (original) => ({
  ...(await original<typeof import("../api")>()),
  fetchReports: api.fetchReports,
  resolveReports: api.resolveReports,
  removeRoom: api.removeRoom,
  blocklistAdd: api.blocklistAdd,
  blocklistFetch: api.blocklistFetch,
  blocklistRemove: api.blocklistRemove,
  wholeCase: api.wholeCase,
}));
vi.mock("@/features/media", () => ({
  removeMedia: api.removeMedia,
  mediaUrl: (origin: string, hash: string) => `${origin}/media/${hash}`,
  // A profile-less account, as the real label shows one: the DID, with the DID as its title.
  OwnerLabel: ({ did }: { did: string }) => <span title={did}>{did}</span>,
}));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/features/servers/ServersProvider", () => ({
  ServersProvider: () => null,
  useServers: () => servers.value,
}));
vi.mock("@/features/wallet", () => ({
  useWallet: () => ({ status: "unlocked", wallet: WALLET }),
}));

const { ModerationPanel } = await import("../ModerationPanel");
const { REPORTS_NEEDS } = await import("../ReportsQueue");

const SERVER = savedServer("https://alpha.example", { capabilities: [REPORTS_MARKER] });
const room = { type: "room", room: ROOM } as const;

function useServer(server: ReturnType<typeof savedServer>): void {
  servers.value = {
    servers: [server],
    activeServer: server,
    targets: [server],
    identityChanged: [],
    checking: [],
  };
}

/** The server's open reports, the latest filed first, and its resolved ones. */
function serve(open: AdminReport[], resolved: AdminReport[] = []): void {
  api.fetchReports.mockImplementation(
    (_origin: string, _wallet: unknown, params: { state?: string }) =>
      Promise.resolve({ reports: params.state === "resolved" ? resolved : open }),
  );
}

function renderPanel(): void {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ModerationPanel />
    </SWRConfig>,
  );
}

/** The case on screen whose target id starts with `id`. */
async function caseFor(text: string | RegExp): Promise<HTMLElement> {
  await screen.findAllByTestId("report-case");
  const found = screen
    .getAllByTestId("report-case")
    .find((el) => within(el).queryAllByText(text).length > 0);
  if (!found) throw new Error(`no case shows ${String(text)}`);
  return found;
}

/** Open the case's action, then confirm it in the dialog. */
async function confirmAction(scope: HTMLElement, trigger: string, confirm: string): Promise<void> {
  await userEvent.click(within(scope).getByRole("button", { name: trigger }));
  const dialog = await screen.findByRole("alertdialog");
  await userEvent.click(within(dialog).getByRole("button", { name: confirm }));
}

const roomReports = [
  reportFixture({
    target: room,
    reason: "hate",
    note: "slurs in the room name",
    filedAt: "2026-11-20T12:00:00.000Z",
    snapshot: {
      name: "<script>alert(1)</script>",
      type: "quest",
      location: { lat: 51.5, lng: -0.12 },
      _omitted: ["policy"],
    },
  }),
  reportFixture({
    target: room,
    reason: "spam",
    reporter: OTHER_REPORTER,
    filedAt: "2026-11-20T11:00:00.000Z",
  }),
];
const playerReport = reportFixture({
  target: { type: "player", did: PLAYER },
  reason: "cheating",
  game: "vestige",
  filedAt: "2026-11-20T09:00:00.000Z",
  snapshot: { displayName: "Speedy" },
});

beforeEach(() => {
  vi.clearAllMocks();
  useServer(SERVER);
  api.blocklistFetch.mockResolvedValue([]);
  api.removeRoom.mockResolvedValue(true);
  api.removeMedia.mockResolvedValue(true);
  api.blocklistAdd.mockResolvedValue(undefined);
  api.resolveReports.mockResolvedValue(2);
  // After a resolve the queue reads each resolved target again: by default nothing is left open.
  api.wholeCase.mockResolvedValue([]);
  serve([...roomReports, playerReport]);
});

describe("the open reports", () => {
  it("groups the reports by target and shows each report and the snapshot as text", async () => {
    renderPanel();
    const roomCase = await caseFor("Room");
    expect(screen.getAllByTestId("report-case")).toHaveLength(2);
    expect(within(roomCase).getByText("2 reports")).toBeTruthy();
    expect(within(roomCase).getByText("hate")).toBeTruthy();
    expect(within(roomCase).getByText("spam")).toBeTruthy();
    expect(within(roomCase).getByText("slurs in the room name")).toBeTruthy();
    expect(within(roomCase).getAllByText(/in scout/)).toHaveLength(2);

    // The room's name is text: no script element is made from it.
    expect(within(roomCase).getByText("<script>alert(1)</script>")).toBeTruthy();
    expect(document.querySelector("script")).toBeNull();
    expect(within(roomCase).getByText("51.50000, -0.12000")).toBeTruthy();
    expect(within(roomCase).getByText("Left out of the snapshot: policy.")).toBeTruthy();

    const playerCase = await caseFor("Player");
    expect(within(playerCase).getByText("1 report")).toBeTruthy();
    expect(within(playerCase).getByText("Speedy")).toBeTruthy();
    expect(within(playerCase).getByText(/in vestige/)).toBeTruthy();
    expect(api.fetchReports).toHaveBeenCalledWith(SERVER.origin, WALLET, {
      state: "open",
      limit: 50,
    });
  });

  it("links a reported room, and a reported item in its room, to the room screen", async () => {
    serve([
      reportFixture({ target: room }),
      reportFixture({ target: { type: "item", room: ROOM, unique: "sword" } }),
      reportFixture({ target: { type: "player", did: PLAYER } }),
    ]);
    renderPanel();
    const link = async (text: string) =>
      within(await caseFor(text))
        .queryByRole("link", { name: "View room" })
        ?.getAttribute("href");
    const address = `/room?${new URLSearchParams({ server: SERVER.origin, id: ROOM })}`;
    expect(await link("Room")).toBe(address);
    expect(await link("Item")).toBe(`${address}&item=sword`);
    expect(await link("Player")).toBeUndefined();
  });

  it("offers the one action REPORT_ACTION_FOR names for each target", async () => {
    serve([
      reportFixture({ target: room }),
      reportFixture({ target: { type: "item", room: ROOM, unique: "sword" } }),
      reportFixture({
        target: { type: "media", hash: "abc123" },
        snapshot: { type: "image/webp", size: 2048 },
      }),
      reportFixture({ target: { type: "player", did: PLAYER } }),
      reportFixture({ target: { type: "scout", unique: "s1" }, snapshot: { owner: SCOUT_OWNER } }),
    ]);
    renderPanel();
    const actions = async (text: string) =>
      within(await caseFor(text))
        .getAllByRole("button")
        .map((b) => b.textContent)
        .filter((t) => t !== "Load every report" && !t?.startsWith("did:key"));
    expect(await actions("Room")).toContain("Remove room");
    expect(await actions("Item")).toContain("Remove room");
    expect(await actions("Media")).toContain("Remove media");
    expect(await actions("Player")).toContain("Block player");
    expect(await actions("Scout")).toContain("Block owner");

    const media = await caseFor("Media");
    expect(within(media).getByRole("img").getAttribute("src")).toBe(
      `${SERVER.origin}/media/abc123`,
    );
    expect(within(media).getByText("2 KB")).toBeTruthy();
  });

  it("removes the room after a confirmation, then resolves up to the newest report shown", async () => {
    renderPanel();
    const roomCase = await caseFor("Room");
    await userEvent.type(within(roomCase).getByRole("textbox"), "spam room");
    await confirmAction(roomCase, "Remove room", "Remove");

    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.removeRoom).toHaveBeenCalledWith(SERVER.origin, WALLET, ROOM, "spam room");
    expect(api.resolveReports).toHaveBeenCalledWith(
      SERVER.origin,
      WALLET,
      {
        target: room,
        outcome: "actioned",
        action: "roomRemoved",
        filedBefore: "2026-11-20T12:00:00.000Z",
        note: "spam room",
      },
      expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
    );
    expect(api.removeRoom.mock.invocationCallOrder[0]).toBeLessThan(
      api.resolveReports.mock.invocationCallOrder[0]!,
    );
    // The resolved case leaves the loaded queue in place: nothing is read again.
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(1));
    expect(api.fetchReports).toHaveBeenCalledTimes(1);
  });

  it("removes an item's room and resolves the room, so its items' reports close too", async () => {
    const item = { type: "item", room: ROOM, unique: "sword" } as const;
    serve([
      reportFixture({ target: item, filedAt: "2026-11-20T12:00:00.000Z" }),
      reportFixture({ target: room, filedAt: "2026-11-20T11:00:00.000Z" }),
      playerReport,
    ]);
    renderPanel();
    await confirmAction(await caseFor("Item"), "Remove room", "Remove");

    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.removeRoom).toHaveBeenCalledWith(SERVER.origin, WALLET, ROOM, undefined);
    expect(api.resolveReports.mock.calls[0]?.[2]).toEqual({
      target: room,
      outcome: "actioned",
      action: "roomRemoved",
      filedBefore: "2026-11-20T12:00:00.000Z",
    });
    // The room's case and the item's case both leave the queue. The player's stays.
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(1));
    expect(await caseFor("Player")).toBeTruthy();
  });

  it("keeps a case a refile kept open, with the refiled report, after a resolve", async () => {
    // The second room report is refiled after the queue loaded it: the server keeps it open, and
    // the loaded copy still carries the old time, which is before filedBefore.
    const refiled = { ...roomReports[1]!, reason: "violence", filedAt: "2026-11-20T12:30:00.000Z" };
    api.wholeCase.mockResolvedValue([refiled]);
    renderPanel();
    const roomCase = await caseFor("Room");
    await userEvent.click(within(roomCase).getByRole("button", { name: "Dismiss" }));

    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.resolveReports.mock.calls[0]?.[2]).toMatchObject({
      filedBefore: "2026-11-20T12:00:00.000Z",
    });
    await waitFor(() => expect(api.wholeCase).toHaveBeenCalledWith(SERVER.origin, WALLET, room));
    // The case stays, at the top, with the refiled report alone and its new reason.
    const kept = await caseFor("violence");
    expect(within(kept).getByText("1 report")).toBeTruthy();
    expect(within(kept).queryByText("hate")).toBeNull();
    expect(screen.getAllByTestId("report-case")[0]).toBe(kept);
    expect(screen.getAllByTestId("report-case")).toHaveLength(2);
  });

  it("reads only the resolved target again, so a cascaded item's case leaves with the room", async () => {
    const item = { type: "item", room: ROOM, unique: "sword" } as const;
    serve([...roomReports, reportFixture({ target: item }), playerReport]);
    renderPanel();
    await confirmAction(await caseFor("Room"), "Remove room", "Remove");

    await waitFor(() => expect(api.wholeCase).toHaveBeenCalledWith(SERVER.origin, WALLET, room));
    expect(api.wholeCase).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(1));
    expect(await caseFor("Player")).toBeTruthy();
  });

  it("tells the operator before the re-read answers, then puts back what is still open", async () => {
    let answer!: (open: AdminReport[]) => void;
    api.wholeCase.mockReturnValue(new Promise<AdminReport[]>((r) => (answer = r)));
    renderPanel();
    await userEvent.click(within(await caseFor("Room")).getByRole("button", { name: "Dismiss" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 reports resolved"));
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(1));
    expect(api.wholeCase).toHaveBeenCalledTimes(1);

    const refiled: AdminReport = {
      ...roomReports[1]!,
      reason: "violence",
      filedAt: "2026-11-20T12:30:00.000Z",
    };
    answer([refiled]);
    expect(await caseFor("violence")).toBeTruthy();
    expect(screen.getAllByTestId("report-case")).toHaveLength(2);
  });

  it("drops a re-read that a later resolve on the same target overtook", async () => {
    // An older report on the same room sits on the next page, so the room's case comes back after
    // the first resolve once that page loads, and the operator resolves the room again.
    const older = reportFixture({ target: room, filedAt: "2026-11-19T00:00:00.000Z" });
    api.fetchReports.mockImplementation((_o: string, _w: unknown, params: { cursor?: string }) =>
      Promise.resolve(
        params.cursor ? { reports: [older] } : { reports: roomReports, nextCursor: "p2" },
      ),
    );
    let first!: (open: AdminReport[]) => void;
    api.wholeCase
      .mockReturnValueOnce(new Promise<AdminReport[]>((r) => (first = r)))
      .mockResolvedValue([]);
    renderPanel();
    await userEvent.click(within(await caseFor("Room")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(api.wholeCase).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await userEvent.click(within(await caseFor("Room")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(api.wholeCase).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryAllByTestId("report-case")).toHaveLength(0));

    // The first re-read answers last, with a report the second resolve closed: it stays closed.
    first([{ ...roomReports[0]!, filedAt: "2026-11-20T12:30:00.000Z" }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryAllByTestId("report-case")).toHaveLength(0);
  });

  it("dismisses a case without acting, up to the newest report the queue loaded", async () => {
    renderPanel();
    const playerCase = await caseFor("Player");
    await userEvent.click(within(playerCase).getByRole("button", { name: "Dismiss" }));

    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.resolveReports.mock.calls[0]?.[2]).toEqual({
      target: { type: "player", did: PLAYER },
      outcome: "dismissed",
      // The room's report is the newest loaded, so a report the operator saw there closes too.
      filedBefore: "2026-11-20T12:00:00.000Z",
    });
    expect(api.blocklistAdd).not.toHaveBeenCalled();
  });

  it("blocks a scout's owner and resolves the owner as a player, closing their scouts' reports", async () => {
    serve([
      reportFixture({ target: { type: "scout", unique: "s1" }, snapshot: { owner: SCOUT_OWNER } }),
      playerReport,
    ]);
    renderPanel();
    await confirmAction(await caseFor("Scout"), "Block owner", "Block");
    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.blocklistAdd).toHaveBeenCalledWith(SERVER.origin, WALLET, SCOUT_OWNER, undefined);
    expect(api.resolveReports.mock.calls[0]?.[2]).toMatchObject({
      target: { type: "player", did: SCOUT_OWNER },
      outcome: "actioned",
      action: "playerBlocked",
    });
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(1));

    await confirmAction(await caseFor("Player"), "Block player", "Block");
    await waitFor(() => expect(api.blocklistAdd).toHaveBeenCalledTimes(2));
    expect(api.blocklistAdd).toHaveBeenLastCalledWith(SERVER.origin, WALLET, PLAYER, undefined);
  });

  it("shows the server's refusal and resolves nothing when the action is refused", async () => {
    api.blocklistAdd.mockRejectedValue(new ApiError(400, "admin accounts cannot be blocked"));
    renderPanel();
    await confirmAction(await caseFor("Player"), "Block player", "Block");
    expect(await screen.findByText(/admin accounts cannot be blocked/)).toBeTruthy();
    expect(api.resolveReports).not.toHaveBeenCalled();
  });

  it("offers to send a failed resolve again alone, without removing the room twice", async () => {
    api.resolveReports
      .mockRejectedValueOnce(new ApiError(400, "the server is busy"))
      .mockResolvedValue(2);
    renderPanel();
    const roomCase = await caseFor("Room");
    await confirmAction(roomCase, "Remove room", "Remove");

    expect(
      await within(roomCase).findByText(/The room is removed, but the reports are still open\./),
    ).toBeTruthy();
    expect(within(roomCase).getByText(/the server is busy/)).toBeTruthy();
    // The action buttons wait for the resolve.
    expect(
      (within(roomCase).getByRole("button", { name: "Remove room" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    await userEvent.click(within(roomCase).getByRole("button", { name: "Resolve the reports" }));
    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(2));
    expect(api.removeRoom).toHaveBeenCalledTimes(1);
    const [first, second] = api.resolveReports.mock.calls;
    expect(second?.[2]).toEqual(first?.[2]);
    // The same nonce, so a resolve whose reply was lost answers what it already did.
    expect(second?.[3]).toBe(first?.[3]);
  });

  it("skips the block of an account already blocked, keeps its entry and still resolves", async () => {
    api.blocklistFetch.mockResolvedValue([
      { did: PLAYER, reason: "earlier", addedBy: "admin", addedAt: "2026-10-01T00:00:00.000Z" },
    ]);
    renderPanel();
    await confirmAction(await caseFor("Player"), "Block player", "Block");

    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.blocklistAdd).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith(expect.stringMatching(/already blocked/));
    expect(api.resolveReports.mock.calls[0]?.[2]).toMatchObject({
      target: { type: "player", did: PLAYER },
      action: "playerBlocked",
    });
  });

  it("lets the operator leave a refused resolve open, showing the refusal", async () => {
    api.resolveReports.mockRejectedValue(new ApiError(400, "the target is wrong"));
    renderPanel();
    const roomCase = await caseFor("Room");
    await confirmAction(roomCase, "Remove room", "Remove");
    await within(roomCase).findByRole("button", { name: "Resolve the reports" });

    await userEvent.click(within(roomCase).getByRole("button", { name: "Leave it open" }));
    expect(within(roomCase).queryByRole("button", { name: "Resolve the reports" })).toBeNull();
    expect(within(roomCase).getByText(/the target is wrong/)).toBeTruthy();
    const dismiss = within(roomCase).getByRole("button", { name: "Dismiss" }) as HTMLButtonElement;
    expect(dismiss.disabled).toBe(false);
  });

  it("keeps the operator's place: a resolve drops rows in place and later pages still load", async () => {
    const older = reportFixture({
      target: { type: "media", hash: "old" },
      filedAt: "2026-11-19T00:00:00.000Z",
    });
    api.fetchReports.mockImplementation((_o: string, _w: unknown, params: { cursor?: string }) =>
      Promise.resolve(
        params.cursor
          ? { reports: [older] }
          : { reports: [...roomReports, playerReport], nextCursor: "page2" },
      ),
    );
    renderPanel();
    await caseFor("Room");
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    await caseFor("Media");

    await userEvent.click(within(await caseFor("Player")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(2));
    expect(await caseFor("Media")).toBeTruthy();
    expect(api.fetchReports).toHaveBeenCalledTimes(2);
  });

  it("blocks a reporter, then offers to dismiss the cases only that reporter filed", async () => {
    const lone = reportFixture({
      target: { type: "media", hash: "m1" },
      reporter: OTHER_REPORTER,
      filedAt: "2026-11-20T08:00:00.000Z",
    });
    const lone2: AdminReport = {
      ...lone,
      id: "01JD0000000000000000000M02",
      target: { type: "media", hash: "m2" },
    };
    // The second case holds another player's report on a page the queue never loaded.
    const hidden = reportFixture({ target: lone2.target, filedAt: "2026-11-01T00:00:00.000Z" });
    serve([...roomReports, playerReport, lone, lone2]);
    api.wholeCase.mockImplementation((_o: string, _w: unknown, target: { hash?: string }) =>
      Promise.resolve(
        target.hash !== "m1" ? [lone2, hidden] : api.resolveReports.mock.calls.length ? [] : [lone],
      ),
    );
    renderPanel();
    const media = (await screen.findAllByTestId("report-case")).find(
      (el) => within(el).queryByText("m1") !== null,
    )!;
    await confirmAction(media, "Block reporter", "Block");

    await waitFor(() =>
      expect(api.blocklistAdd).toHaveBeenCalledWith(
        SERVER.origin,
        WALLET,
        OTHER_REPORTER,
        undefined,
      ),
    );
    const notice = await screen.findByTestId("blocked-reporter");
    // The room case has another player's report too, so only the media case is offered.
    expect(within(notice).getByText(/This reporter alone filed 2 loaded cases\./)).toBeTruthy();
    expect(api.resolveReports).not.toHaveBeenCalled();

    await userEvent.click(within(notice).getByRole("button", { name: "Dismiss the cases" }));
    await waitFor(() => expect(screen.queryByTestId("blocked-reporter")).toBeNull());
    // Each candidate read whole once: the dismissal reuses that read.
    expect(api.wholeCase).toHaveBeenCalledTimes(2);
    // Only the case whose every open report is the reporter's, up to its own newest report.
    expect(api.resolveReports).toHaveBeenCalledTimes(1);
    expect(api.resolveReports.mock.calls[0]?.[2]).toEqual({
      target: { type: "media", hash: "m1" },
      outcome: "dismissed",
      filedBefore: "2026-11-20T08:00:00.000Z",
    });
    // The room, the player and the media file the other player reported stay.
    expect(screen.getAllByTestId("report-case")).toHaveLength(3);
    // The block's toast and one total for the dismissals.
    expect(toast.success).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenLastCalledWith("2 reports resolved");
    expect(toast.info).toHaveBeenCalledWith(
      "The console left 1 case open because other players reported the same targets.",
    );
  });

  it("reads the blocklist into its cache to block, and adds the entry without a second read", async () => {
    renderPanel();
    await confirmAction(await caseFor("Player"), "Block player", "Block");
    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    // One read when the card mounted and one fresh read before the add. None after it.
    expect(api.blocklistFetch).toHaveBeenCalledTimes(2);
    expect(await screen.findByTitle(new RegExp(`^${PLAYER}`))).toBeTruthy();
  });

  it("locks the note while a resolve waits, and the retry sends the note shown", async () => {
    api.resolveReports.mockRejectedValueOnce(new ApiError(400, "busy")).mockResolvedValue(2);
    renderPanel();
    const roomCase = await caseFor("Room");
    const note = () => within(roomCase).getByRole("textbox") as HTMLInputElement;
    await userEvent.type(note(), "slurs");
    await confirmAction(roomCase, "Remove room", "Remove");
    await within(roomCase).findByRole("button", { name: "Resolve the reports" });

    expect(note().disabled).toBe(true);
    expect(note().value).toBe("slurs");
    await userEvent.click(within(roomCase).getByRole("button", { name: "Resolve the reports" }));
    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(2));
    expect(api.resolveReports.mock.calls[1]?.[2]).toMatchObject({ note: "slurs" });
  });

  it("leaves the new list alone when a resolve's reply lands after the view changed", async () => {
    let answer!: (n: number) => void;
    api.resolveReports.mockReturnValue(new Promise<number>((r) => (answer = r)));
    const resolved = reportFixture({
      target: room,
      state: "dismissed",
      filedAt: "2026-11-20T08:00:00.000Z",
      resolution: { action: "none", by: ADMIN, at: "2026-11-21T08:00:00.000Z" },
    });
    serve(roomReports, [resolved]);
    renderPanel();
    await userEvent.click(within(await caseFor("Room")).getByRole("button", { name: "Dismiss" }));
    await userEvent.click(screen.getByRole("button", { name: "Resolved" }));
    expect(await screen.findAllByTestId("resolved-report")).toHaveLength(1);

    answer(2);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("2 reports resolved"));
    expect(screen.getAllByTestId("resolved-report")).toHaveLength(1);
  });

  it("says when a resolve found nothing open, and still drops the case", async () => {
    api.resolveReports.mockResolvedValue(0);
    renderPanel();
    await userEvent.click(within(await caseFor("Player")).getByRole("button", { name: "Dismiss" }));
    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "Nothing was open on this target. Another admin may have resolved it.",
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getAllByTestId("report-case")).toHaveLength(1));
  });

  it("says more reports wait on later pages when every loaded one is resolved", async () => {
    api.fetchReports.mockResolvedValue({ reports: [playerReport], nextCursor: "page2" });
    renderPanel();
    await userEvent.click(within(await caseFor("Player")).getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByText(/Every loaded report is resolved\. Load more/)).toBeTruthy();
    expect(screen.queryByText("No open reports.")).toBeNull();
    expect(screen.getByRole("button", { name: "Load more" })).toBeTruthy();
  });

  it("starts afresh on another server, without the last one's notice", async () => {
    const view = render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <ModerationPanel />
      </SWRConfig>,
    );
    await confirmAction(await caseFor("Player"), "Block reporter", "Block");
    expect(await screen.findByTestId("blocked-reporter")).toBeTruthy();

    useServer(savedServer("https://beta.example", { capabilities: [REPORTS_MARKER] }));
    view.rerender(
      <SWRConfig value={{ provider: () => new Map() }}>
        <ModerationPanel />
      </SWRConfig>,
    );
    await waitFor(() =>
      expect(api.fetchReports).toHaveBeenLastCalledWith("https://beta.example", WALLET, {
        state: "open",
        limit: 50,
      }),
    );
    expect(screen.queryByTestId("blocked-reporter")).toBeNull();
  });

  it("says why a snapshot is empty: no profile for a player, too large for anything else", async () => {
    serve([
      reportFixture({ target: { type: "player", did: PLAYER }, snapshot: {} }),
      reportFixture({ target: room, snapshot: {} }),
    ]);
    renderPanel();
    expect(within(await caseFor("Player")).getByText(/had no profile on this server/)).toBeTruthy();
    expect(within(await caseFor("Room")).getByText(/too large to keep in a snapshot/)).toBeTruthy();
  });

  it("sends a Dismiss again with the first attempt's nonce after a lost reply", async () => {
    api.resolveReports.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(1);
    renderPanel();
    const playerCase = await caseFor("Player");
    await userEvent.click(within(playerCase).getByRole("button", { name: "Dismiss" }));
    expect(await within(playerCase).findByText(/Failed to fetch/)).toBeTruthy();

    await userEvent.click(within(playerCase).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(2));
    const [first, second] = api.resolveReports.mock.calls;
    expect(second?.[3]).toBe(first?.[3]);
  });

  it("loads a whole case with the target filter, and resolves up to its newest report", async () => {
    const later = reportFixture({
      target: room,
      reason: "violence",
      filedAt: "2026-11-20T13:00:00.000Z",
    });
    serve(roomReports);
    api.wholeCase.mockResolvedValueOnce([later, ...roomReports]);
    renderPanel();
    const roomCase = await caseFor("Room");
    await userEvent.click(within(roomCase).getByRole("button", { name: "Load every report" }));

    expect(await within(roomCase).findByText("violence")).toBeTruthy();
    expect(api.wholeCase).toHaveBeenCalledWith(SERVER.origin, WALLET, room);
    expect(within(roomCase).getByText(/3 reports, every open report on this target/)).toBeTruthy();

    await userEvent.click(within(roomCase).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(api.resolveReports).toHaveBeenCalledTimes(1));
    expect(api.resolveReports.mock.calls[0]?.[2]).toMatchObject({
      filedBefore: "2026-11-20T13:00:00.000Z",
    });
  });
});

describe("the resolved reports", () => {
  it("lists each resolved report with its outcome, action, admin and note", async () => {
    serve(
      [],
      [
        reportFixture({
          target: room,
          state: "actioned",
          resolution: {
            action: "roomRemoved",
            by: ADMIN,
            at: "2026-11-21T08:00:00.000Z",
            note: "hate speech in the name",
          },
        }),
        reportFixture({
          target: { type: "player", did: PLAYER },
          state: "dismissed",
          resolution: { action: "none", by: ADMIN, at: "2026-11-21T09:00:00.000Z" },
        }),
      ],
    );
    renderPanel();
    expect(await screen.findByText("No open reports.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Resolved" }));
    const rows = await screen.findAllByTestId("resolved-report");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("actioned")).toBeTruthy();
    expect(within(rows[0]!).getByText("Room removed")).toBeTruthy();
    expect(within(rows[0]!).getByText("hate speech in the name")).toBeTruthy();
    expect(within(rows[0]!).getByTitle(new RegExp(ADMIN))).toBeTruthy();
    expect(within(rows[1]!).getByText("dismissed")).toBeTruthy();
    expect(within(rows[1]!).getByText("No action")).toBeTruthy();
    expect(api.fetchReports).toHaveBeenLastCalledWith(SERVER.origin, WALLET, {
      state: "resolved",
      limit: 50,
    });
  });
});

describe("a server without reports", () => {
  it("says the server needs a newer release and asks it nothing about reports", async () => {
    useServer(savedServer("https://old.example", { capabilities: ["places"] }));
    renderPanel();
    expect(await screen.findByText(REPORTS_NEEDS)).toBeTruthy();
    expect(REPORTS_NEEDS).toMatch(/Beacon server 1\.5\.0 or later/);
    // The rest of the screen still works on the older server.
    expect(screen.getByText(/Blocked accounts/)).toBeTruthy();
    expect(api.fetchReports).not.toHaveBeenCalled();
  });
});

describe("the Blocked accounts form", () => {
  const form = () => screen.getByRole("button", { name: "Block" }).closest("form") as HTMLElement;

  it("adds the account even when it is blocked already, so a reason can be updated", async () => {
    api.blocklistFetch.mockResolvedValue([
      { did: PLAYER, reason: "old", addedBy: ADMIN, addedAt: "2026-10-01T00:00:00.000Z" },
    ]);
    serve([]);
    renderPanel();
    await screen.findByText("No open reports.");
    await userEvent.type(within(form()).getByLabelText(/Account did:key/), PLAYER);
    await userEvent.type(within(form()).getByLabelText(/Reason/), "new reason");
    await userEvent.click(within(form()).getByRole("button", { name: "Block" }));
    await waitFor(() =>
      expect(api.blocklistAdd).toHaveBeenCalledWith(SERVER.origin, WALLET, PLAYER, "new reason"),
    );
  });

  it("keeps what the operator typed when the server refuses the block", async () => {
    api.blocklistAdd.mockRejectedValue(new ApiError(400, "admin accounts cannot be blocked"));
    serve([]);
    renderPanel();
    await screen.findByText("No open reports.");
    const input = within(form()).getByLabelText(/Account did:key/) as HTMLInputElement;
    await userEvent.type(input, ADMIN);
    await userEvent.click(within(form()).getByRole("button", { name: "Block" }));
    expect(await screen.findByText(/admin accounts cannot be blocked/)).toBeTruthy();
    expect(input.value).toBe(ADMIN);
  });
});
