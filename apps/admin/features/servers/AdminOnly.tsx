"use client";

import type { ReactNode } from "react";
import { describeApiError } from "@/lib/api";
import { notAdminRefusal, trustRefusal } from "./gate";
import { GateNotice } from "./GateNotice";
import { serverLabel } from "./label";
import type { SavedServer } from "./registry";
import { roleFrom } from "./role";
import { useServers } from "./ServersProvider";
import { useAdminStatus } from "./useAdminStatus";

/**
 * Renders `children` for the server at `origin` only once that server has confirmed the wallet is one
 * of its admins: the gate for a screen over public reads, which the server itself refuses nobody. A
 * signed screen needs no such wait, since its requests are refused anyway, so the single-server gate
 * lets a role it doesn't know yet through.
 *
 * The origin may come from a link, so only a saved server whose identity holds is asked anything.
 */
export function AdminOnly({
  origin,
  children,
}: {
  origin: string;
  children: (server: SavedServer) => ReactNode;
}) {
  const known = useServers();
  const server = known.servers.find((s) => s.origin === origin);
  if (!server) {
    return (
      <GateNotice>
        The console has no saved server at <span className="font-mono break-all">{origin}</span>.
        Add the server on the Servers page first.
      </GateNotice>
    );
  }
  const untrusted = trustRefusal(server, known);
  if (untrusted !== undefined) return <GateNotice>{untrusted}</GateNotice>;
  return <ConfirmedAdmin server={server}>{children}</ConfirmedAdmin>;
}

/**
 * The role rung. Any failed status read closes the screen until one answers again (`roleFrom`): SWR
 * keeps the last status through an error, and the server may have refused the account since.
 */
function ConfirmedAdmin({
  server,
  children,
}: {
  server: SavedServer;
  children: (server: SavedServer) => ReactNode;
}) {
  const { data, error } = useAdminStatus(server.origin);
  const role = roleFrom({ data, error });
  if (role === "admin") return children(server);
  return (
    <GateNotice>
      {role === "notAdmin"
        ? notAdminRefusal(server)
        : error
          ? `The console can't confirm that you are an admin of ${serverLabel(server)}, so this screen stays closed. ${describeApiError(error)}`
          : `Checking that you are an admin of ${serverLabel(server)}.`}
    </GateNotice>
  );
}
