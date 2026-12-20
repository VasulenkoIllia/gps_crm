import type { AddSensor, RemoveSensor, ReplaceDevice, ReplaceSim } from "@gps_crm/shared";
import type { RecordScope } from "../../core/access/access.js";
import {
  actorIdOf,
  recordActivities,
  recordActivity,
  type ActivityContext,
  type ActivityEventInput,
} from "../../core/activity/activity.repository.js";
import type { DbOrTx } from "../../core/db/client.js";
import type { AppDeps } from "../../core/deps.js";
import { AppError } from "../../core/errors.js";
import {
  deviceIdOf,
  installDevice,
  installSensor,
  installSim,
  letSimGo,
  lockDevices,
  lockTracker,
  removeSensor,
  replaceSimOf,
  requireContractor,
  takeDevice,
  takeSensor,
  takeTrackerOff,
  type DeviceObjects,
  type Tracker,
} from "../equipment/index.js";
import { notFound } from "../references/index.js";
import { clientSimOf, explainClientSimConflict, simChanges, takeNextSim, type NextSim } from "./objects.client-sim.js";
import { lockLiveObject, lockWorkingObject, objectDisconnected, objectEvent } from "./objects.helpers.js";
import * as repo from "./objects.repository.js";

type ObjectDeps = Pick<AppDeps, "db">;

const NO_SIM_TO_MOVE = "У трекері немає SIM: оберіть нову";
const NO_TRACKER = "На об'єкті немає трекера: спершу встановіть його";

// П8 with the one way out of D71: an object back from the archive has no tracker, and it gets one before it can reconnect
async function lockForReplacement(tx: DbOrTx, id: string, scope: RecordScope): Promise<repo.ObjectRow> {
  const object = await lockLiveObject(tx, id, scope);
  if (object.status === "disconnected" && object.currentDeviceId) throw objectDisconnected();
  return object;
}

async function lockOldTracker(tx: DbOrTx, deviceId: string | null): Promise<Tracker | null> {
  return deviceId ? lockTracker(tx, deviceId) : null;
}

export interface SimStep extends NextSim {
  isMoved: boolean;
}

// О6 of D96: a SIM of the client goes on into the new tracker as one of ours does
async function chooseSim(
  tx: DbOrTx,
  context: ActivityContext,
  object: repo.ObjectRow,
  old: Tracker | null,
  input: ReplaceDevice,
): Promise<SimStep> {
  if (!input.moveSim) return { ...(await takeNextSim(tx, context, object.id, input)), isMoved: false };
  if (old?.simId && old.iccid) return { sim: { id: old.simId, iccid: old.iccid }, clientSim: null, isMoved: true };
  const clientSim = clientSimOf(object);
  if (!clientSim) throw new AppError(409, "no_sim_to_move", NO_SIM_TO_MOVE, { moveSim: NO_SIM_TO_MOVE });
  return { sim: null, clientSim, isMoved: true };
}

// О2 (D93): an object named by the IMEI of its tracker goes by the new one. Back from the archive without a tracker (D71),
// the one it had last is in its history. Read before the new one goes on, or the history would name the new one.
async function nameAfterReplacement(
  tx: DbOrTx,
  object: repo.ObjectRow,
  old: Tracker | null,
  imei: string,
): Promise<string | undefined> {
  const formerImei = old?.imei ?? (await repo.lastDeviceImei(tx, object.id));
  return formerImei !== imei && object.name === formerImei ? imei : undefined;
}

// П14, in one transaction: whatever fails, the object stays on its tracker. The status, the terms and the journal of the
// object do not change: only the object has the history, the tracker is what stood on it.
export async function replaceDevice(
  deps: ObjectDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: ReplaceDevice,
): Promise<void> {
  const actorId = actorIdOf(context);
  await deps.db
    .$transaction(async (tx) => {
      const object = await lockForReplacement(tx, id, scope);
      const contractorId = input.contractorId ?? null;
      const contractor = await requireContractor(tx, contractorId);
      const oldId = object.currentDeviceId;
      const newId = await deviceIdOf(tx, input.device);
      await lockDevices(
        tx,
        [oldId, newId].flatMap((deviceId) => (deviceId ? [deviceId] : [])),
      );
      const old = await lockOldTracker(tx, oldId);
      const device = await takeDevice(tx, context, scope, input.device);
      const name = await nameAfterReplacement(tx, object, old, device.imei);
      const before = { iccid: old?.iccid ?? null, clientSim: clientSimOf(object) };
      const sim = await chooseSim(tx, context, object, old, input);
      const validFrom = input.installedOn;
      if (oldId) {
        const state = input.oldState;
        await takeTrackerOff(tx, { deviceId: oldId, simId: old?.simId ?? null, validTo: validFrom, state, actorId });
      }
      if (old?.simId && !sim.isMoved) await letSimGo(tx, old.simId, actorId);
      const installation = { validFrom, contractorId, actorId };
      await installDevice(tx, id, device.id, installation);
      await repo.setCurrentDevice(tx, id, { currentDeviceId: device.id, name }, actorId);
      if (sim.sim) await installSim(tx, device.id, sim.sim.id, installation);
      if (!sim.isMoved && (before.clientSim || sim.clientSim)) await repo.setClientSim(tx, id, sim.clientSim, actorId);
      const where = { installedOn: validFrom, ...(contractor ? { contractor } : {}) };
      // The lines of this replacement name the object as it is after it
      const named = { ...object, name: name ?? object.name };
      await recordActivities(tx, context, [
        objectEvent("device.replaced", named, {
          details: { ...where, ...(old ? { oldTrackerState: input.oldState } : {}) },
          changes: { imei: [old?.imei ?? null, device.imei], ...(name ? { name: [object.name, name] } : {}) },
        }),
        ...(sim.isMoved
          ? []
          : [
              objectEvent("sim.replaced", named, {
                details: where,
                changes: simChanges(before, { iccid: sim.sim?.iccid ?? null, clientSim: sim.clientSim }),
              }),
            ]),
      ]);
    })
    .catch((error: unknown) => explainClientSimConflict(deps.db, error, input, id));
}

