import { createWallet, sha256Base64url } from "@beaconsgg/identity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { signedRequest, stubFetch } from "@/lib/__tests__/fetchStub";

/*
 * The photo uploads over `media.put`. The browser's resize needs a canvas that jsdom lacks, so the
 * prepared bytes are stubbed; the hashing, the signing and the wire run for real.
 */

const BYTES = new Uint8Array([1, 2, 3, 4]);
vi.mock("../photo", async (original) => ({
  ...(await original<typeof import("../photo")>()),
  prepareFullPhoto: () => Promise.resolve({ bytes: BYTES, type: "image/webp" }),
}));

const { uploadFullPhoto } = await import("../api");

afterEach(() => vi.unstubAllGlobals());

describe("uploadFullPhoto", () => {
  it("puts the full-size variant alone and returns its hash", async () => {
    const hash = sha256Base64url(BYTES);
    const send = stubFetch({ ok: true, id: hash });
    const file = new File(["raw"], "fox.png", { type: "image/png" });
    await expect(uploadFullPhoto("https://s.example", createWallet(), file)).resolves.toBe(hash);
    // A capability upload's body is `{ env, data }`: the signed envelope beside the base64 bytes.
    const { url, body } = send();
    const { env, data } = body as { env: unknown; data: string };
    expect(signedRequest(() => ({ url, body: env }))).toEqual({
      url: "https://s.example/media",
      op: "media.put",
      params: { hash, type: "image/webp", size: BYTES.length },
    });
    expect(data).toBe(btoa(String.fromCharCode(...BYTES)));
  });
});
