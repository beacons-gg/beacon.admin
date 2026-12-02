import { createWallet } from "@beaconsgg/identity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signedRequest, stubFetch, stubReplies } from "@/lib/__tests__/fetchStub";
import {
  blocklistAdd,
  blocklistFetch,
  blocklistRemove,
  fetchReports,
  resolveReports,
  wholeCase,
} from "../api";
import { reportFixture } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

const ORIGIN = "https://s.example";
const BLOCKED = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
const wallet = createWallet();

describe("moderation api: signed wrappers over the server's blocklist", () => {
  it("blocklistFetch signs admin.blocklist.fetch and returns the parsed entries", async () => {
    const entry = {
      did: BLOCKED,
      reason: "spam",
      addedBy: "env",
      addedAt: "2026-07-01T00:00:00.000Z",
    };
    const get = stubFetch({ ok: true, entries: [entry] });

    await expect(blocklistFetch(ORIGIN, wallet)).resolves.toEqual([entry]);
    expect(signedRequest(get)).toEqual({
      url: `${ORIGIN}/admin/blocklist/fetch`,
      op: "admin.blocklist.fetch",
      params: {},
    });
  });

  it("blocklistAdd signs admin.blocklist.add with the account and reason", async () => {
    const get = stubFetch({ ok: true });

    await blocklistAdd(ORIGIN, wallet, BLOCKED, "spam");
    expect(signedRequest(get)).toEqual({
      url: `${ORIGIN}/admin/blocklist/add`,
      op: "admin.blocklist.add",
      params: { did: BLOCKED, reason: "spam" },
    });
  });

  it("blocklistRemove signs admin.blocklist.remove and returns the removed flag", async () => {
    const get = stubFetch({ ok: true, removed: true });

    await expect(blocklistRemove(ORIGIN, wallet, BLOCKED)).resolves.toBe(true);
    expect(signedRequest(get)).toEqual({
      url: `${ORIGIN}/admin/blocklist/remove`,
      op: "admin.blocklist.remove",
      params: { did: BLOCKED },
    });
  });
});

describe("moderation api: signed wrappers over the server's reports", () => {
  const target = { type: "room", room: "01JDROOM00000000000000000A@alpha.example" } as const;
  const report = reportFixture({ target });

  it("fetchReports signs admin.reports.fetch with the filters and reads the page", async () => {
    const get = stubFetch({
      ok: true,
      // A field this build doesn't know is dropped on read.
      reports: [{ ...report, later: 1 }],
      nextCursor: "c2",
    });

    await expect(
      fetchReports(ORIGIN, wallet, { state: "open", target, cursor: "c1", limit: 100 }),
    ).resolves.toEqual({ reports: [report], nextCursor: "c2" });
    expect(signedRequest(get)).toEqual({
      url: `${ORIGIN}/admin/reports/fetch`,
      op: "admin.reports.fetch",
      params: { state: "open", target, cursor: "c1", limit: 100 },
    });
  });

  it("fetchReports sends no filter it was not given", async () => {
    const get = stubFetch({ ok: true, reports: [] });
    await expect(fetchReports(ORIGIN, wallet)).resolves.toEqual({
      reports: [],
      nextCursor: undefined,
    });
    expect(signedRequest(get).params).toEqual({});
  });

  /* The admin read never degrades: a report the console can't show fails the read. */
  it("fetchReports fails on a reason this build doesn't know", async () => {
    stubFetch({ ok: true, reports: [{ ...report, reason: "rudeness" }] });
    await expect(fetchReports(ORIGIN, wallet)).rejects.toThrow();
  });

  it("wholeCase reads every page of one target's open reports", async () => {
    const second = reportFixture({ target });
    const sent = stubReplies([
      [{ ok: true, reports: [report], nextCursor: "c2" }, 200],
      [{ ok: true, reports: [second] }, 200],
    ]);
    await expect(wholeCase(ORIGIN, wallet, target)).resolves.toEqual([report, second]);
    const params = sent().map((r) => (r.body as { params: unknown }).params);
    expect(params).toEqual([
      { state: "open", target, limit: 100 },
      { state: "open", target, limit: 100, cursor: "c2" },
    ]);
  });

  it("resolveReports signs admin.reports.resolve with filedBefore and the nonce it is given", async () => {
    const get = stubFetch({ ok: true, resolved: 3 });
    const nonce = "01JD0000000000000000000099";
    const params = {
      target,
      outcome: "actioned",
      action: "roomRemoved",
      note: "spam room",
      filedBefore: "2026-11-20T10:00:00.000Z",
    } as const;

    await expect(resolveReports(ORIGIN, wallet, params, nonce)).resolves.toBe(3);
    expect(signedRequest(get)).toEqual({
      url: `${ORIGIN}/admin/reports/resolve`,
      op: "admin.reports.resolve",
      params,
    });
    expect((get().body as { nonce: string }).nonce).toBe(nonce);
  });
});
