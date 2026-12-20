import { normalizeName, reverseDigits, type ClientSim, type ObjectStatus } from "@gps_crm/shared";
import type { RecordScope } from "../../core/access/access.js";
import type { DbOrTx } from "../../core/db/client.js";
import { fromDbDate, toDbDate } from "../../core/db/dates.js";
import type { Prisma } from "../../generated/prisma/client.js";

const OBJECT_ROW = {
  id: true,
  version: true,
  subscriberId: true,
  name: true,
  status: true,
  statusFrom: true,
  connectedOn: true,
  disconnectedOn: true,
  disconnectReasonId: true,
  payerId: true,
  tariffId: true,
  programId: true,
  serverId: true,
  hasOwnTariff: true,
  currentDeviceId: true,
  hasClientSim: true,
  clientSimMsisdn: true,
  note: true,
  archivedAt: true,
} satisfies Prisma.MonitoredObjectSelect;

type RawRow = Prisma.MonitoredObjectGetPayload<{ select: typeof OBJECT_ROW }>;

export interface ObjectRow extends Omit<RawRow, "statusFrom" | "connectedOn" | "disconnectedOn"> {
  statusFrom: string;
  connectedOn: string;
  disconnectedOn: string | null;
}

function toRow({ statusFrom, connectedOn, disconnectedOn, ...row }: RawRow): ObjectRow {
  return {
    ...row,
    statusFrom: fromDbDate(statusFrom),
    connectedOn: fromDbDate(connectedOn),
    disconnectedOn: disconnectedOn && fromDbDate(disconnectedOn),
  };
}

// D85: by the copy of the client's manager on the object. Through the client, a list of own objects by name read the
// table in the order of the list and looked up the client of each: 1.5 s on the seed of 1M.
export function objectWhere(scope: RecordScope): Prisma.MonitoredObjectWhereInput {
  return scope.managerId ? { managerId: scope.managerId } : {};
}

export async function findClientOf(db: DbOrTx, id: string, scope: RecordScope): Promise<string | null> {
  const row = await db.monitoredObject.findFirst({
    where: { id, ...objectWhere(scope) },
    select: { subscriberId: true },
  });
  return row?.subscriberId ?? null;
}

