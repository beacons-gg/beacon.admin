"use client";

import type { Wallet } from "@beaconsgg/identity";
import {
  MAX_NEWS_BODY,
  MAX_NEWS_SUMMARY,
  MAX_NEWS_TITLE,
  NEWS_KINDS,
  newsToHtml,
  parseNews,
  type NewsBlock,
  type NewsKind,
  type NewsPost,
} from "@beaconsgg/protocol-types";
import { useMemo, useRef, useState, type MouseEvent } from "react";
import { toast } from "sonner";
import { ulid } from "ulid";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ErrorText, Field } from "@/components/primitives";
import { describeApiError } from "@/lib/api";
import { MediaPicker } from "@/features/media";
import { uploadFullPhoto } from "@/features/places";
import { newsPost, newsUpdate } from "./api";
import {
  bodyWarnings,
  cleanAlt,
  draftFromPost,
  EMPTY_DRAFT,
  endTimeIssue,
  holdsContent,
  imageLine,
  insertLine,
  newsMediaUrl,
  parseGames,
  readDraft,
  toggleGame,
  type NewsDraft,
} from "./logic";

/** What the editor says in place of the image controls on a server with media off. */
export const NO_MEDIA =
  "This server has media off, so a post can't show a new image and the preview shows alt text.";

/**
 * The editor for a new post or for `post`: the fields, the Markdown body beside a live preview, the
 * warnings for what the Markdown subset drops, and the image controls when the server has media.
 * Publishing signs `admin.news.post` (or `admin.news.update` for an edit). A refusal keeps every
 * field as the operator left it and shows the server's message.
 */