// equipment.md П7
export async function replaceSim(
  deps: ObjectDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: ReplaceSim,
): Promise<void> {
  const actorId = actorIdOf(context);
  await deps.db
    .$transaction(async (tx) => {
      const object = await lockWorkingObject(tx, id, scope);
      const deviceId = object.currentDeviceId;
      const tracker = await lockOldTracker(tx, deviceId);
      if (!deviceId || !tracker) throw new AppError(409, "object_without_tracker", NO_TRACKER);
      const contractorId = input.contractorId ?? null;
      const contractor = await requireContractor(tx, contractorId);
      const before = { iccid: tracker.iccid, clientSim: clientSimOf(object) };
      const next = await takeNextSim(tx, context, id, input);
      await replaceSimOf(tx, deviceId, tracker.simId, input.installedOn, actorId);
      if (next.sim)
        await installSim(tx, deviceId, next.sim.id, { validFrom: input.installedOn, contractorId, actorId });
      // О6 of D96: one of ours in place of the client's, the client's in place of ours, or the client's another number
      if (before.clientSim || next.clientSim) await repo.setClientSim(tx, id, next.clientSim, actorId);
      await recordActivity(
        tx,
        context,
        objectEvent("sim.replaced", object, {
          details: { installedOn: input.installedOn, ...(contractor ? { contractor } : {}) },
          changes: simChanges(before, { iccid: next.sim?.iccid ?? null, clientSim: next.clientSim }),
        }),
      );
    })
    .catch((error: unknown) => explainClientSimConflict(deps.db, error, input, id));
}

export async function addSensor(
  deps: ObjectDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  input: AddSensor,
): Promise<void> {
  await deps.db.$transaction(async (tx) => {
    const object = await lockWorkingObject(tx, id, scope);
    const contractorId = input.contractorId ?? null;
    const contractor = await requireContractor(tx, contractorId);
    const { installedOn } = input;
    const sensor = await takeSensor(tx, context, scope, input.sensor);
    await installSensor(tx, id, sensor.id, { validFrom: installedOn, contractorId, actorId: actorIdOf(context) });
    await recordActivity(
      tx,
      context,
      objectEvent("sensor.installed", object, {
        details: { serialNo: sensor.serialNo, installedOn, ...(contractor ? { contractor } : {}) },
      }),
    );
  });
}

export async function takeSensorOff(
  deps: ObjectDeps,
  context: ActivityContext,
  scope: RecordScope,
  id: string,
  sensorId: string,
  { removedOn }: RemoveSensor,
): Promise<void> {
  await deps.db.$transaction(async (tx) => {
    const object = await lockWorkingObject(tx, id, scope);
    if (!(await removeSensor(tx, id, sensorId, removedOn))) throw notFound();
    await recordActivity(tx, context, objectEvent("sensor.removed", object, { details: { removedOn } }));
  });
}

// П26 (О2, D93): a corrected IMEI of the tracker renames the object that goes by the old one
async function followCorrectedImei(
  tx: DbOrTx,
  deviceId: string,
  imeis: { from: string; to: string },
  actorId: string | null,
): Promise<ActivityEventInput[]> {
  const object = await repo.renameByTrackerImei(tx, deviceId, imeis, actorId);
  if (!object) return [];
  return [objectEvent("object.updated", { ...object, name: imeis.to }, { changes: { name: [imeis.from, imeis.to] } })];
}

export const DEVICE_OBJECTS: DeviceObjects = { followCorrectedImei };
