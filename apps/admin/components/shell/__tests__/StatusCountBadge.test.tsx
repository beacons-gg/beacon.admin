import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savedServer, WALLET } from "@/features/servers/__tests__/fixtures";

/*
 * The open reports count beside Moderation in the sidebar: read from the selected server's
 * `admin.status`, shown when it is above zero, and absent on a server too old to count reports.
 */

const status = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const servers = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));

vi.mock("@/features/servers/ServersProvider", () => ({
  ServersProvider: () => null,
  useServers: () => servers.value,
}));
vi.mock("@/features/servers/useAdminStatus", async (original) => ({
  ...(await original<typeof import("@/features/servers/useAdminStatus")>()),
  useAdminStatus: () => status.value,
}));
vi.mock("@/features/wallet", () => ({
  useWallet: () => ({ status: "unlocked", wallet: WALLET }),
}));

const { StatusCountBadge } = await import("../StatusCountBadge");
const { NAV } = await import("../nav");

const SERVER = savedServer("https://alpha.example");

beforeEach(() => {
  servers.value = {
    servers: [SERVER],
    activeServer: SERVER,
    targets: [SERVER],
    identityChanged: [],
    checking: [],
  };
});

const counts = (reportsOpen?: number) => ({
  data: { counts: reportsOpen === undefined ? {} : { reportsOpen } },
});

describe("the open reports badge", () => {
  it("sits on the Moderation entry", () => {
    const moderation = NAV.flatMap((g) => g.items).find((i) => i.href === "/moderation");
    expect(moderation?.count).toBe("reportsOpen");
  });

  it("shows the server's open reports", () => {
    status.value = counts(4);
    const { container } = render(<StatusCountBadge count="reportsOpen" />);
    expect(screen.getByText("4")).toBeTruthy();
    expect(container.querySelector('[data-sidebar="menu-badge"]')).toBeTruthy();
  });

  it("shows nothing for none, or on a server too old to count them", () => {
    status.value = counts(0);
    const { container, rerender } = render(<StatusCountBadge count="reportsOpen" />);
    expect(container.innerHTML).toBe("");
    status.value = counts(undefined);
    rerender(<StatusCountBadge count="reportsOpen" />);
    expect(container.innerHTML).toBe("");
  });
});