export function NewsEditor({
  origin,
  wallet,
  hasMedia,
  admitted,
  post,
  onSaved,
  onCancel,
}: {
  origin: string;
  wallet: Wallet;
  /** Whether the server advertises `media`: the image controls and the preview's images need it. */
  hasMedia: boolean;
  /** The games the server admits, as shortcuts for the games field. Empty for every game. */
  admitted: readonly string[];
  post?: NewsPost | undefined;
  onSaved: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<NewsDraft>(() => (post ? draftFromPost(post) : EMPTY_DRAFT));
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof NewsDraft>(key: K, value: NewsDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  // Where the body's cursor was last, which a textarea keeps after it loses focus: the image line
  // goes there. The end of the body until the operator touches it.
  const cursor = useRef<number | undefined>(undefined);
  const insertImage = (alt: string, hash: string) => {
    const at = cursor.current ?? draft.body.length;
    const next = insertLine(draft.body, at, imageLine(alt, hash));
    cursor.current = next.cursor;
    set("body", next.text);
  };

  // Parsed once: the preview renders these blocks and the warnings count their images.
  const blocks = useMemo(() => parseNews(draft.body), [draft.body]);
  const bodyIssues = useMemo(() => bodyWarnings(draft.body, blocks), [draft.body, blocks]);
  const endIssue = endTimeIssue(draft, post, Date.now());
  const warnings = endIssue === undefined ? bodyIssues : [endIssue, ...bodyIssues];

  // The end time field, read again at submit: a field typed only in part reports `""` like an empty
  // one and need not have fired a change on the way there.
  const untilInput = useRef<HTMLInputElement>(null);
  /*
   * The nonce of this draft's `admin.news.post`, kept from the first attempt until one succeeds.
   * The server makes the nonce the post's id, so a retry after a lost reply answers the post the
   * first attempt published rather than publishing it twice. That post holds the content of the
   * first attempt, so a retry whose draft changed since follows with an update. A refused attempt
   * leaves the nonce free on the server, and the corrected retry publishes under it.
   */
  const publishNonce = useRef<string | undefined>(undefined);

  const submit = async () => {
    const incomplete = untilInput.current?.validity.badInput ?? draft.untilIncomplete;
    const reading = readDraft({ ...draft, untilIncomplete: incomplete }, post);
    if (!reading.ok) {
      setError(reading.issues.join(" "));
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      if (post) {
        await newsUpdate(origin, wallet, { id: post.id, ...reading.params });
        toast.success("Post updated");
      } else {
        const retry = publishNonce.current !== undefined;
        publishNonce.current ??= ulid();
        const published = await newsPost(origin, wallet, reading.params, publishNonce.current);
        if (retry && !holdsContent(published, reading.params)) {
          await newsUpdate(origin, wallet, { id: published.id, ...reading.params });
        }
        // Cleared only once the post holds the draft: a failed follow-up update keeps the nonce, so
        // the next try finds the same post again instead of publishing a second one.
        publishNonce.current = undefined;
        toast.success("Post published");
      }
      await onSaved();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{post ? "Edit post" : "New post"}</CardTitle>
        <CardDescription>
          {post
            ? "Saving replaces the post's content and keeps its publish date."
            : "Publishing puts the post in the feed at once. Games on the live channel hear about the post."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="Title" count={draft.title.length} max={MAX_NEWS_TITLE}>
            <Input
              value={draft.title}
              maxLength={MAX_NEWS_TITLE}
              onChange={(e) => set("title", e.target.value)}
            />
          </Field>
          <Field
            label="Summary"
            count={draft.summary.length}
            max={MAX_NEWS_SUMMARY}
            help="One line. A game shows the summary in a notification."
          >
            <Input
              value={draft.summary}
              maxLength={MAX_NEWS_SUMMARY}
              onChange={(e) => set("summary", e.target.value)}
            />
          </Field>

          <div className="flex flex-wrap items-start gap-4">
            <Field label="Kind">
              <Select value={draft.kind} onValueChange={(v) => set("kind", v as NewsKind)}>
                <SelectTrigger className="min-w-[10rem]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NEWS_KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {kind}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field
              label="Leaves the feed at"
              help="Optional and in your time zone. The server stores the time in UTC."
            >
              <Input
                ref={untilInput}
                type="datetime-local"
                value={draft.until}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    until: e.target.value,
                    untilIncomplete: e.target.validity.badInput,
                  }))
                }
              />
            </Field>
            <div className="flex items-center gap-2 pt-6">
              <Switch
                id="news-pinned"
                checked={draft.pinned}
                onCheckedChange={(on) => set("pinned", on)}
              />
              <Label htmlFor="news-pinned">Pinned to the top</Label>
            </div>
          </div>

          <GamesField
            value={draft.games}
            admitted={admitted}
            onChange={(games) => set("games", games)}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Field
              label="Body"
              count={draft.body.length}
              max={MAX_NEWS_BODY}
              help="Markdown: ## and ### headings, lists, **bold**, *italic* and links to https: or mailto: addresses. An image stands alone on its line."
            >
              <Textarea
                className="min-h-64 font-mono text-sm"
                value={draft.body}
                maxLength={MAX_NEWS_BODY}
                onChange={(e) => {
                  cursor.current = e.target.selectionStart;
                  set("body", e.target.value);
                }}
                onSelect={(e) => {
                  cursor.current = e.currentTarget.selectionStart;
                }}
              />
            </Field>
            <BodyPreview blocks={blocks} origin={origin} hasMedia={hasMedia} />
          </div>

          {hasMedia ? (
            <ImageControls origin={origin} wallet={wallet} onImage={insertImage} />
          ) : (
            <p className="text-sm text-muted-foreground">{NO_MEDIA}</p>
          )}

          {warnings.length > 0 ? (
            <ul
              aria-label="Warnings"
              className="space-y-1 text-sm text-amber-700 dark:text-amber-400"
            >
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}

          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : post ? "Save changes" : "Publish"}
            </Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** The games a post is for: a comma list, with the server's admitted games as toggles. */
function GamesField({
  value,
  admitted,
  onChange,
}: {
  value: string;
  admitted: readonly string[];
  onChange: (value: string) => void;
}) {
  const games = parseGames(value);
  return (
    <div className="space-y-1.5">
      <Field
        label="Games"
        help="Game slugs separated by commas. Leave the field empty for a post to every game."
      >
        <Input value={value} placeholder="Every game" onChange={(e) => onChange(e.target.value)} />
      </Field>
      {admitted.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {admitted.map((slug) => (
            <Button
              key={slug}
              type="button"
              size="sm"
              variant={games.includes(slug) ? "secondary" : "outline"}
              aria-pressed={games.includes(slug)}
              className="font-mono"
              onClick={() => onChange(toggleGame(value, slug))}
            >
              {slug}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The body as the feed renders it, with images from the server's media when it has media. */
function BodyPreview({
  blocks,
  origin,
  hasMedia,
}: {
  blocks: readonly NewsBlock[];
  origin: string;
  hasMedia: boolean;
}) {
  // `newsToHtml` escapes every text node and attribute and checks every link and image again, so
  // its output holds no markup but the subset's own. That is the one reason the preview may set
  // the result as HTML below.
  const html = useMemo(
    () => newsToHtml(blocks, { mediaUrl: newsMediaUrl(origin, hasMedia) }),
    [blocks, origin, hasMedia],
  );
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">Preview</p>
      <div
        data-testid="news-preview"
        className="min-h-40 rounded-md border border-border p-3 text-sm [&_a]:underline [&_h2]:mt-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_img]:max-w-full [&_img]:rounded-md [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5"
        onClick={openLinkApart}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

/**
 * A click on a link in the preview opens the link in a new tab without an opener or a referrer.
 * Followed in place, the link would take the console's tab away and lose the draft.
 */
function openLinkApart(e: MouseEvent<HTMLElement>): void {
  const link = (e.target as Element).closest("a");
  if (!link) return;
  e.preventDefault();
  window.open(link.href, "_blank", "noopener,noreferrer");
}

/**
 * Upload an image or choose one from the media store, then ask for its alt text and hand both back.
 * An upload goes through the place-photo resize and `media.put` at the full size alone.
 */
function ImageControls({
  origin,
  wallet,
  onImage,
}: {
  origin: string;
  wallet: Wallet;
  onImage: (alt: string, hash: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState<string | undefined>(undefined);
  const [alt, setAlt] = useState("");
  const noAlt = cleanAlt(alt) === "";

  const upload = async (picked: File) => {
    setError(undefined);
    setUploading(true);
    try {
      setPending(await uploadFullPhoto(origin, wallet, picked));
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setUploading(false);
    }
  };
  const close = () => {
    setPending(undefined);
    setAlt("");
  };

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={file}
          type="file"
          accept="image/*"
          aria-label="Image file"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = ""; // picking the same file again must fire onChange again
            if (picked) void upload(picked);
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => file.current?.click()}
        >
          {uploading ? "Uploading…" : "Add image"}
        </Button>
        <MediaPicker origin={origin} wallet={wallet} disabled={uploading} onPick={setPending} />
      </div>
      <ErrorText>{error}</ErrorText>

      <Dialog open={pending !== undefined} onOpenChange={(open) => (open ? undefined : close())}>
        <DialogContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              // The dialog renders in a portal, but React still bubbles its submit through the
              // component tree to the editor's form, which would publish the post.
              e.stopPropagation();
              if (pending === undefined || noAlt) return;
              onImage(alt, pending);
              close();
            }}
          >
            <DialogHeader>
              <DialogTitle>Describe the image</DialogTitle>
              <DialogDescription>
                The alt text stands in for the image where the image can&apos;t show, and screen
                readers read it out.
              </DialogDescription>
            </DialogHeader>
            <Field label="Alt text">
              <Input value={alt} autoFocus onChange={(e) => setAlt(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={noAlt}>
                Insert image
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
