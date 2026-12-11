/**
 * The status card's lock badge and control, its open reports and its saves. The lock control itself is
 * tested with the banner in `features/lock`; what matters here is which servers get one, since a
 * server too old to report the lock has none to set.
 */
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { savedServer } from "../../servers/__tests__/fixtures";

const status = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("@/features/servers/useAdminStatus", () => ({
  useAdminStatus: () => status.value,
  adminStatusKey: () => [],
}));
vi.mock("@/features/lock", () => ({
  LockControl: ({ locked }: { locked: boolean }) => <button>{locked ? "Unlock" : "Lock"}</button>,
}));

const { StatusCard } = await import("../StatusCard");

const data = (writeLocked?: boolean) => ({
  version: "1.0.0",
  accessLevel: "open",
  capabilities: [],
  coverage: [""],
  startedAt: "2026-11-08T00:00:00.000Z",
  counts: { conflictsPending: 0, mediaUnreviewed: 0, mediaBytes: 0 },
  ...(writeLocked === undefined ? {} : { writeLocked }),
});

beforeEach(() => {
  status.value = { data: data(false) };
});

const renderCard = () => render(<StatusCard server={savedServer("https://a.example")} />);

describe("the lock on a status card", () => {
  it("offers Lock on an unlocked server and says nothing about it", () => {
    renderCard();
    expect(screen.getByRole("button", { name: "Lock" })).toBeTruthy();
    expect(screen.queryByText("locked")).toBeNull();
  });

  it("marks a locked server and offers Unlock", () => {
    status.value = { data: data(true) };
    renderCard();
    expect(screen.getByText("locked")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unlock" })).toBeTruthy();
  });

  it("offers nothing on a server too old to report the lock", () => {
    status.value = { data: data(undefined) };
    renderCard();
    expect(screen.queryByRole("button")).toBeNull();
  });

  /* SWR keeps the last good data through a failed refresh, and that is no basis for a lock. */
  it("offers nothing on a server that stopped answering", () => {
    status.value = { data: data(false), error: new Error("down") };
    renderCard();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the open reports on a status card", () => {
  const withReports = (reportsOpen?: number) => {
    const base = data(false);
    return {
      data: {
        ...base,
        counts: { ...base.counts, ...(reportsOpen === undefined ? {} : { reportsOpen }) },
      },
    };
  };

  it("counts the open reports as work waiting", () => {
    status.value = withReports(3);
    renderCard();
    expect(screen.getByText("3 open reports")).toBeTruthy();
    expect(screen.getByText("open reports")).toBeTruthy();
  });

  it("says nothing on a server too old to count them", () => {
    status.value = withReports(undefined);
    renderCard();
    expect(screen.queryByText(/open report/)).toBeNull();
  });
});

describe("the saves on a status card", () => {
  const MB = 1 << 20;
  const withCounts = (capabilities: string[], counts: Record<string, number>) => {
    const base = data(false);
    return { data: { ...base, capabilities, counts: { ...base.counts, ...counts } } };
  };
  const figure = (label: string) => screen.queryByText(label)?.nextElementSibling;
  const SAVES = {
    appDataSaves: 12,
    appDataHotBytes: 2 * MB,
    appDataColdBytes: 5 * MB,
    appDataHotLimitBytes: 100 * MB,
  };
  const NONE = { appDataSaves: 0, appDataHotBytes: 0, appDataColdBytes: 0 };

  it("shows how many there are, and the three sizes as bytes", () => {
    status.value = withCounts(["appdata"], SAVES);
    renderCard();
    expect(figure("saves")?.textContent).toBe("12");
    expect(figure("small saves")?.textContent).toBe("2.0 MB");
    expect(figure("large/idle saves")?.textContent).toBe("5.0 MB");
    expect(figure("small saves limit")?.textContent).toBe("100.0 MB");
  });

  it("shows the saves of a server that has app data on and none yet", () => {
    status.value = withCounts(["appdata"], NONE);
    renderCard();
    expect(figure("saves")?.textContent).toBe("0");
  });

  it("shows the saves left on a server that turned app data off", () => {
    status.value = withCounts([], SAVES);
    renderCard();
    expect(figure("saves")?.textContent).toBe("12");
  });

  it("leaves out the zeros of a server with app data off, its limit of nothing included", () => {
    status.value = withCounts([], { ...NONE, appDataHotLimitBytes: 0 });
    renderCard();
    expect(screen.queryByText(/saves/)).toBeNull();
  });

  it("warns of small saves near their limit", () => {
    status.value = withCounts(["appdata"], { ...SAVES, appDataHotBytes: 95 * MB });
    renderCard();
    expect(screen.getByText("small saves 5.0 MB left")).toBeTruthy();
    expect(figure("small saves")?.className).toContain("text-status-warn");
    expect(figure("large/idle saves")?.className).not.toContain("text-status-warn");
  });

  it("counts large and idle saves toward the storage limit", () => {
    status.value = withCounts(["appdata"], {
      ...SAVES,
      mediaBytes: 4 * MB,
      mediaLimitBytes: 10 * MB,
    });
    renderCard();
    expect(screen.getByText("storage 1.0 MB left")).toBeTruthy();
    expect(figure("media bytes")?.className).toContain("text-status-warn");
    expect(figure("large/idle saves")?.className).toContain("text-status-warn");
  });
});
