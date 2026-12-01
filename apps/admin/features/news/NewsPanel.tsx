"use client";

import type { Wallet } from "@beaconsgg/identity";
import { admittedGames, NEWS_MARKER, type NewsPost } from "@beaconsgg/protocol-types";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Confirm, ErrorText, ToneBadge } from "@/components/primitives";
import { describeApiError } from "@/lib/api";
import {
  ActiveServerLine,
  GateNotice,
  useSingleServer,
  type SavedServer,
} from "@/features/servers";
import { newsRemove } from "./api";
import { NewsEditor } from "./NewsEditor";
import { isExpired, orderPosts } from "./logic";
import { useNews } from "./useNews";

/** The release that brought news to the server, for a server that doesn't advertise it. */
export const NEWS_NEEDS =
  "News needs Beacon server 1.4.0 or later. Update the server to write news here.";

/**
 * The news screen (the server's admin API spec, beacon.server `doc/spec/admin-api.md` §7): every
 * post on one server, pinned first and then the newest, with the expired ones marked, and the
 * editor that publishes and updates them. Every read and write is a signed admin op.
 */
export function NewsPanel() {
  const gate = useSingleServer({
    server: "news is kept per server",
    wallet: "publishing and removing posts are signed admin ops",
    capability: NEWS_MARKER,
    missing: NEWS_NEEDS,
  });
  if (!gate.ok) return <GateNotice>{gate.refusal}</GateNotice>;
  return (
    <div className="space-y-4">
      <ActiveServerLine server={gate.server}>News on</ActiveServerLine>
      <News server={gate.server} wallet={gate.wallet} />
    </div>
  );
}

/** Which post the editor is open on: a new one, or the post to edit. */
type Editing = { post?: NewsPost } | undefined;

function News({ server, wallet }: { server: SavedServer; wallet: Wallet }) {
  const { origin } = server;
  const list = useNews(origin, wallet);
  const [editing, setEditing] = useState<Editing>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const posts = list.data ? orderPosts(list.data) : [];

  const remove = async (post: NewsPost) => {
    setError(undefined);
    setBusy(true);
    try {
      if (await newsRemove(origin, wallet, post.id)) toast.success("Post removed");
      else toast.warning("The server had no such post. Another operator may have removed it.");
      if (editing?.post?.id === post.id) setEditing(undefined);
      await list.mutate();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {editing ? (
        <NewsEditor
          key={editing.post?.id ?? "new"}
          origin={origin}
          wallet={wallet}
          hasMedia={server.capabilities.includes("media")}
          admitted={admittedGames(server.capabilities)}
          post={editing.post}
          onSaved={async () => {
            setEditing(undefined);
            await list.mutate();
          }}
          onCancel={() => setEditing(undefined)}
        />
      ) : (
        <Button onClick={() => setEditing({})}>New post</Button>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Posts{list.data ? ` (${String(posts.length)})` : ""}</CardTitle>
          <CardDescription>
            Pinned posts first and then the newest, as the feed shows them. An expired post has left
            the feed and stays here until you remove it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Both, the action's first: a remove refused now matters more than a refresh that failed
              earlier, and hiding either would leave the operator guessing. */}
          <ErrorText>{error}</ErrorText>
          <ErrorText>{list.error ? describeApiError(list.error) : undefined}</ErrorText>
          {list.data && posts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No posts yet.</p>
          ) : null}
          {posts.length > 0 ? (
            <Table>
              <TableBody>
                {posts.map((post) => (
                  <TableRow key={post.id} data-testid="news-row">
                    <TableCell className="align-top whitespace-normal">
                      <PostSummary post={post} expired={isExpired(post, now)} />
                    </TableCell>
                    <TableCell className="text-right align-top text-xs whitespace-nowrap text-muted-foreground">
                      <PostDates post={post} />
                    </TableCell>
                    <TableCell className="space-x-1 text-right align-top whitespace-nowrap">
                      {/* Closed while the editor is open: switching would drop its draft unasked. */}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || editing !== undefined}
                        onClick={() => setEditing({ post })}
                      >
                        Edit
                      </Button>
                      <Confirm
                        trigger="Remove"
                        title="Remove this post?"
                        confirm="Remove"
                        variant="ghost"
                        busy={busy}
                        onConfirm={() => void remove(post)}
                      >
                        &ldquo;{post.title}&rdquo; leaves the feed and the home page, and you
                        can&apos;t get the post back. The images the post shows stay in the media
                        store.
                      </Confirm>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}

function PostSummary({ post, expired }: { post: NewsPost; expired: boolean }) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">{post.title}</span>
        <ToneBadge>{post.kind}</ToneBadge>
        {post.pinned ? <ToneBadge tone="ok">pinned</ToneBadge> : null}
        {expired ? <ToneBadge tone="warn">expired</ToneBadge> : null}
      </div>
      <p className="text-sm text-muted-foreground">{post.summary}</p>
      <p className="text-xs text-muted-foreground">
        {post.games ? (
          <>
            For <span className="font-mono">{post.games.join(", ")}</span>
          </>
        ) : (
          "For every game"
        )}
      </p>
    </div>
  );
}

function PostDates({ post }: { post: NewsPost }) {
  const date = (iso: string) => new Date(iso).toLocaleString();
  return (
    <div className="space-y-0.5">
      <div>Published {date(post.publishedAt)}</div>
      {post.updatedAt !== post.publishedAt ? <div>Updated {date(post.updatedAt)}</div> : null}
      {post.until ? <div>Until {date(post.until)}</div> : null}
    </div>
  );
}
