import { todayKyiv, type Home, type ObjectStatus, type ProgramCounts } from "@gps_crm/shared";
import type { RecordScope } from "../../core/access/access.js";
import type { DbClient } from "../../core/db/client.js";
import { countObjects } from "../objects/index.js";
import { listActivePrograms } from "../references/index.js";
import { countExpiringContracts, countSubscribers } from "../subscribers/index.js";

// Each program costs the page a count of its clients and one per status of an object on every visit, and the
// reference holds a handful (search-exports.md B)
export const HOME_PROGRAMS_MAX = 10;

// What the person may see: objects without their permission stay empty and the page leaves their place out
export interface HomeScopes {
  clients: RecordScope;
  objects: RecordScope | null;
}

type ProgramRef = Pick<ProgramCounts, "id" | "name">;

async function countProgramObjects(
  db: DbClient,
  programId: string,
  scope: RecordScope,
): Promise<NonNullable<ProgramCounts["objects"]>> {
  const count = (status: ObjectStatus) => countObjects(db, { programId, status }, scope);
  // Named one by one: the type of the result wants every status, so a new one does not compile without its count
  const [active, suspended, repair, disconnected] = await Promise.all([
    count("active"),
    count("suspended"),
    count("repair"),
    count("disconnected"),
  ]);
  return { active, suspended, repair, disconnected };
}

// D93, Г1-Г3: the same capped counts as the lists, so each number is what the list filtered by it says
async function countProgram(
  db: DbClient,
  program: ProgramRef,
  { clients, objects }: HomeScopes,
): Promise<ProgramCounts> {
  const [clientCount, objectCounts] = await Promise.all([
    countSubscribers(db, { programId: program.id }, clients),
    objects ? countProgramObjects(db, program.id, objects) : null,
  ]);
  return { id: program.id, name: program.name, clients: clientCount, objects: objectCounts };
}

// search-exports.md B: short numbers, no analytics (D24)
export async function readHome(db: DbClient, scopes: HomeScopes, now = new Date()): Promise<Home> {
  const { clients, objects } = scopes;
  const [clientCount, activeObjects, expiringContracts, programs] = await Promise.all([
    countSubscribers(db, {}, clients),
    objects ? countObjects(db, { status: "active" }, objects) : null,
    countExpiringContracts(db, clients, todayKyiv(now)),
    listActivePrograms(db, HOME_PROGRAMS_MAX),
  ]);
  // One program after another: a visit to the start page holds five connections of the pool at most, not all of them
  const programCounts: ProgramCounts[] = [];
  for (const program of programs) programCounts.push(await countProgram(db, program, scopes));
  return { counts: { clients: clientCount, activeObjects, expiringContracts }, programs: programCounts };
}
