import type {
  AddonList,
  CostSubjectType,
  PriceEntry,
  ReferenceListQuery,
  ServerList,
  SimpleReferenceKind,
  SimpleReferenceList,
  SimPlanList,
  TariffList,
} from "@gps_crm/shared";
import type { DbOrTx } from "../../core/db/client.js";
import { fromDbDate } from "../../core/db/dates.js";
import { SIMPLE_LIST_ROW, simpleTable } from "./references.repository.js";

const LIST_ROW = { id: true, name: true, isActive: true, version: true, archiveBatchId: true } as const;

// D96, Д2: a deactivated record goes below every active one, and each part keeps the order of its list
const ACTIVE_FIRST = { isActive: "desc" } as const;

// The order of a simple reference on its screen and wherever it is listed for a choice (references.md §5)
const SIMPLE_ORDER: { sortOrder?: "asc"; nameNorm?: "asc"; id?: "asc" }[] = [
  { sortOrder: "asc" },
  { nameNorm: "asc" },
  { id: "asc" },
];

// The first `limit` active programs in the order of the reference: a deactivated one has left the choice in forms
export function listActivePrograms(db: DbOrTx, limit: number): Promise<{ id: string; name: string }[]> {
  return db.program.findMany({
    where: { isActive: true },
    orderBy: SIMPLE_ORDER,
    select: { id: true, name: true },
    take: limit,
  });
}

function statusWhere(query: ReferenceListQuery) {
  return query.status ? { isActive: query.status === "active" } : {};
}

// Servers and tariffs alone take it: the route refuses it for the rest (D96, Д3)
function programWhere(query: ReferenceListQuery) {
  return { ...statusWhere(query), ...(query.programId ? { programId: query.programId } : {}) };
}

// Prisma's own cursor walks whatever order the list has, so each list keeps its natural one (references.md §5)
function pageArgs(query: ReferenceListQuery) {
  return { take: query.limit + 1, ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}) };
}

