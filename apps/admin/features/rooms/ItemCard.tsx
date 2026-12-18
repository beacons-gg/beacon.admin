"use client";

import { Did, Facts, RawJson } from "@/components/primitives";
import { OwnerLabel } from "@/features/media";
import type { RoomItem } from "./logic";
import { Photo, Sound } from "./RoomMedia";

/** A game's value as text in full: never markup, and a long one scrolls in place. */
function Value({ value }: { value: unknown }) {
  // A value that was cleared says so, or an older copy of the field above it would read as current.
  const nothing = value === null || value === undefined;
  if (nothing || value === "" || (Array.isArray(value) && value.length === 0))
    return <span className="text-muted-foreground">{nothing ? "None" : "Empty"}</span>;
  const lines = Array.isArray(value) && value.every((v) => typeof v === "string");
  return (
    <div className="max-h-40 overflow-y-auto break-words whitespace-pre-wrap">
      {typeof value === "string" ? value : lines ? value.join("\n") : JSON.stringify(value)}
    </div>
  );
}

/**
 * One item, for any game: its pictures and sounds from the room's own server, the game's fields as
 * text, and the raw entry. `holder` says who the server holds the item for, in the words of the
 * list the item is in.
 */
export function ItemCard({
  origin,
  item,
  holder,
}: {
  origin: string;
  item: RoomItem;
  holder: [label: string, whenNobody: string];
}) {
  return (
    <article className="space-y-2 rounded-lg border p-3" data-testid="room-item">
      <header className="min-w-0">
        <h4 className="truncate text-sm font-medium">{item.title}</h4>
        {item.unique ? <Did value={item.unique} /> : null}
      </header>
      {item.photos.map(([thumb, full], i) =>
        thumb ? (
          <Photo
            key={`${i}:${thumb.hash}`}
            origin={origin}
            thumb={thumb}
            full={full}
            of={item.title}
          />
        ) : null,
      )}
      {item.sounds.map((sound, i) => (
        <Sound key={`${i}:${sound.hash}`} origin={origin} hash={sound.hash} />
      ))}
      <Facts
        rows={[
          [holder[0], item.owner ? <OwnerLabel origin={origin} did={item.owner} /> : holder[1]],
          ["Made by", item.minter ? <OwnerLabel origin={origin} did={item.minter} /> : undefined],
        ]}
      />
      <Facts rows={item.fields.map(([key, value]) => [key, <Value key={key} value={value} />])} />
      <RawJson summary="Raw item" value={item.raw} />
    </article>
  );
}
