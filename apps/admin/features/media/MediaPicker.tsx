"use client";

import type { Wallet } from "@beaconsgg/identity";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ErrorText } from "@/components/primitives";
import { describeApiError } from "@/lib/api";
import { mediaUrl } from "./url";
import { useMediaList } from "./useMediaList";

/**
 * A button that opens the server's media store, newest first, and hands back the hash of the image
 * the operator picks. The store's other media (audio) is left out of the grid. Reads through the
 * same signed `admin.media.list` pages as the media browser, and only while the dialog is open.
 */
export function MediaPicker({
  origin,
  wallet,
  disabled,
  onPick,
}: {
  origin: string;
  wallet: Wallet;
  disabled?: boolean;
  onPick: (hash: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled}>
          Choose from media
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose an image</DialogTitle>
          <DialogDescription>
            The images in this server&apos;s media store, newest first.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <PickerGrid
            origin={origin}
            wallet={wallet}
            onPick={(hash) => {
              setOpen(false);
              onPick(hash);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PickerGrid({
  origin,
  wallet,
  onPick,
}: {
  origin: string;
  wallet: Wallet;
  onPick: (hash: string) => void;
}) {
  const { items, loading, error, hasMore, loadMore } = useMediaList(origin, wallet, {}, "recent");
  const images = items.filter((item) => item.type.startsWith("image/"));
  return (
    <div className="space-y-3">
      <ErrorText>{error ? describeApiError(error) : undefined}</ErrorText>
      {images.length === 0 && !loading && !error && !hasMore ? (
        <p className="text-sm text-muted-foreground">The media store holds no images yet.</p>
      ) : null}
      <div className="grid max-h-[60vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
        {images.map((item) => (
          <button
            key={item.hash}
            type="button"
            title={item.hash}
            className="block aspect-video overflow-hidden rounded-md bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onPick(item.hash)}
          >
            {/* A plain <img>: the source is content-addressed on an arbitrary remote server. */}
            <img
              src={mediaUrl(origin, item.hash)}
              alt={`Media ${item.hash}`}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </button>
        ))}
      </div>
      {hasMore ? (
        <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={loadMore}>
          {loading ? "Loading…" : "Load more"}
        </Button>
      ) : null}
    </div>
  );
}
