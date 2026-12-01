import type { Wallet } from "@beaconsgg/identity";
import {
  adminNewsFetchResultReadSchema,
  adminNewsPostResultReadSchema,
  type AdminNewsFetchParams,
  type AdminNewsPostParams,
  type AdminNewsRemoveParams,
  type AdminNewsUpdateParams,
  type NewsPost,
} from "@beaconsgg/protocol-types";
import { parseRemoved, signedPost } from "@/lib/api";

/**
 * Typed wrappers over the news routes (the server's admin API spec, beacon.server
 * `doc/spec/admin-api.md` §7): publish, update, remove and list the posts of a server's news feed.
 * Every call is a signed admin op, and the replies are read with the read schemas.
 */

/** Every post, newest first, expired ones included. */
export function newsFetch(origin: string, wallet: Wallet): Promise<NewsPost[]> {
  const params: AdminNewsFetchParams = {};
  return signedPost(origin, "/admin/news/fetch", wallet, "admin.news.fetch", params).then(
    (r) => adminNewsFetchResultReadSchema.parse(r).posts,
  );
}

/**
 * Publish a new post at once; the post as the server stored it. The server makes the envelope's
 * `nonce` the post's id, so a retry that passes the first attempt's nonce answers the same post
 * rather than publishing a second one.
 */
export function newsPost(
  origin: string,
  wallet: Wallet,
  params: AdminNewsPostParams,
  nonce?: string,
): Promise<NewsPost> {
  return signedPost(
    origin,
    "/admin/news/post",
    wallet,
    "admin.news.post",
    params,
    undefined,
    nonce,
  ).then((r) => adminNewsPostResultReadSchema.parse(r).post);
}

/** Replace post `params.id`'s content whole; the post as the server stored it. */
export function newsUpdate(
  origin: string,
  wallet: Wallet,
  params: AdminNewsUpdateParams,
): Promise<NewsPost> {
  return signedPost(origin, "/admin/news/update", wallet, "admin.news.update", params).then(
    (r) => adminNewsPostResultReadSchema.parse(r).post,
  );
}

/** Remove post `id`; `false` when the server had no such post. */
export function newsRemove(origin: string, wallet: Wallet, id: string): Promise<boolean> {
  const params: AdminNewsRemoveParams = { id };
  return signedPost(origin, "/admin/news/remove", wallet, "admin.news.remove", params).then(
    parseRemoved,
  );
}