export async function lockRow(tx: DbOrTx, id: string): Promise<ObjectRow | null> {
  await tx.$queryRaw`SELECT 1 FROM objects WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
  const row = await tx.monitoredObject.findUnique({ where: { id }, select: OBJECT_ROW });
  return row && toRow(row);
}

export interface NewObject {
  subscriberId: string;
  name: string;
  status: ObjectStatus;
  statusFrom: string;
  connectedOn: string;
  disconnectReasonId: string | null;
  payerId: string;
  tariff: TariffMirror;
  hasOwnTariff: boolean;
  tariffFrom: string;
  currentDeviceId: string;
  // О6 of D96: a SIM of the client's own instead of one of ours
  clientSim: ClientSim | null;
  note: string | null;
  createdBy: string | null;
}

export interface TariffMirror {
  tariffId: string;
  programId: string;
  serverId: string;
}

// О6 of D96: no SIM of the client clears all three, as a SIM of ours goes on or the object goes to the archive
function clientSimColumns(clientSim: ClientSim | null) {
  const msisdn = clientSim?.msisdn ?? null;
  return {
    hasClientSim: clientSim !== null,
    clientSimMsisdn: msisdn,
    clientSimMsisdnRev: msisdn ? reverseDigits(msisdn) : null,
  };
}

export async function insertObject(tx: DbOrTx, input: NewObject): Promise<string> {
  const { tariff, statusFrom, connectedOn, tariffFrom, clientSim, createdBy, ...fields } = input;
  const { tariffId, programId, serverId } = tariff;
  const row = await tx.monitoredObject.create({
    data: {
      ...fields,
      ...clientSimColumns(clientSim),
      tariffId,
      programId,
      serverId,
      tariffFrom: toDbDate(tariffFrom),
      nameNorm: normalizeName(input.name),
      statusFrom: toDbDate(statusFrom),
      connectedOn: toDbDate(connectedOn),
      disconnectedOn: input.status === "disconnected" ? toDbDate(statusFrom) : null,
      createdBy,
      updatedBy: createdBy,
    },
    select: { id: true },
  });
  return row.id;
}

export async function updateObject(
  tx: DbOrTx,
  id: string,
  input: { name: string; note: string | null },
  updatedBy: string | null,
): Promise<void> {
  await tx.monitoredObject.update({
    where: { id },
    data: { ...input, nameNorm: normalizeName(input.name), updatedBy, version: { increment: 1 } },
  });
}

export interface StatusObject {
  id: string;
  name: string;
  subscriberId: string;
  statusFrom: string;
}

// К11 (D93): the live objects of a client in one status, after the lock of the client (as lockObject). One statement, so
// what comes back is exactly what got locked.
export async function lockClientObjectsIn(
  tx: DbOrTx,
  subscriberId: string,
  status: ObjectStatus,
): Promise<StatusObject[]> {
  const rows = await tx.$queryRaw<{ id: string; name: string; subscriberId: string; statusFrom: Date }[]>`
    SELECT id, name, subscriber_id AS "subscriberId", status_from AS "statusFrom" FROM objects
    WHERE subscriber_id = ${subscriberId}::uuid AND status = ${status}::object_status AND archived_at IS NULL
    ORDER BY id FOR NO KEY UPDATE
  `;
  return rows.map(({ statusFrom, ...row }) => ({ ...row, statusFrom: fromDbDate(statusFrom) }));
}

export interface NewStatusPeriod {
  status: ObjectStatus;
  validFrom: string;
  reasonId: string | null;
  note: string | null;
  createdBy: string | null;
}

// A list of objects, one for a change of its own and all of a client in one status for К11 (D93)
export async function openStatusPeriods(tx: DbOrTx, objectIds: string[], period: NewStatusPeriod): Promise<void> {
  const { validFrom, ...fields } = period;
  const date = toDbDate(validFrom);
  await tx.objectStatusPeriod.createMany({
    data: objectIds.map((objectId) => ({ ...fields, objectId, validFrom: date })),
  });
}

export async function closeStatusPeriods(tx: DbOrTx, objectIds: string[], validTo: string): Promise<void> {
  await tx.objectStatusPeriod.updateMany({
    where: { objectId: { in: objectIds }, validTo: null },
    data: { validTo: toDbDate(validTo) },
  });
}

// The version moves on a change of the record and on the archive, not on an action with a date of its own (D61): a form
// of the name stays open across a change of status
export async function mirrorStatus(
  tx: DbOrTx,
  ids: string[],
  period: NewStatusPeriod,
  updatedBy: string | null,
): Promise<void> {
  const validFrom = toDbDate(period.validFrom);
  const isOff = period.status === "disconnected";
  await tx.monitoredObject.updateMany({
    where: { id: { in: ids } },
    data: {
      status: period.status,
      statusFrom: validFrom,
      disconnectedOn: isOff ? validFrom : null,
      disconnectReasonId: isOff ? period.reasonId : null,
      updatedBy,
    },
  });
}

export interface TermRow {
  id: string;
  payerId: string;
  ownTariffId: string | null;
  validFrom: string;
  validTo: string | null;
}

export async function findTerms(tx: DbOrTx, objectId: string): Promise<TermRow[]> {
  const rows = await tx.objectServiceTerm.findMany({
    where: { objectId },
    orderBy: [{ validFrom: "desc" }, { id: "desc" }],
    select: { id: true, payerId: true, ownTariffId: true, validFrom: true, validTo: true },
  });
  return rows.map(({ validFrom, validTo, ...row }) => ({
    ...row,
    validFrom: fromDbDate(validFrom),
    validTo: validTo && fromDbDate(validTo),
  }));
}

export interface NewTerm {
  payerId: string;
  ownTariffId: string | null;
  validFrom: string;
  validTo: string | null;
  createdBy: string | null;
}

export async function openTerm(tx: DbOrTx, objectId: string, term: NewTerm): Promise<void> {
  const { validFrom, validTo, ...fields } = term;
  await tx.objectServiceTerm.create({
    data: { ...fields, objectId, validFrom: toDbDate(validFrom), validTo: validTo && toDbDate(validTo) },
  });
}

export async function closeTerm(tx: DbOrTx, id: string, validTo: string): Promise<void> {
  await tx.objectServiceTerm.update({ where: { id }, data: { validTo: toDbDate(validTo) } });
}

export async function setTermPayer(tx: DbOrTx, id: string, payerId: string): Promise<void> {
  await tx.objectServiceTerm.update({ where: { id }, data: { payerId } });
}

export interface TermsMirror extends TariffMirror {
  payerId: string;
  hasOwnTariff: boolean;
  tariffFrom: string;
}

export async function mirrorTerms(
  tx: DbOrTx,
  id: string,
  { tariffFrom, ...mirror }: TermsMirror,
  updatedBy: string | null,
): Promise<void> {
  await tx.monitoredObject.update({ where: { id }, data: { ...mirror, tariffFrom: toDbDate(tariffFrom), updatedBy } });
}

// D96, Д6: the server of the object alone; the program and the tariff stay as they are
export async function setServer(tx: DbOrTx, id: string, serverId: string, updatedBy: string | null): Promise<void> {
  await tx.monitoredObject.update({ where: { id }, data: { serverId, updatedBy } });
}

// D96, Д6: an object on the client's tariff in another program than this one, which a new tariff takes out of its program
export interface MovingObject {
  id: string;
  name: string;
  subscriberId: string;
  serverName: string;
}

// The objects on the client's tariff that a tariff of another program moves, archived ones too, with the server they
// leave: it has no history, so the journal of each keeps it (D96, Д6). One client's objects, as the status of them all
export async function findFollowersOutside(
  tx: DbOrTx,
  subscriberId: string,
  programId: string,
): Promise<MovingObject[]> {
  const rows = await tx.monitoredObject.findMany({
    where: { subscriberId, hasOwnTariff: false, programId: { not: programId } },
    select: { id: true, name: true, subscriberId: true, server: { select: { name: true } } },
    orderBy: { id: "asc" },
  });
  return rows.map(({ server, ...row }) => ({ ...row, serverName: server.name }));
}

// The server comes only with a move to another program (D96, Д6)
export async function followTariff(
  tx: DbOrTx,
  subscriberId: string,
  tariff: Omit<TariffMirror, "serverId"> & { serverId?: string },
  updatedBy: string | null,
): Promise<void> {
  await tx.monitoredObject.updateMany({
    where: { subscriberId, hasOwnTariff: false },
    data: { ...tariff, updatedBy },
  });
}

// The tracker that stood on the object last: for an object back from the archive without one (D71)
export async function lastDeviceImei(tx: DbOrTx, objectId: string): Promise<string | null> {
  const row = await tx.deviceInstallation.findFirst({
    where: { objectId },
    orderBy: [{ validFrom: "desc" }, { id: "desc" }],
    select: { device: { select: { imei: true } } },
  });
  return row?.device.imei ?? null;
}

// A new name is a change of the record: an open form of «Змінити» with the old one must not write it back (D59)
function renamedTo(name: string) {
  return { name, nameNorm: normalizeName(name), version: { increment: 1 } };
}

export async function setCurrentDevice(
  tx: DbOrTx,
  id: string,
  change: { currentDeviceId: string; name?: string },
  updatedBy: string | null,
): Promise<void> {
  const { currentDeviceId, name } = change;
  const renamed = name === undefined ? {} : renamedTo(name);
  await tx.monitoredObject.update({ where: { id }, data: { currentDeviceId, ...renamed, updatedBy } });
}

export async function setClientSim(
  tx: DbOrTx,
  id: string,
  clientSim: ClientSim | null,
  updatedBy: string | null,
): Promise<void> {
  await tx.monitoredObject.update({ where: { id }, data: { ...clientSimColumns(clientSim), updatedBy } });
}

// П26: the object on a tracker, if it goes by the IMEI the tracker had
export async function renameByTrackerImei(
  tx: DbOrTx,
  deviceId: string,
  imeis: { from: string; to: string },
  updatedBy: string | null,
): Promise<{ id: string; subscriberId: string } | null> {
  const object = await tx.monitoredObject.findFirst({
    where: { currentDeviceId: deviceId, name: imeis.from },
    select: { id: true, subscriberId: true },
  });
  if (!object) return null;
  await tx.monitoredObject.update({ where: { id: object.id }, data: { ...renamedTo(imeis.to), updatedBy } });
  return object;
}

export interface AddonPeriod {
  id: string;
  validFrom: string;
  validTo: string | null;
}

export async function findAddonPeriods(tx: DbOrTx, objectId: string, addonId: string): Promise<AddonPeriod[]> {
  const rows = await tx.objectAddonPeriod.findMany({
    where: { objectId, addonId },
    orderBy: [{ validFrom: "desc" }, { id: "desc" }],
    select: { id: true, validFrom: true, validTo: true },
  });
  return rows.map(({ id, validFrom, validTo }) => ({
    id,
    validFrom: fromDbDate(validFrom),
    validTo: validTo && fromDbDate(validTo),
  }));
}

export async function openAddon(
  tx: DbOrTx,
  objectId: string,
  addonId: string,
  validFrom: string,
  createdBy: string | null,
): Promise<void> {
  await tx.objectAddonPeriod.create({ data: { objectId, addonId, validFrom: toDbDate(validFrom), createdBy } });
}

export async function closeAddon(tx: DbOrTx, id: string, validTo: string): Promise<void> {
  await tx.objectAddonPeriod.update({ where: { id }, data: { validTo: toDbDate(validTo) } });
}

export interface LiveObject {
  id: string;
  name: string;
  currentDeviceId: string | null;
}

export function findLiveObjectsOf(tx: DbOrTx, subscriberId: string): Promise<LiveObject[]> {
  return tx.monitoredObject.findMany({
    where: { subscriberId, archivedAt: null },
    select: { id: true, name: true, currentDeviceId: true },
  });
}

// D71: what stood on the object has been let go by now, so it comes back with nothing on it, a SIM of the client neither
// (О6 of D96): its number stays in the journal of the object
export async function archiveObjects(
  tx: DbOrTx,
  ids: string[],
  batchId: string,
  archivedBy: string | null,
): Promise<void> {
  await tx.monitoredObject.updateMany({
    where: { id: { in: ids } },
    data: {
      archivedAt: new Date(),
      archivedBy,
      archiveBatchId: batchId,
      currentDeviceId: null,
      ...clientSimColumns(null),
      updatedBy: archivedBy,
      version: { increment: 1 },
    },
  });
}

export interface BatchObject {
  id: string;
  name: string;
  subscriberId: string;
  subscriber: { name: string; archivedAt: Date | null };
}

export function findObjectsOfBatch(tx: DbOrTx, batchId: string): Promise<BatchObject[]> {
  return tx.monitoredObject.findMany({
    where: { archiveBatchId: batchId },
    select: {
      id: true,
      name: true,
      subscriberId: true,
      subscriber: { select: { name: true, archivedAt: true } },
    },
  });
}

export async function clearObjectBatch(tx: DbOrTx, batchId: string): Promise<void> {
  await tx.monitoredObject.updateMany({
    where: { archiveBatchId: batchId },
    data: { archivedAt: null, archivedBy: null, archiveBatchId: null, version: { increment: 1 } },
  });
}

export async function countHistory(tx: DbOrTx, object: Pick<ObjectRow, "id" | "currentDeviceId">) {
  const [statuses, devices, firstDevice, closedSensors] = await Promise.all([
    tx.objectStatusPeriod.count({ where: { objectId: object.id } }),
    tx.deviceInstallation.count({ where: { objectId: object.id } }),
    tx.deviceInstallation.findFirst({
      where: { objectId: object.id },
      orderBy: { validFrom: "asc" },
      select: { validFrom: true },
    }),
    tx.sensorInstallation.count({ where: { objectId: object.id, validTo: { not: null } } }),
  ]);
  // A tracker keeps the SIM records of its earlier lives: only those from this object on are its history
  const sims =
    object.currentDeviceId && firstDevice
      ? await tx.simInstallation.count({
          where: { deviceId: object.currentDeviceId, validFrom: { gte: firstDevice.validFrom } },
        })
      : 0;
  return { statuses, devices, sims, closedSensors };
}

// Only what the checks left: the first version of everything, and nothing cascades
export async function deleteObjectRows(tx: DbOrTx, id: string): Promise<void> {
  await tx.objectAddonPeriod.deleteMany({ where: { objectId: id } });
  await tx.objectServiceTerm.deleteMany({ where: { objectId: id } });
  await tx.objectStatusPeriod.deleteMany({ where: { objectId: id } });
  await tx.monitoredObject.delete({ where: { id } });
}
