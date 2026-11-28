import type { IdSeries } from "@gps_crm/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase } from "../../core/db/test-database.js";
import { createPlace, items, withoutPermission } from "../../test-references.js";
import { clientForm, resetClients, startClientApi, type ClientApi } from "../../test-clients.js";

const PATH = "/subscriber-id-series";

describe("series of ID", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let client: ClientApi;

  const list = async () => items<IdSeries>(await client.call("GET", PATH));
  const named = async (name: string) => {
    const series = (await list()).find((row) => row.name === name);
    if (!series) throw new Error(`no series ${name}`);
    return series;
  };
  const formOf = (series: IdSeries, fields: object = {}) => ({
    name: series.name,
    programId: series.programId,
    prefix: series.prefix,
    rangeFrom: series.rangeFrom,
    rangeTo: series.rangeTo,
    nextNumber: series.nextNumber,
    types: series.types,
    version: series.version,
    ...fields,
  });
  const newSeries = (fields: object = {}) => ({
    name: "Нова",
    programId: client.place.programId,
    rangeFrom: 100_000,
    rangeTo: 199_999,
    nextNumber: 100_000,
    types: [],
    ...fields,
  });

  beforeAll(async () => {
    client = await startClientApi(db, owner);
  });

  beforeEach(async () => {
    await resetClients(client, owner);
  });

  afterAll(async () => {
    await client.app.close();
    await db.$disconnect();
    await owner.$disconnect();
  });

  it("shows the program of each series and what is left in it", async () => {
    await client.createClient();

    expect(await list()).toEqual([
      expect.objectContaining({ name: "Фізособи", programName: "Програма 1", types: ["B2C"], numbersLeft: 39_999 }),
      expect.objectContaining({ name: "Юрособи", programName: "Програма 1", nextNumber: 50_000, numbersLeft: 50_000 }),
    ]);
  });

  // К2 of D93
  it("gives a client of its program and type its letters and its next number", async () => {
    const series = await named("Юрособи");
    await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { prefix: "u" }));

    expect((await client.createClient({ type: "B2B", taxId: "12345678" })).code).toBe("U50000");
    expect((await named("Юрособи")).prefix).toBe("U");
  });

  it("takes numbers for the type of one program only", async () => {
    const other = await createPlace(client, "Програма 2", "Сервер 2");
    const response = await client.call("POST", PATH, newSeries({ programId: other.programId, types: ["B2C"] }));

    expect(response.statusCode).toBe(201);
    expect((await named("Фізособи")).types).toEqual(["B2C"]);
    expect((await client.createClient()).code).toBe("10000");
  });

  it("does not change an ID already given", async () => {
    const { id, code } = await client.createClient();
    const series = await named("Фізособи");

    await client.call(
      "PATCH",
      `${PATH}/${series.id}`,
      formOf(series, { rangeFrom: 20_000, rangeTo: 29_999, nextNumber: 20_000 }),
    );

    expect(await client.card(id)).toMatchObject({ code });
    expect((await client.createClient()).code).toBe("20000");
  });

  it("refuses a range over another series, naming it", async () => {
    const response = await client.call("POST", PATH, { ...newSeries(), rangeFrom: 90_000, nextNumber: 90_000 });

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ fieldErrors: { rangeFrom: "Діапазон перетинається із серією «Юрособи»" } });
  });

  it("refuses the same letters and numbers in another program too: they would be the same IDs", async () => {
    const other = await createPlace(client, "Програма 2", "Сервер 2");

    const response = await client.call("POST", PATH, newSeries({ programId: other.programId, rangeFrom: 90_000 }));

    expect(response.statusCode).toBe(422);
  });

  it("takes the same numbers with other letters", async () => {
    const response = await client.call("POST", PATH, newSeries({ prefix: "F", rangeFrom: 10_000, nextNumber: 10_000 }));

    expect(response.statusCode).toBe(201);
  });

  it("refuses a program that is not active for a new series", async () => {
    const other = await createPlace(client, "Програма 2", "Сервер 2");
    expect((await client.post(`/programs/${other.programId}/deactivate`)).statusCode).toBe(204);

    const response = await client.call("POST", PATH, newSeries({ programId: other.programId }));

    expect(response.statusCode).toBe(422);
    expect(response.json()).toMatchObject({ fieldErrors: { programId: "Оберіть активну програму" } });
  });

  it("is refused by the database too, whoever writes the row", async () => {
    await expect(
      owner.subscriberIdSeries.create({
        data: {
          name: "Обхід",
          nameNorm: "обхід",
          programId: client.place.programId,
          rangeFrom: 40_000n,
          rangeTo: 60_000n,
          nextNumber: 40_000n,
        },
      }),
    ).rejects.toThrow();
  });

  it("keeps the next number inside the range in the database", async () => {
    await expect(
      owner.subscriberIdSeries.updateMany({ where: { name: "Фізособи" }, data: { nextNumber: 50_001n } }),
    ).rejects.toThrow();
  });

  it("moves a type named in a new series from the one that held it", async () => {
    const response = await client.call("POST", PATH, { ...newSeries(), types: ["B2G"] });

    expect(response.statusCode).toBe(201);
    expect((await named("Юрособи")).types).toEqual(["B2B"]);
    expect((await named("Нова")).types).toEqual(["B2G"]);
  });

  it("takes a form opened before a number was given for a stale one", async () => {
    const before = await named("Фізособи");
    await client.createClient();

    const response = await client.call("PATCH", `${PATH}/${before.id}`, formOf(before));

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "version_conflict" });
    expect((await named("Фізособи")).nextNumber).toBe(before.nextNumber + 1);
  });

  it("takes the form of the series a type left for a stale one", async () => {
    const before = await named("Юрособи");
    await client.call("POST", PATH, { ...newSeries(), types: ["B2G"] });

    const response = await client.call("PATCH", `${PATH}/${before.id}`, formOf(before));

    expect(response.statusCode).toBe(409);
    expect((await named("Нова")).types).toEqual(["B2G"]);
  });

  it("lets a type go without a series", async () => {
    const series = await named("Юрособи");

    const response = await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { types: ["B2B"] }));

    expect(response.statusCode).toBe(204);
    expect((await named("Юрособи")).types).toEqual(["B2B"]);
  });

  it("takes its types to the program it moves to, from the series that held them there", async () => {
    const other = await createPlace(client, "Програма 2", "Сервер 2");
    await client.call("POST", PATH, newSeries({ programId: other.programId, types: ["B2C", "B2B"] }));
    const series = await named("Юрособи");

    const response = await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { programId: other.programId }));

    expect(response.statusCode).toBe(204);
    expect(await named("Юрособи")).toMatchObject({ programName: "Програма 2", types: ["B2B", "B2G"] });
    expect((await named("Нова")).types).toEqual(["B2C"]);
    expect((await client.journal("id_series.updated"))[0]?.changes).toEqual(
      expect.arrayContaining([{ field: "program", before: "Програма 1", after: "Програма 2" }]),
    );
  });

  it("refuses to save a next number outside the range", async () => {
    const series = await named("Фізособи");

    const response = await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { nextNumber: 60_000 }));

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      fieldErrors: { nextNumber: "Наступний номер має бути в межах від 10000 до 49999" },
    });
  });

  it("refuses a name in use regardless of case", async () => {
    const response = await client.call("POST", PATH, { ...newSeries(), name: "ЮРОСОБИ" });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ fieldErrors: { name: "Така серія вже є" } });
  });

  it("deletes only a series with no types", async () => {
    const created = await client.call("POST", PATH, newSeries());
    const held = await named("Фізособи");

    const refused = await client.call("DELETE", `${PATH}/${held.id}`);
    const deleted = await client.call("DELETE", `${PATH}/${created.json<{ id: string }>().id}`);

    expect(refused.statusCode).toBe(409);
    expect(deleted.statusCode).toBe(204);
    expect((await list()).map((series) => series.name)).toEqual(["Фізособи", "Юрособи"]);
  });

  it("writes every change to the journal, the types as text", async () => {
    await client.call("POST", PATH, newSeries());
    const series = await named("Нова");
    await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { nextNumber: 100_500, types: ["B2G"] }));

    expect((await client.journal("id_series.created"))[0]).toMatchObject({ entityLabel: "Нова" });
    expect((await client.journal("id_series.created"))[0]?.details).toContainEqual({
      field: "program",
      value: "Програма 1",
    });
    expect((await client.journal("id_series.updated"))[0]?.changes).toEqual(
      expect.arrayContaining([
        { field: "nextNumber", before: 100_000, after: 100_500 },
        { field: "types", before: "", after: "B2G" },
      ]),
    );
  });

  it("takes a save of all three types with nothing changed as no change", async () => {
    const series = await named("Юрособи");
    await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { types: ["B2B", "B2G", "B2C"] }));
    const saved = await named("Юрособи");

    const response = await client.call("PATCH", `${PATH}/${saved.id}`, formOf(saved, { types: ["B2G", "B2B", "B2C"] }));

    expect(response.statusCode).toBe(204);
    expect((await named("Юрособи")).version).toBe(saved.version);
    expect(await client.journal("id_series.updated")).toHaveLength(1);
  });

  it("wants a version", async () => {
    const series = await named("Фізособи");

    const response = await client.call("PATCH", `${PATH}/${series.id}`, formOf(series, { version: 9 }));

    expect(response.statusCode).toBe(409);
  });

  it("is managed by whoever has the reference lists", async () => {
    const response = await withoutPermission(owner, "references.manage", () => client.call("POST", PATH, newSeries()));

    expect(response.statusCode).toBe(403);
  });

  it("wants the ID typed for a type with no series, with a sentence that says where else to go", async () => {
    const programId = client.place.programId;
    await owner.subscriberIdSeriesType.delete({ where: { programId_type: { programId, type: "B2C" } } });

    const refused = await client.call("POST", "/subscribers", clientForm(client));
    const typed = await client.call("POST", "/subscribers", clientForm(client, { code: "1001" }));

    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({
      fieldErrors: {
        code: "Для цієї програми й типу немає серії ID: вкажіть ID або призначте серію на екрані «Серії ID»",
      },
    });
    expect(typed.statusCode).toBe(201);
    expect(typed.json()).toMatchObject({ code: "1001" });
  });
});
