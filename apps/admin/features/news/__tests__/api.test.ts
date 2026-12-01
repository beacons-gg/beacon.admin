import { createWallet } from "@beaconsgg/identity";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { signedRequest, stubFetch } from "@/lib/__tests__/fetchStub";
import { newsFetch, newsPost, newsRemove, newsUpdate } from "../api";
import { newsPostFixture } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

const ORIGIN = "https://s.example";
const wallet = createWallet();
const post = newsPostFixture();
const { id: _id, publishedAt: _p, updatedAt: _u, ...content } = post;

describe("news api: signed wrappers over the server's news routes", () => {
  it("newsFetch signs admin.news.fetch and reads the posts, dropping fields it doesn't know", async () => {
    const get = stubFetch({ ok: true, posts: [{ ...post, later: 1 }] });
    await expect(newsFetch(ORIGIN, wallet)).resolves.toEqual([post]);
    expect(signedRequest(get)).toEqual({
      url: `${ORIGIN}/admin/news/fetch`,
      op: "admin.news.fetch",
      params: {},
    });
  });

  it("newsPost signs admin.news.post with the content and returns the stored post", async () => {
    const send = stubFetch({ ok: true, post });
    await expect(newsPost(ORIGIN, wallet, content)).resolves.toEqual(post);
    expect(signedRequest(send)).toEqual({
      url: `${ORIGIN}/admin/news/post`,
      op: "admin.news.post",
      params: content,
    });
  });

  it("newsPost signs with the nonce it is given, which the server makes the post's id", async () => {
    const nonce = "01JD0000000000000000000009";
    const send = stubFetch({ ok: true, post });
    await newsPost(ORIGIN, wallet, content, nonce);
    expect((send().body as { nonce: string }).nonce).toBe(nonce);
    expect(signedRequest(send).op).toBe("admin.news.post");
  });

  it("newsPost reads a kind this build doesn't know as news", async () => {
    stubFetch({ ok: true, post: { ...post, kind: "festival" } });
    await expect(newsPost(ORIGIN, wallet, content)).resolves.toMatchObject({ kind: "news" });
  });

  it("newsUpdate signs admin.news.update with the id beside the content", async () => {
    const updated = { ...post, title: "Event weekend, moved" };
    const send = stubFetch({ ok: true, post: updated });
    const params = { id: post.id, ...content, title: updated.title };
    await expect(newsUpdate(ORIGIN, wallet, params)).resolves.toEqual(updated);
    expect(signedRequest(send)).toEqual({
      url: `${ORIGIN}/admin/news/update`,
      op: "admin.news.update",
      params,
    });
  });

  it("newsRemove signs admin.news.remove and returns the removed flag", async () => {
    const send = stubFetch({ ok: true, removed: false });
    await expect(newsRemove(ORIGIN, wallet, post.id)).resolves.toBe(false);
    expect(signedRequest(send)).toEqual({
      url: `${ORIGIN}/admin/news/remove`,
      op: "admin.news.remove",
      params: { id: post.id },
    });
  });

  it("throws the server's refusal with its message", async () => {
    const message = "the media store holds no image abc";
    stubFetch({ ok: false, error: "invalid", message }, 400);
    const err = await newsPost(ORIGIN, wallet, content).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toContain(message);
  });
});
