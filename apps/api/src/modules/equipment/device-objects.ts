import type { ActivityEventInput } from "../../core/activity/activity.repository.js";
import type { DbOrTx } from "../../core/db/client.js";

// What a tracker needs from the object it stands on. Objects hang off the equipment and not the other way round, so this
// module names the need and `objects` fills it (app.ts joins them), as `ClientObjects` does for a client.
export interface DeviceObjects {
  // objects.md П26 (О2, D93): an object named by the IMEI of its tracker takes the corrected one. Under the lock of the
  // place of the tracker; gives the lines of the journal of the object.
  followCorrectedImei(
    tx: DbOrTx,
    deviceId: string,
    imeis: { from: string; to: string },
    actorId: string | null,
  ): Promise<ActivityEventInput[]>;
}
