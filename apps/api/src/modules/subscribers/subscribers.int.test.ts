import { subscriberCodeSortKey, type Contact, type SubscriberList, type SubscriberListItem } from "@gps_crm/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbClient } from "../../core/db/client.js";
import { connectTestAppDatabase, connectTestDatabase } from "../../core/db/test-database.js";
import { items, withoutPermission } from "../../test-references.js";
import {
  companyForm,
  clientForm,
  EDRPOU,
  IPN,
  OTHER_EDRPOU,
  resetClients,
  startClientApi,
  updateForm,
  type ClientApi,
} from "../../test-clients.js";
import { reconcileRollups } from "./index.js";

const UNKNOWN_ID = "019a0000-0000-7000-8000-000000000000";
const CONCURRENT_CLIENTS = 50;

describe("clients", () => {
  const owner: DbClient = connectTestDatabase();
  const db: DbClient = connectTestAppDatabase();
  let client: ClientApi;

  const list = async (query = "") => items<SubscriberListItem>(await client.call("GET", `/subscribers?${query}`));
  const names = async (query = "") => (await list(query)).map((row) => row.name);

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

  describe("creation", () => {
    it("makes a client with its ID, tariff, first contact and first payer in one go", async () => {
      const { id, code } = await client.createClient({ discountKop: 12_050, graceDays: 14 });

      expect(code).toBe("10000");
      expect(await client.card(id)).toMatchObject({
        code: "10000",
        status: "disconnected",
        graceDays: 14,
        discountKop: 12_050,
        tariffId: client.tariffId,
        programName: "Програма 1",
        contractValidUntil: null,
        contractCount: 0,
        isArchived: false,
      });
      const contacts = items<Contact>(await client.call("GET", `/subscribers/${id}/contacts`));
      expect(contacts).toHaveLength(1);
      expect(contacts[0]).toMatchObject({
        fullName: "Контактна особа",
        phone: "+380671234567",
        crmUrl: "https://crm.example.test/1",
        isPrimary: true,
        billingNotify: true,
        techNotify: true,
      });
      const payers = (await client.call("GET", `/subscribers/${id}/payers`)).json<{ items: object[] }>().items;
      expect(payers).toEqual([expect.objectContaining({ name: "Клієнт", paymentMethod: "iban" })]);
    });

    it("gives the first payer the name and the tax number of the client", async () => {
      const response = await client.call("POST", "/subscribers", companyForm(client));

      expect(response.statusCode).toBe(201);
      const { id } = response.json<{ id: string }>();
      const payers = (await client.call("GET", `/subscribers/${id}/payers`)).json<{ items: object[] }>().items;
      expect(payers).toEqual([
        expect.objectContaining({ name: "ТОВ Клієнт", taxId: EDRPOU, legalName: "Товариство Клієнт" }),
      ]);
    });

    it("gives a bill of the first payer the client's name when the form sends no full legal name (К9)", async () => {
      const form = companyForm(client, { payer: { paymentMethod: "invoice" } });
      const { id } = await client.createClient(form);

      const payers = (await client.call("GET", `/subscribers/${id}/payers`)).json<{ items: object[] }>().items;
      expect(payers).toEqual([expect.objectContaining({ name: "ТОВ Клієнт", legalName: "ТОВ Клієнт" })]);
    });

    it("takes the ID from the series of the program and the type", async () => {
      const person = await client.createClient();
      const company = await client.createClient(companyForm(client));
      const state = await client.createClient(companyForm(client, { type: "B2G", taxId: OTHER_EDRPOU }));

      expect([person.code, company.code, state.code]).toEqual(["10000", "50000", "50001"]);
    });

    // К1, К10 of D93: an old client keeps its ID, and a person may type another one than the series offers
    it("takes an ID typed in the form, in capitals, and leaves the series where it was", async () => {
      const old = await client.createClient({ code: "f7001" });
      const [line] = await client.journal("subscriber.created");
      const next = await client.createClient();

      expect([old.code, next.code]).toEqual(["F7001", "10000"]);
      expect(line?.details).not.toEqual(expect.arrayContaining([expect.objectContaining({ field: "series" })]));
    });

    // К13 of D94: an old client of the client's table has the name of its company for an ID
    it("takes an ID of Latin letters alone, typed in the form and changed by hand", async () => {
      const company = await client.createClient({ code: "terra group" });
      const other = await client.createClient();

      const changed = await client.call("PATCH", `/subscribers/${other.id}/code`, { code: "ok", version: 1 });

      expect(company.code).toBe("TERRAGROUP");
      expect(changed.statusCode).toBe(204);
      expect((await client.call("GET", `/subscribers/${other.id}`)).json()).toMatchObject({ code: "OK" });
    });

    it("refuses a typed ID another client has, naming that client", async () => {
      await client.createClient({ name: "Перший", code: "1001" });

      const response = await client.call("POST", "/subscribers", clientForm(client, { code: "1001" }));

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: "code_taken",
        fieldErrors: { code: "ID уже використовує клієнт «Перший»" },
      });
    });

    it("takes a typed ID only from whoever may change an ID by hand", async () => {
      const response = await withoutPermission(owner, "subscribers.code.change", () =>
        client.call("POST", "/subscribers", clientForm(client, { code: "1001" })),
      );
      const fromSeries = await withoutPermission(owner, "subscribers.code.change", () =>
        client.call("POST", "/subscribers", clientForm(client)),
      );

      expect(response.statusCode).toBe(403);
      expect(fromSeries.statusCode).toBe(201);
    });

    it("refuses a typed ID that is no ID", async () => {
      const response = await client.call("POST", "/subscribers", clientForm(client, { code: "У10001" }));

      expect(response.statusCode).toBe(400);
      expect(response.json<{ fieldErrors: { code: string } }>().fieldErrors.code).toContain("латинських");
    });

    it("writes the journal with the ID, the series and the tariff, on the client", async () => {
      const { id } = await client.createClient();

      const [line] = await client.journal("subscriber.created");
      expect(line).toMatchObject({ entityId: id, entityLabel: "Клієнт" });
      expect(line?.details).toEqual(
        expect.arrayContaining([
          { field: "code", value: "10000" },
          { field: "series", value: "Фізособи" },
        ]),
      );
      const journal = await client.call("GET", `/subscribers/${id}/activity`);
      expect(
        journal
          .json<{ items: { action: string }[] }>()
          .items.map((event) => event.action)
          .sort(),
      ).toEqual(["contact.created", "payer.created", "subscriber.created"]);
    });

    it("marks the tariff as chosen in the same step, and the price stands from then on", async () => {
      await client.createClient();

      const tariff = await owner.tariff.findUniqueOrThrow({ where: { id: client.tariffId } });
      expect(tariff.selectedAt).not.toBeNull();
      expect(tariff.version).toBe(1);
      const change = await client.patch(`/tariffs/${client.tariffId}`, {
        ...client.place,
        name: "Тариф 1",
        billingModel: "month",
        priceKop: 99_999,
        version: 1,
      });
      expect(change.statusCode).toBe(409);
    });

    it("counts the clients on a tariff, leaving out the archive", async () => {
      const first = await client.createClient();
      await client.createClient();
      await client.call("POST", `/subscribers/${first.id}/archive`, {});

      const [tariff] = items<{ clientCount: number }>(await client.get("/tariffs"));
      expect(tariff?.clientCount).toBe(1);
    });

    it("refuses a tariff of another program and rolls everything back", async () => {
      const other = await client.create("/programs", { name: "Інша програма" });

      const response = await client.call("POST", "/subscribers", clientForm(client, { programId: other }));

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        code: "tariff_unavailable",
        fieldErrors: { tariffId: "Оберіть тариф програми Інша програма" },
      });
      expect(await owner.subscriber.count()).toBe(0);
      expect((await owner.tariff.findUniqueOrThrow({ where: { id: client.tariffId } })).selectedAt).toBeNull();
    });

    it("refuses a tariff taken out of the choice", async () => {
      await client.post(`/tariffs/${client.tariffId}/deactivate`);

      const response = await client.call("POST", "/subscribers", clientForm(client));

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ code: "tariff_unavailable" });
    });

    it("gives a client with no manager to the one who creates it", async () => {
      const me = (await client.call("GET", "/me")).json<{ id: string }>();

      const { id } = await client.createClient();

      expect((await client.card(id)).managerId).toBe(me.id);
    });

    it("refuses a manager who cannot work", async () => {
      const response = await client.call("POST", "/subscribers", clientForm(client, { managerId: UNKNOWN_ID }));

      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({ fieldErrors: { managerId: "Оберіть менеджера" } });
    });

    it("knows no old number any more (К6 of D93)", async () => {
      const response = await client.call("POST", "/subscribers", clientForm(client, { legacyCode: "S-1" }));

      expect(response.statusCode).toBe(400);
      expect(await owner.subscriber.count()).toBe(0);
    });

    // К10 (D93): the link is not required, and the first person may have its own
    it("makes a client with no link to the CRM, its first person taking its own link or none", async () => {
      const contact = {
        fullName: "Контактна особа",
        phone: "0671234567",
        channels: ["email"],
        email: "c@example.test",
      };
      const bare = await client.createClient(clientForm(client, { crmUrl: undefined, contact }));
      const own = await client.createClient(
        clientForm(client, { name: "Другий", contact: { ...contact, crmUrl: "https://crm.example.test/p/7" } }),
      );
      const linkOf = async (id: string) =>
        items<Contact>(await client.call("GET", `/subscribers/${id}/contacts`)).map((row) => row.crmUrl);

      expect((await client.card(bare.id)).crmUrl).toBeNull();
      expect(await linkOf(bare.id)).toEqual([null]);
      expect(await linkOf(own.id)).toEqual(["https://crm.example.test/p/7"]);
    });

    // D93, К10: the first person keeps every channel chosen in the form of a new client
    it("makes a client whose first person has several channels", async () => {
      const contact = {
        fullName: "Контактна особа",
        phone: "0671234567",
        channels: ["telegram", "email"],
        email: "c@example.test",
        telegramChatId: "12345",
      };
      const { id } = await client.createClient(clientForm(client, { contact }));
      const [first] = items<Contact>(await client.call("GET", `/subscribers/${id}/contacts`));

      expect(first).toMatchObject({
        channels: ["telegram", "email"],
        telegramChatId: "12345",
        email: "c@example.test",
      });
    });

    it("refuses a link away from the company's CRM once one is set", async () => {
      const { app, cookie } = client;
      const { buildApp } = await import("../../app.js");
      const { NO_JOBS, NO_MAIL, testConfig } = await import("../../core/test-app.js");
      const { api } = await import("../../test-auth.js");
      const strict = await buildApp({
        db,
        config: testConfig({ crmUrl: "https://crm.company.test" }),
        mailer: NO_MAIL,
        jobs: NO_JOBS,
        checkReady: () => Promise.resolve(),
      });
      const send = (crmUrl: string) =>
        api(strict, "POST", "/subscribers", { cookie, payload: clientForm(client, { crmUrl }) });
      const response = await send("https://crm.example.test/1");
      const disguised = await send("https://crm.company.test@other.example/1");
      const lookalike = await send("https://crm.company.test.other.example/1");
      const fine = await send("https://crm.company.test/clients/1");
      const none = await send("");
      await strict.close();

      expect(app).toBeTruthy();
      expect(response.statusCode).toBe(422);
      expect(response.json()).toMatchObject({
        fieldErrors: { crmUrl: "Посилання має вести на https://crm.company.test" },
      });
      expect(disguised.statusCode).toBe(422);
      expect(lookalike.statusCode).toBe(422);
      expect(fine.statusCode).toBe(201);
      expect(none.statusCode).toBe(201);
    });
  });

  describe("numbers of a series", () => {
    it("refuses an ID with a leading zero as a mistake of the form", async () => {
      const { id } = await client.createClient();

      const response = await client.call("PATCH", `/subscribers/${id}/code`, { code: "00123", version: 1 });

      expect(response.statusCode).toBe(400);
    });

    it("gives 50 people at once 50 different numbers in two series, past the numbers set by hand", async () => {
      const taken = await client.createClient({ name: "Зайнятий" });
      const moved = await client.call("PATCH", `/subscribers/${taken.id}/code`, { code: "10010", version: 1 });
      expect(moved.statusCode).toBe(204);

      const results = await Promise.all(
        Array.from({ length: CONCURRENT_CLIENTS }, (_, index) => {
          const isPerson = index % 2 === 0;
          const fields = { name: `Клієнт ${index}` };
          const form = isPerson ? clientForm(client, fields) : companyForm(client, fields);
          return client.call("POST", "/subscribers", form);
        }),
      );

      expect(results.map((result) => result.statusCode)).toEqual(Array(CONCURRENT_CLIENTS).fill(201));
      const codes = results.map((result) => Number(result.json<{ code: string }>().code));
      expect(new Set(codes).size).toBe(CONCURRENT_CLIENTS);
      expect(codes).not.toContain(10_010);
      const persons = codes.filter((code) => code < 50_000);
      const companies = codes.filter((code) => code >= 50_000);
      expect(persons).toHaveLength(25);
      expect(Math.max(...companies)).toBe(50_024);
    });

    it("skips what was taken by hand", async () => {
      const first = await client.createClient();
      await client.call("PATCH", `/subscribers/${first.id}/code`, { code: "10001", version: 1 });

      const second = await client.createClient();

      expect(second.code).toBe("10002");
    });

    it("gives up after 20 taken numbers in a row, saying so", async () => {
      const series = await owner.subscriberIdSeries.findFirstOrThrow({ where: { name: "Фізособи" } });
      const { id } = await client.createClient();
      const template = await owner.subscriber.findUniqueOrThrow({ where: { id } });
      await owner.subscriber.createMany({
        data: Array.from({ length: 20 }, (_, index) => ({
          ...template,
          id: undefined,
          code: String(20_000 + index),
          codeSort: subscriberCodeSortKey(String(20_000 + index)),
        })),
      });
      await owner.subscriberIdSeries.update({ where: { id: series.id }, data: { nextNumber: 20_000n } });

      const response = await client.call("POST", "/subscribers", clientForm(client));

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: "series_unavailable",
        message: "У серії «Фізособи» 20 номерів підряд зайняті. Змініть наступний номер",
      });
    });

    it("keeps the ID and its order key to the rule in the database, whoever writes the row", async () => {
      const { id } = await client.createClient();
      const write = (data: object) => owner.subscriber.update({ where: { id }, data });

      await expect(write({ code: "u10001", codeSort: "u000000000010001" })).rejects.toThrow();
      await expect(write({ code: "U10001", codeSort: "U10001" })).rejects.toThrow();
      await expect(write({ code: "U10001", codeSort: subscriberCodeSortKey("U10001") })).resolves.toBeTruthy();
      // К13 of D94: letters alone, from 2 to 20, sorted as the number 0
      await expect(write({ code: "TERRA", codeSort: "TERRA" })).rejects.toThrow();
      await expect(write({ code: "A", codeSort: subscriberCodeSortKey("A") })).rejects.toThrow();
      await expect(write({ code: "A".repeat(21), codeSort: subscriberCodeSortKey("A".repeat(21)) })).rejects.toThrow();
      await expect(write({ code: "TERRA", codeSort: subscriberCodeSortKey("TERRA") })).resolves.toBeTruthy();
    });

    it("says when a series has run out", async () => {
      await owner.subscriberIdSeries.updateMany({
        where: { name: "Фізособи" },
        data: { rangeTo: 10_000n, nextNumber: 10_001n },
      });

      const response = await client.call("POST", "/subscribers", clientForm(client));

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        message: "Серія «Фізособи» вичерпана. Розширте її на екрані «Серії ID»",
      });
    });
  });

  describe("the list", () => {
    it("finds a client by ID, tax number, phone, email and name", async () => {
      await client.createClient({ name: "Без збігів" });
      await client.createClient({ name: "Старий", code: "F7001" });
      await client.createClient({
        ...companyForm(client, { taxId: EDRPOU }),
        name: "ТОВ Обрій",
        contact: { fullName: "Особа", phone: "0509876543", channels: ["email"], email: "Find@Example.test" },
      });

      expect(await names("q=50000")).toEqual(["ТОВ Обрій"]);
      expect(await names("q=f7001")).toEqual(["Старий"]);
      expect(await names(`q=${encodeURIComponent("F 7001")}`)).toEqual(["Старий"]);
      expect(await names(`q=${EDRPOU}`)).toEqual(["ТОВ Обрій"]);
      expect(await names("q=1234")).toEqual(["ТОВ Обрій"]);
      expect(await names("q=6543")).toEqual(["ТОВ Обрій"]);
      expect(await names(`q=${encodeURIComponent("+380 50 987 65 43")}`)).toEqual(["ТОВ Обрій"]);
      expect(await names("q=find@example.test")).toEqual(["ТОВ Обрій"]);
      expect(await names(`q=${encodeURIComponent("обрій")}`)).toEqual(["ТОВ Обрій"]);
      expect(await names(`q=${encodeURIComponent("%")}`)).toEqual([]);
    });

    // D93, К1: any part of the ID, from 3 characters with a digit, as a name by any part of it
    it("finds a client by any part of its ID", async () => {
      await client.createClient({ name: "Старий", code: "F7001" });
      await client.createClient({ name: "Новий", code: "F70001" });
      await client.createClient({ name: "Юнітрек", code: "U10001" });

      expect(await names("q=f70")).toEqual(["Новий", "Старий"]);
      expect(await names("q=1000")).toEqual(["Юнітрек"]);
      expect(await names(`q=${encodeURIComponent("F 700")}`)).toEqual(["Новий", "Старий"]);
      expect(await names("q=70")).toEqual([]);
    });

    // К13 of D94: an ID of letters alone by any part of it from 3 letters
    it("finds a client by any part of an ID of letters alone", async () => {
      await client.createClient({ name: "Терра", code: "TERRAGROUP" });
      await client.createClient({ name: "Юнітрек", code: "U10001" });

      await client.createClient({ name: "Окей", code: "OK" });

      expect(await names("q=errag")).toEqual(["Терра"]);
      expect(await names(`q=${encodeURIComponent("Terra Group")}`)).toEqual(["Терра"]);
      expect(await names("q=te")).toEqual([]);
      // Two letters, shorter than a part: found whole
      expect(await names("q=ok")).toEqual(["Окей"]);
    });

    it("does not search a name by fewer than 3 letters", async () => {
      await client.createClient({ name: "Обрій" });

      expect(await names(`q=${encodeURIComponent("об")}`)).toEqual([]);
    });

    it("filters by type, status, program, tariff and manager", async () => {
      await client.createClient({ name: "Фізособа" });
      await client.createClient(companyForm(client, { name: "Компанія" }));
      const other = await client.create("/programs", { name: "Інша" });
      const server = await client.create("/servers", { programId: other, name: "Сервер" });
      const tariff = await client.create("/tariffs", {
        programId: other,
        serverId: server,
        name: "Т",
        billingModel: "year",
        priceKop: 1,
      });
      // A program without a series: the ID is typed (К10 of D93)
      await client.createClient({ name: "На іншому", programId: other, tariffId: tariff, code: "R1001" });
      const adminId = (await client.card((await list())[0]?.id ?? "")).managerId;

      expect(await names("type=B2B")).toEqual(["Компанія"]);
      expect(await names(`programId=${other}`)).toEqual(["На іншому"]);
      expect(await names(`tariffId=${tariff}`)).toEqual(["На іншому"]);
      expect(await names(`status=active`)).toEqual([]);
      expect(await names(`managerId=${UNKNOWN_ID}`)).toEqual([]);
      expect((await names(`managerId=${adminId}`)).length).toBe(3);
    });

    it("shows the archive only when asked", async () => {
      const archived = await client.createClient({ name: "В архіві" });
      await client.createClient({ name: "Діючий" });
      await client.call("POST", `/subscribers/${archived.id}/archive`, {});

      expect(await names()).toEqual(["Діючий"]);
      expect(await names("archived=true")).toEqual(["В архіві"]);
    });

    it.each([
      ["name", "asc", ["Альфа", "Бета", "Гамма", "Дельта", "Епсилон"]],
      ["name", "desc", ["Епсилон", "Дельта", "Гамма", "Бета", "Альфа"]],
      ["code", "asc", ["Гамма", "Альфа", "Епсилон", "Дельта", "Бета"]],
      ["code", "desc", ["Бета", "Дельта", "Епсилон", "Альфа", "Гамма"]],
      ["createdAt", "asc", ["Гамма", "Альфа", "Епсилон", "Дельта", "Бета"]],
      ["createdAt", "desc", ["Бета", "Дельта", "Епсилон", "Альфа", "Гамма"]],
      ["objects", "asc", ["Гамма", "Альфа", "Епсилон", "Дельта", "Бета"]],
    ])("walks every page by %s %s without losing a row", async (sort, order, expected) => {
      for (const name of ["Гамма", "Альфа", "Епсилон", "Дельта", "Бета"]) await client.createClient({ name });

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query = `sort=${sort}&order=${order}&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const response = await client.call("GET", `/subscribers?${query}`);
        expect(response.statusCode).toBe(200);
        const page: SubscriberList = response.json();
        seen.push(...page.items.map((row) => row.name));
        cursor = page.nextCursor;
      } while (cursor);

      expect(seen).toEqual(expected);
    });

    it("sorts by ID by the letters, then by the value of the number, page after page", async () => {
      for (const code of ["U10001", "F70001", "TERRA", "F7001", "1001", "F9001", "FA"])
        await client.createClient({ name: code, code });

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const query = `sort=code&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const page: SubscriberList = (await client.call("GET", `/subscribers?${query}`)).json();
        seen.push(...page.items.map((row) => row.code));
        cursor = page.nextCursor;
      } while (cursor);

      expect(seen).toEqual(["1001", "F7001", "F9001", "F70001", "FA", "TERRA", "U10001"]);
    });

    it("counts with the same filters", async () => {
      await client.createClient();
      await client.createClient(companyForm(client));

      const response = await client.call("GET", "/subscribers/count?type=B2B");

      expect(response.json()).toEqual({ count: 1, isCapped: false });
    });
  });

  describe("the card", () => {
    it("answers 404 for a client that is not there", async () => {
      expect((await client.call("GET", `/subscribers/${UNKNOWN_ID}`)).statusCode).toBe(404);
    });

    it("refuses a change with a field left out", async () => {
      const { id } = await client.createClient();
      const incomplete = updateForm(await client.card(id), { note: undefined });

      const response = await client.call("PATCH", `/subscribers/${id}`, incomplete);

      expect(response.statusCode).toBe(400);
    });

    it("takes the link away on a change (К10)", async () => {
      const { id } = await client.createClient();

      const response = await client.call(
        "PATCH",
        `/subscribers/${id}`,
        updateForm(await client.card(id), { crmUrl: null }),
      );

      expect(response.statusCode).toBe(204);
      expect((await client.card(id)).crmUrl).toBeNull();
    });

    it("writes each changed field to the journal, the manager by name", async () => {
      const { id } = await client.createClient({ graceDays: 7 });
      const before = await client.card(id);
      const other = await owner.user.create({
        data: {
          email: "manager@example.test",
          fullName: "Менеджер Другий",
          status: "active",
          role: { connect: { key: "manager" } },
        },
      });

      const response = await client.call(
        "PATCH",
        `/subscribers/${id}`,
        updateForm(before, { name: "Нова назва", graceDays: 14, discountKop: 500, managerId: other.id }),
      );

      expect(response.statusCode).toBe(204);
      expect(await client.card(id)).toMatchObject({ name: "Нова назва", version: 2, managerName: "Менеджер Другий" });
      const [line] = await client.journal("subscriber.updated");
      expect(line?.changes).toEqual(
        expect.arrayContaining([
          { field: "name", before: "Клієнт", after: "Нова назва" },
          { field: "graceDays", before: 7, after: 14 },
          { field: "discountKop", before: 0, after: 500 },
          { field: "manager", before: before.managerName, after: "Менеджер Другий" },
        ]),
      );
    });

    it("loses the race on an old version with 409", async () => {
      const { id } = await client.createClient();
      const before = await client.card(id);
      await client.call("PATCH", `/subscribers/${id}`, updateForm(before, { name: "Перша зміна" }));

      const response = await client.call("PATCH", `/subscribers/${id}`, updateForm(before, { name: "Друга зміна" }));

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: "version_conflict" });
    });

    it("keeps the ID when the type changes", async () => {
      const { id, code } = await client.createClient();

      const response = await client.call(
        "PATCH",
        `/subscribers/${id}`,
        updateForm(await client.card(id), { type: "B2B", taxId: IPN }),
      );

      expect(response.statusCode).toBe(204);
      expect(await client.card(id)).toMatchObject({ type: "B2B", code });
    });

    it("shows the possible duplicates by each field, without the client itself", async () => {
      const { id } = await client.createClient(companyForm(client, { name: "Дублікат" }));
      const query = new URLSearchParams({
        taxId: EDRPOU,
        phone: "067 123 45 67",
        crmUrl: "https://crm.example.test/1",
      });

      const found = await client.call("GET", `/subscribers/duplicates?${query.toString()}`);
      const quiet = await client.call("GET", `/subscribers/duplicates?${query.toString()}&excludeId=${id}`);

      expect(
        found
          .json<{ items: { field: string }[] }>()
          .items.map((item) => item.field)
          .sort(),
      ).toEqual(["crmUrl", "phone", "taxId"]);
      expect(found.json<{ items: object[] }>().items[0]).toMatchObject({ id, name: "Дублікат", code: "50000" });
      expect(quiet.json()).toEqual({ items: [] });
    });

    it("does not stop a second client with the same tax number", async () => {
      await client.createClient(companyForm(client, { name: "Перша" }));

      const response = await client.call("POST", "/subscribers", companyForm(client, { name: "Друга" }));

      expect(response.statusCode).toBe(201);
    });

    it("lists the people who can be managers", async () => {
      const response = await client.call("GET", "/subscribers/managers");

      const { managerId, managerName } = await client.card((await client.createClient()).id);
      expect(response.json<{ items: object[] }>().items).toContainEqual({ id: managerId, fullName: managerName });
    });
  });

  describe("the ID by hand", () => {
    it("changes it with a line in the journal and frees the old one", async () => {
      const { id } = await client.createClient();

      const response = await client.call("PATCH", `/subscribers/${id}/code`, { code: "u77777", version: 1 });

      expect(response.statusCode).toBe(204);
      expect(await names("q=U77777")).toEqual(["Клієнт"]);
      expect(await names("q=10000")).toEqual([]);
      const [line] = await client.journal("subscriber.code_changed");
      expect(line?.changes).toEqual([{ field: "code", before: "10000", after: "U77777" }]);
      expect((await client.call("GET", "/subscribers/code-check?code=10000")).json()).toMatchObject({ isFree: true });
    });

    it("refuses a number in use, naming the client", async () => {
      await client.createClient({ name: "Перший" });
      const second = await client.createClient({ name: "Другий" });

      const response = await client.call("PATCH", `/subscribers/${second.id}/code`, { code: "10000", version: 1 });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: "code_taken",
        fieldErrors: { code: "ID уже використовує клієнт «Перший»" },
      });
    });

    it("lets only one of two people have the same number", async () => {
      const first = await client.createClient();
      const second = await client.createClient();

      const results = await Promise.all(
        [first, second].map(({ id }) => client.call("PATCH", `/subscribers/${id}/code`, { code: "70000", version: 1 })),
      );

      expect(results.map((result) => result.statusCode).sort()).toEqual([204, 409]);
    });

    it("checks the number as it is typed", async () => {
      const { id } = await client.createClient({ name: "Власник" });

      const check = async (code: string, extra = "") =>
        (await client.call("GET", `/subscribers/code-check?code=${code}${extra}`)).json<object>();

      expect(await check("123")).toEqual({ isValid: false, isFree: false, holder: null });
      expect(await check("70000")).toEqual({ isValid: true, isFree: true, holder: null });
      expect(await check("f7001")).toEqual({ isValid: true, isFree: true, holder: null });
      expect(await check("10000")).toEqual({ isValid: true, isFree: false, holder: { id, name: "Власник" } });
      expect(await check("10000", `&excludeId=${id}`)).toEqual({ isValid: true, isFree: true, holder: null });
    });

    it("loses to an old version", async () => {
      const { id } = await client.createClient();

      const response = await client.call("PATCH", `/subscribers/${id}/code`, { code: "70000", version: 9 });

      expect(response.statusCode).toBe(409);
    });
  });

  describe("reconciliation", () => {
    it("puts right what drifted, and says how much it looked at", async () => {
      const drifted = await client.createClient();
      await client.createClient();
      await owner.subscriber.update({
        where: { id: drifted.id },
        data: { objectsActive: 3, status: "active" },
      });

      expect(await reconcileRollups(db)).toEqual({ checked: 2, fixed: 1 });
      expect(await client.card(drifted.id)).toMatchObject({ objectsActive: 0, status: "disconnected" });
      expect(await reconcileRollups(db)).toEqual({ checked: 2, fixed: 0 });
    });

    // О3 (D93): the count under repair is compared too
    it("puts right a count under repair that drifted", async () => {
      const drifted = await client.createClient();
      await owner.subscriber.update({ where: { id: drifted.id }, data: { objectsRepair: 2 } });

      expect(await reconcileRollups(db)).toEqual({ checked: 1, fixed: 1 });
      expect(await client.card(drifted.id)).toMatchObject({ objectsRepair: 0, status: "disconnected" });
    });
  });
});
