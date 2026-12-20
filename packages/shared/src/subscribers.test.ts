import { describe, expect, it } from "vitest";
import { addDays, firstOfNextMonth, todayKyiv } from "./dates.ts";
import {
  deriveSubscriberStatus,
  subscriberStatusMeta,
  discountTextSchema,
  paymentFormat,
  subscriberCreateSchema,
  subscriberListQuerySchema,
  subscriberTariffInputSchema,
  subscriberUpdateSchema,
} from "./subscribers.ts";

const ID = "019a0000-0000-7000-8000-000000000001";
const today = todayKyiv();

const form = (fields: object = {}) => ({
  type: "B2C",
  name: "Клієнт",
  crmUrl: "https://crm.example.test/1",
  graceDays: 0,
  programId: ID,
  tariffId: ID,
  tariffValidFrom: firstOfNextMonth(today),
  contact: { fullName: "Контакт", phone: "0671234567", channels: ["email"], email: "a@example.test" },
  payer: { paymentMethod: "iban", detailsContact: "0671234567" },
  ...fields,
});

const problemsOf = (fields: object) =>
  Object.fromEntries(
    (subscriberCreateSchema.safeParse(form(fields)).error?.issues ?? []).map((issue) => [
      issue.path.join("."),
      issue.message,
    ]),
  );

describe("client status", () => {
  // О3 (D93): an object under repair keeps the client going as an active one does
  it.each([
    [0, 0, 0, 0, "disconnected"],
    [0, 0, 0, 3, "disconnected"],
    [0, 2, 0, 3, "suspended"],
    [1, 2, 0, 3, "partially_suspended"],
    [1, 0, 0, 3, "active"],
    [0, 0, 1, 3, "active"],
    [0, 2, 1, 0, "partially_suspended"],
  ])(
    "active %i, suspended %i, under repair %i, disconnected %i reads %s",
    (objectsActive, objectsSuspended, objectsRepair, objectsDisconnected, label) => {
      expect(deriveSubscriberStatus({ objectsActive, objectsSuspended, objectsRepair, objectsDisconnected })).toBe(
        label,
      );
    },
  );
});

// D89: the base keeps `disconnected` for a client with no object (П17), the screen says so in its own words
describe("subscriberStatusMeta", () => {
  it("reads a client with no object as one without objects", () => {
    expect(subscriberStatusMeta("disconnected", 0, false).label).toBe("Без об'єктів");
    expect(subscriberStatusMeta("disconnected", 2, false).label).toBe("Відключений");
    expect(subscriberStatusMeta("active", 1, false).label).toBe("Активний");
  });

  it("puts the archive above all", () => {
    expect(subscriberStatusMeta("disconnected", 0, true).label).toBe("В архіві");
  });
});

describe("payment format", () => {
  it.each([
    [0, "Передплата"],
    [1, "Відстрочка 1 день"],
    [3, "Відстрочка 3 дні"],
    [5, "Відстрочка 5 днів"],
    [11, "Відстрочка 11 днів"],
    [21, "Відстрочка 21 день"],
  ])("%i days read %s", (days, text) => {
    expect(paymentFormat(days)).toBe(text);
  });
});

