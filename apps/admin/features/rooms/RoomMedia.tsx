"use client";

import type { Media } from "@beaconsgg/protocol-types";
import { useState } from "react";
import { Did } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { ImagePreview, mediaUrl } from "@/features/media";

/**
 * The line shown for a file that didn't load. An element's error doesn't say whether the server has
 * no copy or only failed to answer, so the line claims neither and offers another try.
 */
function NotLoaded({ kind, hash, onRetry }: { kind: string; hash: string; onRetry: () => void }) {
  return (
    <p className="text-xs text-muted-foreground">
      The {kind} <Did value={hash} /> didn&apos;t load from this server. The server may hold no
      copy.{" "}
      <Button variant="link" size="xs" onClick={onRetry}>
        Try again
      </Button>
    </p>
  );
}

/** A photo from the room's own server. */
export function Photo({
  origin,
  thumb,
  full,
  of,
}: {
  origin: string;
  thumb: Media;
  full: Media | undefined;
  /** What the photo is of. */
  of: string;
}) {
  const [attempt, setAttempt] = useState(0);
  return (
    <ImagePreview
      key={attempt}
      origin={origin}
      hash={thumb.hash}
      full={full?.hash}
      description={of}
      fallback={
        <NotLoaded kind="image" hash={thumb.hash} onRetry={() => setAttempt(attempt + 1)} />
      }
    />
  );
}

/** A sound from the room's own server, loaded only when played. */
export function Sound({ origin, hash }: { origin: string; hash: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <NotLoaded kind="sound" hash={hash} onRetry={() => setFailed(false)} />;
  return (
    <audio
      controls
      preload="none"
      src={mediaUrl(origin, hash)}
      onError={() => setFailed(true)}
      className="w-full"
    />
  );
}
