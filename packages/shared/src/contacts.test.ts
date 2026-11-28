import { describe, expect, it } from "vitest";
import { contactCreateSchema } from "./contacts.ts";

const form = (fields: object = {}) => ({
  fullName: "Контакт",
  phone: "0671234567",
  crmUrl: "https://crm.example.test/1",
  channels: ["viber"],
  viberChatId: "abc",
  ...fields,
});

describe("the form of a contact", () => {
  it("leaves the notices on by default", () => {
    expect(contactCreateSchema.parse(form())).toMatchObject({
      billingNotify: true,
      techNotify: true,
      isActive: true,
      isPrimary: false,
      phone: "+380671234567",
    });
  });

  it("takes an empty field of a form for no value", () => {
    expect(contactCreateSchema.parse(form({ phone2: "", email: "", telegramChatId: "" }))).toMatchObject({
      phone2: null,
      email: null,
      telegramChatId: null,
    });
  });

  // К10 (D93)
  it("takes a contact with no link to the CRM", () => {
    expect(contactCreateSchema.parse(form({ crmUrl: undefined })).crmUrl).toBeUndefined();
    expect(contactCreateSchema.parse(form({ crmUrl: " " })).crmUrl).toBeNull();
  });

  it("wants the identifier of the chosen channel", () => {
    const problem = (fields: object) => contactCreateSchema.safeParse(form(fields)).error?.issues[0];
    expect(problem({ viberChatId: "" })).toMatchObject({
      path: ["viberChatId"],
      message: "Для каналу Viber потрібен Chat ID з CRM",
    });
    expect(problem({ channels: ["email"] })).toMatchObject({
      path: ["email"],
      message: "Для каналу Email вкажіть адресу",
    });
  });

  it("keeps a Telegram chat as the CRM gives it", () => {
    const parsed = (telegramChatId: string) =>
      contactCreateSchema.safeParse(form({ channels: ["telegram"], telegramChatId }));
    expect(parsed("-1001234567").data?.telegramChatId).toBe("-1001234567");
    expect(parsed("  imol|telegrambot|26|123456789|1001 ").data?.telegramChatId).toBe(
      "imol|telegrambot|26|123456789|1001",
    );
    expect(parsed("x".repeat(100)).success).toBe(true);
    expect(parsed("x".repeat(101)).error?.issues[0]?.message).toBe("Занадто довге значення");
  });

  it("reads a chat of spaces alone as no chat", () => {
    expect(contactCreateSchema.parse(form({ telegramChatId: "   " })).telegramChatId).toBeNull();
    const telegram = contactCreateSchema.safeParse(form({ channels: ["telegram"], telegramChatId: "   " }));
    expect(telegram.error?.issues[0]).toMatchObject({ path: ["telegramChatId"] });
  });

  // D93, К10: several channels at once, each with its own identifier
  it("takes several channels, once each in one order, and wants the identifier of every one", () => {
    const both = form({ channels: ["email", "viber", "email"], email: "a@example.test" });
    expect(contactCreateSchema.parse(both).channels).toEqual(["viber", "email"]);
    const issues = contactCreateSchema.safeParse(form({ channels: ["telegram", "email"], viberChatId: null })).error
      ?.issues;
    expect(issues?.map((issue) => issue.path[0])).toEqual(["telegramChatId", "email"]);
  });

  it("wants one channel at least", () => {
    expect(contactCreateSchema.safeParse(form({ channels: [] })).error?.issues[0]).toMatchObject({
      path: ["channels"],
      message: "Оберіть хоча б один канал повідомлень",
    });
  });
});
