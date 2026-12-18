import { PageBody } from "@/components/primitives";
import { RoomPanel } from "@/features/rooms";

/** `?server=<origin>&id=<room id>`, and `&item=<unique>` to show one of its items first. */
export default async function RoomPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { server, id, item } = await searchParams;
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" && value !== "" ? value : undefined;
  return (
    <PageBody>
      <RoomPanel origin={one(server)} id={one(id)} item={one(item)} />
    </PageBody>
  );
}
