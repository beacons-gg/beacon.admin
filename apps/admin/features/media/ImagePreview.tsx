"use client";

import { useState, type ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { mediaUrl } from "./url";

/**
 * A 16:9 thumbnail of one image in a server's media store (most uploads are 16:9) that opens full
 * size, or `fallback` when the image doesn't load. Either size stands in for
 * the other when only one loads. The bytes come from `origin` alone, whatever
 * other hosts a media entry names.
 */
export function ImagePreview({
  origin,
  hash,
  full = hash,
  description,
  fallback,
}: {
  origin: string;
  hash: string;
  /** The full-size image, when it is stored apart from the thumbnail. */
  full?: string | undefined;
  description: string;
  fallback: ReactNode;
}) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const thumb = [hash, full].find((h) => !failed.includes(h));
  if (thumb === undefined) return fallback;
  const large = failed.includes(full) ? thumb : full;
  return (
    <Dialog>
      <DialogTrigger asChild>
        {/* A plain <img>, not next/image: the src is content-addressed on an arbitrary remote server
            (no Next image loader/domain allowlist applies), and the bytes are immutable + cache-immortal. */}
        <button
          type="button"
          aria-label="Open the image full size"
          className="block aspect-video w-full cursor-zoom-in overflow-hidden rounded-md bg-muted"
        >
          <img
            src={mediaUrl(origin, thumb)}
            alt=""
            loading="lazy"
            onError={() => setFailed([...failed, thumb])}
            className="h-full w-full object-cover"
          />
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="truncate font-mono text-sm">{large}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <img
          src={mediaUrl(origin, large)}
          alt=""
          onError={() => setFailed([...failed, large])}
          className="max-h-[75vh] w-full rounded-md bg-muted object-contain"
        />
      </DialogContent>
    </Dialog>
  );
}
