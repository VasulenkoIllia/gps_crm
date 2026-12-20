// О6 of D96: the SIM of an object is one of ours or the client's own, with its number at most (objects.md П30)
export const SIM_SOURCES = { ours: "Наша SIM-картка", client: "SIM клієнта" } as const;
export type SimSource = keyof typeof SIM_SOURCES;

export interface SimSourceValues {
  simSource?: SimSource;
  sim?: object;
  clientSim?: { msisdn?: string };
}

interface SimSourceInput {
  sim?: object;
  clientSim?: { msisdn: string | null };
}

// Only the side chosen goes to the server, and not the switch itself. The forms drop a field once it is hidden
// (`preserve: false`), so going back to the other side starts it empty.
export function simSourceInput({ simSource, sim, clientSim }: SimSourceValues): SimSourceInput {
  if (simSource === "client") return { clientSim: { msisdn: clientSim?.msisdn || null } };
  return { sim };
}
