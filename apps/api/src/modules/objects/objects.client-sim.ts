import { hasOneSim, SIM_SOURCE_TEXT, type ClientSim, type SimChoice } from "@gps_crm/shared";
import type { ActivityContext } from "../../core/activity/activity.repository.js";
import { isUniqueViolation, type DbOrTx } from "../../core/db/client.js";
import { AppError } from "../../core/errors.js";
import { assertClientSimNumberFree, takeSim } from "../equipment/index.js";
import type { FieldChanges } from "../references/index.js";

// О6 of D96 (objects.md П30): a SIM of the client's own stays out of the register and the stock of SIMs. The object keeps
// it with its number at most, as the current value with no dates: our SIMs have the history of installations.

const NUMBER_FIELD = "clientSim.msisdn";

// What stands in the tracker of an object: one of ours by its ICCID or SN, or the client's
interface SimSide {
  iccid: string | null;
  clientSim: ClientSim | null;
}

export interface NextSim {
  sim: { id: string; iccid: string } | null;
  clientSim: ClientSim | null;
}

export function clientSimOf(row: { hasClientSim: boolean; clientSimMsisdn: string | null }): ClientSim | null {
  return row.hasClientSim ? { msisdn: row.clientSimMsisdn } : null;
}

// The facts of a line of the journal for a SIM put in: a SIM of the client has no record of ours, and the line says so
export function installedSimFacts({ sim, clientSim }: NextSim): Record<string, unknown> {
  if (sim) return { iccid: sim.iccid };
  if (!clientSim) return {};
  return { clientSim: true, ...(clientSim.msisdn ? { clientSimMsisdn: clientSim.msisdn } : {}) };
}

// A line of the journal names only what differs: the ICCID, whether the SIM is the client's and its number
export function simChanges(before: SimSide, after: SimSide): FieldChanges {
  const pairs: FieldChanges = {
    iccid: [before.iccid, after.iccid],
    clientSim: [before.clientSim !== null, after.clientSim !== null],
    clientSimMsisdn: [before.clientSim?.msisdn ?? null, after.clientSim?.msisdn ?? null],
  };
  return Object.fromEntries(Object.entries(pairs).filter(([, [from, to]]) => from !== to));
}

// The SIM a form put in, one of ours or the client's. The schemas let exactly one through; a caller past them gets the
// same words rather than an object left without a SIM. `objectId`: the object whose own number it may already be, as
// when one of ours with the number of the client's SIM takes its place.
export async function takeNextSim(
  tx: DbOrTx,
  context: ActivityContext,
  objectId: string | undefined,
  input: { sim?: SimChoice; clientSim?: ClientSim },
): Promise<NextSim> {
  if (!hasOneSim(input)) {
    throw new AppError(422, "sim_source", SIM_SOURCE_TEXT, { sim: SIM_SOURCE_TEXT });
  }
  if (input.sim) return { sim: await takeSim(tx, context, input.sim, objectId), clientSim: null };
  const clientSim = input.clientSim ?? null;
  if (clientSim) await assertClientSimNumberFree(tx, clientSim.msisdn, NUMBER_FIELD, objectId);
  return { sim: null, clientSim };
}

// Two people put one number on two objects at once: the unique index refuses the second, and here it gets the words of
// the check that came too early. Any other refusal goes on as it was.
export async function explainClientSimConflict(
  db: DbOrTx,
  error: unknown,
  input: { clientSim?: ClientSim },
  objectId?: string,
): Promise<never> {
  const msisdn = input.clientSim?.msisdn;
  if (isUniqueViolation(error) && msisdn) await assertClientSimNumberFree(db, msisdn, NUMBER_FIELD, objectId);
  throw error;
}
