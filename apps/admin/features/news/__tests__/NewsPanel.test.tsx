import { NEWS_MARKER } from "@beaconsgg/protocol-types";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { savedServer, WALLET } from "@/features/servers/__tests__/fixtures";
import { newsPostFixture } from "./fixtures";

/*
 * The News screen as an operator meets it: the list in the feed's order with expired posts marked,
 * the editor opening for a new post or an edit, removing a post after a confirmation, and a server
 * too old for news. The signed calls are stubbed; SWR and the gate run for real.
 */

const api = vi.hoisted(() => ({
  fetch: vi.fn(),
  post: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
const servers = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));

vi.mock("../api", () => ({
  newsFetch: api.fetch,
  newsPost: api.post,
  newsUpdate: api.update,
  newsRemove: api.remove,
}));
vi.mock("@/features/places", () => ({ uploadFullPhoto: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/servers/ServersProvider", () => ({
  ServersProvider: () => null,
  useServers: () => servers.value,
}));
vi.mock("@/features/wallet", () => ({
  useWallet: () => ({ status: "unlocked", wallet: WALLET }),
}));

const { NewsPanel, NEWS_NEEDS } = await import("../NewsPanel");

const SERVER = savedServer("https://alpha.example", {
  capabilities: [NEWS_MARKER, "media", "game:scout"],
});

const old = newsPostFixture({
  id: "01JD0000000000000000000001",
  title: "Old news",
  publishedAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
});
const rules = newsPostFixture({
  id: "01JD0000000000000000000002",
  title: "Server rules",
  kind: "rules",
  pinned: true,
  publishedAt: "2026-09-01T00:00:00Z",
  updatedAt: "2026-09-01T00:00:00Z",
});
const ended = newsPostFixture({
  id: "01JD0000000000000000000003",
  title: "Maintenance done",
  kind: "maintenance",
  games: ["scout"],
  publishedAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
  until: "2026-11-02T00:00:00Z",
});

function renderPanel(): void {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NewsPanel />
    </SWRConfig>,
  );
}

function useServer(server: ReturnType<typeof savedServer>): void {
  servers.value = {
    servers: [server],
    activeServer: server,
    targets: [server],
    identityChanged: [],
    checking: [],
  };
}

const rows = () => screen.getAllByTestId("news-row");

/**
 * Remove the post titled `title` through its confirmation. `beforeConfirm` looks at the open dialog
 * before the operator confirms.
 */
async function removeRow(
  title: string,
  beforeConfirm: (dialog: HTMLElement) => void = () => {},
): Promise<void> {
  const row = rows().find((r) => r.textContent.includes(title))!;
  await userEvent.click(within(row).getByRole("button", { name: "Remove" }));
  const dialog = await screen.findByRole("alertdialog");
  beforeConfirm(dialog);
  await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  useServer(SERVER);
  api.fetch.mockResolvedValue([ended, old, rules]);
});

describe("NewsPanel", () => {
  it("lists every post pinned first and then the newest, marking the expired ones", async () => {
    renderPanel();
    await screen.findByText("Server rules");
    const titles = ["Server rules", "Maintenance done", "Old news"];
    expect(rows().map((r) => titles.find((t) => r.textContent.includes(t)))).toEqual(titles);
    const [first, second, third] = rows();
    expect(within(first!).getByText("pinned")).toBeTruthy();
    expect(within(first!).getByText("rules")).toBeTruthy();
    expect(within(second!).getByText("expired")).toBeTruthy();
    expect(within(second!).getByText("scout")).toBeTruthy();
    expect(within(second!).getByText(/^Until /)).toBeTruthy();
    expect(within(third!).queryByText("expired")).toBeNull();
    expect(within(third!).getByText("For every game")).toBeTruthy();
  });

  it("removes a post only after the operator confirms, then reads the list again", async () => {
    api.remove.mockResolvedValue(true);
    renderPanel();
    await screen.findByText("Old news");
    await removeRow("Old news", (dialog) => {
      expect(within(dialog).getByText(/Old news/)).toBeTruthy();
      expect(api.remove).not.toHaveBeenCalled();
    });
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith(SERVER.origin, WALLET, old.id));
    await waitFor(() => expect(api.fetch).toHaveBeenCalledTimes(2));
  });

  it("shows a refused remove even while an earlier refresh of the list has failed", async () => {
    api.fetch
      .mockResolvedValueOnce([ended, old, rules])
      .mockRejectedValue(new ApiError(500, "list unavailable"));
    api.remove.mockResolvedValueOnce(true).mockRejectedValue(new ApiError(400, "not yours"));
    renderPanel();
    await screen.findByText("Old news");
    await removeRow("Old news");
    expect(await screen.findByText(/list unavailable/)).toBeTruthy();
    await removeRow("Server rules");
    expect(await screen.findByText(/not yours/)).toBeTruthy();
    expect(screen.getByText(/list unavailable/)).toBeTruthy();
  });

  it("closes every Edit while the editor is open, so its draft can't be dropped", async () => {
    renderPanel();
    await screen.findByText("Old news");
    await userEvent.click(within(rows()[1]!).getByRole("button", { name: "Edit" }));
    for (const row of rows()) {
      const edit = within(row).getByRole("button", { name: "Edit" }) as HTMLButtonElement;
      expect(edit.disabled).toBe(true);
    }
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      (within(rows()[0]!).getByRole("button", { name: "Edit" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("opens the editor on a post and publishes a new one, refreshing the list", async () => {
    renderPanel();
    await screen.findByText("Old news");
    await userEvent.click(within(rows()[0]!).getByRole("button", { name: "Edit" }));
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Server rules");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    api.post.mockResolvedValue(newsPostFixture());
    await userEvent.click(screen.getByRole("button", { name: "New post" }));
    // The server admits scout, so the editor offers it.
    expect(screen.getByRole("button", { name: "scout" })).toBeTruthy();
    await userEvent.type(screen.getByLabelText("Title"), "Hello");
    await userEvent.type(screen.getByLabelText("Summary"), "A first post.");
    await userEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(api.fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("asks for a newer server when the server doesn't advertise news, without asking it", async () => {
    useServer(savedServer("https://old.example"));
    renderPanel();
    expect(await screen.findByText(/does not advertise the news capability/)).toBeTruthy();
    expect(screen.getByText(new RegExp(NEWS_NEEDS.replace(/\./g, "\\.")))).toBeTruthy();
    expect(api.fetch).not.toHaveBeenCalled();
  });
});