describe("the form of a client", () => {
  it("takes a person with a phone and a way to send details", () => {
    expect(problemsOf({})).toEqual({});
  });

  it("wants a tax number from a company", () => {
    expect(problemsOf({ type: "B2B" }).taxId).toBe("Вкажіть ЄДРПОУ або ІПН");
    expect(
      problemsOf({ type: "B2G", taxId: "12345678", payer: { paymentMethod: "iban", detailsContact: "0671234567" } }),
    ).toEqual({});
  });

  it("asks for the fields of the form of payment, the full legal name aside: that is the client's name", () => {
    const payer = { paymentMethod: "vchasno" };
    expect(problemsOf({ payer })).toEqual({
      taxId: "Вкажіть ЄДРПОУ або ІПН",
      "payer.vchasnoEmail": "Вкажіть пошту для відправки у «Вчасно»",
    });
    // К10 (D93): IBAN asks for nothing more
    expect(problemsOf({ payer: { paymentMethod: "iban" } })).toEqual({});
  });

  // D96, К15: the first person may go without a chat, many clients have none in the CRM
  it("takes the first person with a messenger channel and no chat", () => {
    const contact = { fullName: "Контакт", phone: "0671234567", channels: ["telegram", "viber"] };
    expect(problemsOf({ contact })).toEqual({});
  });

  // D93, К10: the first person may have several channels, and the Email one asks for its address
  it("asks for the address when Email is among the channels of the first person", () => {
    const contact = { fullName: "Контакт", phone: "0671234567", channels: ["email", "telegram"] };
    expect(problemsOf({ contact })).toEqual({ "contact.email": "Для каналу Email вкажіть адресу" });
  });

  it("wants the link with its scheme", () => {
    expect(problemsOf({ crmUrl: "crm.example.test" }).crmUrl).toBe(
      "Вставте повне посилання з CRM, наприклад https://…",
    );
  });

  // К10 (D93): a client and its first person may go without a link
  it("takes a client with no link to the CRM, and spaces for none", () => {
    expect(problemsOf({ crmUrl: undefined })).toEqual({});
    expect(subscriberCreateSchema.parse(form({ crmUrl: "  " })).crmUrl).toBeNull();
    const contact = { fullName: "Контакт", phone: "0671234567", channels: ["email"], email: "a@example.test" };
    expect(problemsOf({ contact: { ...contact, crmUrl: "crm.example.test/2" } })["contact.crmUrl"]).toBe(
      "Вставте повне посилання з CRM, наприклад https://…",
    );
    expect(subscriberCreateSchema.parse(form({ contact: { ...contact, crmUrl: "" } })).contact.crmUrl).toBeNull();
  });

  // К7 (D93): a new client may be put on its tariff from any day ahead, as a change since 26.11.2026 (tariff-periods)
  it("takes any day ahead for the first tariff, within the years a date may have", () => {
    expect(problemsOf({ tariffValidFrom: addDays(firstOfNextMonth(today), 14) })).toEqual({});
    expect(problemsOf({ tariffValidFrom: "2099-12-31" })).toEqual({});
    expect(problemsOf({ tariffValidFrom: "2100-01-01" }).tariffValidFrom).toBe("Вкажіть дату");
  });

  // D96: the form asks no date, and the first tariff begins the day the client is made
  it("puts the first tariff from today when no day comes", () => {
    expect(subscriberCreateSchema.parse(form({ tariffValidFrom: undefined })).tariffValidFrom).toBe(today);
  });

  it("takes no link on a change, but only when it is said so", () => {
    const change = { type: "B2C", name: "Клієнт", taxId: null, managerId: ID, graceDays: 0, discountKop: 0 };
    const whole = { ...change, note: null, version: 1 };
    expect(subscriberUpdateSchema.safeParse({ ...whole, crmUrl: null }).success).toBe(true);
    expect(subscriberUpdateSchema.safeParse(whole).error?.issues[0]?.path).toEqual(["crmUrl"]);
  });

  it("wants the whole record on a change", () => {
    const issues = subscriberUpdateSchema.safeParse({ type: "B2C", name: "Клієнт", version: 1 }).error?.issues ?? [];
    expect(issues.map((issue) => issue.path.join("."))).toEqual(
      expect.arrayContaining(["crmUrl", "taxId", "managerId", "graceDays", "discountKop", "note"]),
    );
  });
});

// D96, Д6: a server only for the objects a tariff of another program takes along
describe("a change of the tariff", () => {
  it("takes a server for the objects, and goes without one", () => {
    const change = { programId: ID, tariffId: ID, validFrom: today };
    expect(subscriberTariffInputSchema.safeParse(change).success).toBe(true);
    expect(subscriberTariffInputSchema.safeParse({ ...change, serverId: ID }).success).toBe(true);
    expect(subscriberTariffInputSchema.safeParse({ ...change, serverId: "" }).error?.issues[0]?.message).toBe(
      "Оберіть сервер",
    );
  });
});

describe("the discount in a form", () => {
  it("takes zero and a sum with kopecks", () => {
    expect(discountTextSchema.safeParse("0").success).toBe(true);
    expect(discountTextSchema.safeParse("120,50").success).toBe(true);
  });

  it("refuses a negative sum", () => {
    expect(discountTextSchema.safeParse("-1").error?.issues[0]?.message).toBe("Знижка не може бути від'ємною");
  });
});

describe("the query of the list", () => {
  it("does not let text into a numeric sort", () => {
    const cursor = `abc_${ID}`;
    expect(subscriberListQuerySchema.safeParse({ sort: "objects", cursor }).success).toBe(false);
    expect(subscriberListQuerySchema.safeParse({ sort: "name", cursor }).success).toBe(true);
  });

  it("takes only the order key of an ID after a page sorted by ID", () => {
    expect(subscriberListQuerySchema.safeParse({ sort: "code", cursor: `abc_${ID}` }).success).toBe(false);
    expect(subscriberListQuerySchema.safeParse({ sort: "code", cursor: `U10001_${ID}` }).success).toBe(false);
    expect(subscriberListQuerySchema.safeParse({ sort: "code", cursor: `U000000000010001_${ID}` }).success).toBe(true);
  });
});