function toPage<T extends { id: string }>(rows: T[], limit: number) {
  const page = rows.slice(0, limit);
  return { page, nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
}

function toEntry(row: { id: string; amountKop: bigint; validFrom: Date }): PriceEntry {
  return { id: row.id, amountKop: Number(row.amountKop), validFrom: fromDbDate(row.validFrom) };
}

async function readCosts(
  db: DbOrTx,
  subjectType: CostSubjectType,
  subjectIds: string[],
): Promise<Map<string, PriceEntry[]>> {
  const rows = await db.costPrice.findMany({
    where: { subjectType, subjectId: { in: subjectIds } },
    orderBy: { validFrom: "asc" },
    select: { id: true, subjectId: true, costKop: true, validFrom: true },
  });
  const costs = new Map<string, PriceEntry[]>();
  for (const row of rows) {
    const entry = toEntry({ id: row.id, amountKop: row.costKop, validFrom: row.validFrom });
    costs.set(row.subjectId, [...(costs.get(row.subjectId) ?? []), entry]);
  }
  return costs;
}

// Costs are asked for only on behalf of a person who may see them: a null keeps them out of the answer altogether
function costsOf(
  db: DbOrTx,
  subjectType: CostSubjectType,
  subjectIds: string[],
  canReadCost: boolean,
): Promise<Map<string, PriceEntry[]>> | null {
  return canReadCost ? readCosts(db, subjectType, subjectIds) : null;
}

export async function listSimple(
  db: DbOrTx,
  kind: SimpleReferenceKind,
  query: ReferenceListQuery,
): Promise<SimpleReferenceList> {
  const rows = await simpleTable(db, kind).findMany({
    where: statusWhere(query),
    orderBy: [ACTIVE_FIRST, ...SIMPLE_ORDER],
    select: SIMPLE_LIST_ROW,
    ...pageArgs(query),
  });
  const { page, nextCursor } = toPage(rows, query.limit);
  return { items: page, nextCursor };
}

export async function listServers(db: DbOrTx, query: ReferenceListQuery, canReadCost: boolean): Promise<ServerList> {
  const rows = await db.monitoringServer.findMany({
    where: programWhere(query),
    orderBy: [ACTIVE_FIRST, { programId: "asc" }, { nameNorm: "asc" }, { id: "asc" }],
    select: { ...LIST_ROW, url: true, programId: true, program: { select: { name: true } } },
    ...pageArgs(query),
  });
  const { page, nextCursor } = toPage(rows, query.limit);
  const costs = await costsOf(
    db,
    "server",
    page.map(({ id }) => id),
    canReadCost,
  );
  return {
    items: page.map(({ program, ...row }) => ({
      ...row,
      programName: program.name,
      costs: costs ? (costs.get(row.id) ?? []) : null,
    })),
    nextCursor,
  };
}

// D84: by the index of live clients per tariff, for the tariffs of the page. A count through the relation grouped every
// live client by tariff and program, which no index holds: one pass over the table for each page.
async function countClientsPerTariff(db: DbOrTx, tariffIds: string[]): Promise<Map<string, number>> {
  if (tariffIds.length === 0) return new Map();
  const rows = await db.subscriber.groupBy({
    by: ["tariffId"],
    where: { tariffId: { in: tariffIds }, archivedAt: null },
    _count: { _all: true },
  });
  return new Map(rows.map(({ tariffId, _count }) => [tariffId, _count._all]));
}

export async function listTariffs(db: DbOrTx, query: ReferenceListQuery): Promise<TariffList> {
  const rows = await db.tariff.findMany({
    where: programWhere(query),
    orderBy: [
      ACTIVE_FIRST,
      { programId: "asc" },
      { serverId: "asc" },
      { nameNorm: "asc" },
      { billingModel: "asc" },
      { id: "asc" },
    ],
    select: {
      ...LIST_ROW,
      programId: true,
      serverId: true,
      billingModel: true,
      priceKop: true,
      selectedAt: true,
      program: { select: { name: true } },
      server: { select: { name: true } },
      // D88: the tariff this one was made from, and the latest made from this one (ids are uuidv7: by id is by time)
      basedOn: { select: { name: true } },
      versions: { orderBy: { id: "desc" }, take: 1, select: { name: true } },
    },
    ...pageArgs(query),
  });
  const { page, nextCursor } = toPage(rows, query.limit);
  const clients = await countClientsPerTariff(
    db,
    page.map(({ id }) => id),
  );
  return {
    items: page.map(({ program, server, selectedAt, priceKop, basedOn, versions, ...row }) => ({
      ...row,
      priceKop: Number(priceKop),
      isSelected: selectedAt !== null,
      programName: program.name,
      serverName: server.name,
      clientCount: clients.get(row.id) ?? 0,
      basedOnName: basedOn?.name ?? null,
      newerVersionName: versions[0]?.name ?? null,
    })),
    nextCursor,
  };
}

export async function listAddons(db: DbOrTx, query: ReferenceListQuery, canReadCost: boolean): Promise<AddonList> {
  const rows = await db.addon.findMany({
    where: statusWhere(query),
    orderBy: [ACTIVE_FIRST, { nameNorm: "asc" }, { id: "asc" }],
    select: {
      ...LIST_ROW,
      programs: { select: { program: { select: { id: true, name: true } } } },
      prices: { orderBy: { validFrom: "asc" }, select: { id: true, priceKop: true, validFrom: true } },
    },
    ...pageArgs(query),
  });
  const { page, nextCursor } = toPage(rows, query.limit);
  const costs = await costsOf(
    db,
    "addon",
    page.map(({ id }) => id),
    canReadCost,
  );
  return {
    items: page.map(({ programs, prices, ...row }) => ({
      ...row,
      programs: programs.map(({ program }) => program),
      prices: prices.map(({ priceKop, ...price }) => toEntry({ ...price, amountKop: priceKop })),
      costs: costs ? (costs.get(row.id) ?? []) : null,
    })),
    nextCursor,
  };
}

export async function listSimPlans(db: DbOrTx, query: ReferenceListQuery, canReadCost: boolean): Promise<SimPlanList> {
  const rows = await db.simPlan.findMany({
    where: statusWhere(query),
    orderBy: [ACTIVE_FIRST, { operatorId: "asc" }, { sortOrder: "asc" }, { nameNorm: "asc" }, { id: "asc" }],
    select: { ...SIMPLE_LIST_ROW, operatorId: true, operator: { select: { name: true } } },
    ...pageArgs(query),
  });
  const { page, nextCursor } = toPage(rows, query.limit);
  const costs = await costsOf(
    db,
    "sim_plan",
    page.map(({ id }) => id),
    canReadCost,
  );
  return {
    items: page.map(({ operator, ...row }) => ({
      ...row,
      operatorName: operator.name,
      costs: costs ? (costs.get(row.id) ?? []) : null,
    })),
    nextCursor,
  };
}
