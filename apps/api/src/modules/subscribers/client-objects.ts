import type { ActivityContext } from "../../core/activity/activity.repository.js";
import type { DbOrTx } from "../../core/db/client.js";
import type { SelectedTariff } from "../references/index.js";

export interface ArchivedObject {
  id: string;
  label: string;
}

// What the client needs from its objects. The objects hang off a client and not the other way round, so this module names
// the need and `objects` fills it, as a restorer of the archive (app.ts joins them).
export interface ClientObjects {
  // objects.md П18, D70: the mirror of an object without its own tariff keeps up with the client. A tariff of another
  // program takes those objects to the server named, each with a line in its journal (D96, Д6): the name comes back for
  // the journal of the client, else null.
  followClientTariff(
    tx: DbOrTx,
    context: ActivityContext,
    subscriberId: string,
    tariff: SelectedTariff,
    serverId: string | undefined,
  ): Promise<string | null>;
  archiveWithClient(
    tx: DbOrTx,
    subscriberId: string,
    batchId: string,
    actorId: string | null,
  ): Promise<ArchivedObject[]>;
  restoreWithClient(tx: DbOrTx, batchId: string): Promise<(ArchivedObject & { subscriberId: string })[]>;
}
