import { describe, expect, it } from "vitest";
import { simSourceInput } from "./sim-source";

describe("simSourceInput", () => {
  const sim = { iccid: "8938012345678901234" };

  it("sends our SIM and leaves the number of a client's one typed before (О6)", () => {
    expect(simSourceInput({ simSource: "ours", sim, clientSim: { msisdn: "0671234567" } })).toEqual({ sim });
    expect(simSourceInput({ sim })).toEqual({ sim });
  });

  it("sends the client's SIM with its number or none, and leaves our SIM typed before", () => {
    expect(simSourceInput({ simSource: "client", sim, clientSim: { msisdn: "0671234567" } })).toEqual({
      clientSim: { msisdn: "0671234567" },
    });
    expect(simSourceInput({ simSource: "client", clientSim: { msisdn: "" } })).toEqual({ clientSim: { msisdn: null } });
    expect(simSourceInput({ simSource: "client" })).toEqual({ clientSim: { msisdn: null } });
  });
});
