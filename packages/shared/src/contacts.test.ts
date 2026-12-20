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

  it("wants the address of the Email channel", () => {
    expect(contactCreateSchema.safeParse(form({ channels: ["email"] })).error?.issues[0]).toMatchObject({
      path: ["email"],
      message: "Для каналу Email вкажіть адресу",
    });
  });

  // D96, К15: many clients have no chat in the CRM and get their notices through E-Chat
  it("takes a Telegram or Viber channel with no chat", () => {
    expect(contactCreateSchema.parse(form({ viberChatId: "" }))).toMatchObject({
      channels: ["viber"],
      viberChatId: null,
    });
    expect(contactCreateSchema.parse(form({ channels: ["telegram", "viber"], viberChatId: undefined }))).toMatchObject({
      channels: ["telegram", "viber"],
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
    const telegram = contactCreateSchema.parse(form({ channels: ["telegram"], telegramChatId: "   " }));
    expect(telegram.telegramChatId).toBeNull();
  });

  // D93, К10: several channels at once; of their identifiers only the address is a must (D96, К15)
  it("takes several channels, once each in one order, and wants the address among them", () => {
    const both = form({ channels: ["email", "viber", "email"], email: "a@example.test" });
    expect(contactCreateSchema.parse(both).channels).toEqual(["viber", "email"]);
    const issues = contactCreateSchema.safeParse(form({ channels: ["telegram", "email"], viberChatId: null })).error
      ?.issues;
    expect(issues?.map((issue) => issue.path[0])).toEqual(["email"]);
  });

  it("wants one channel at least", () => {
    expect(contactCreateSchema.safeParse(form({ channels: [] })).error?.issues[0]).toMatchObject({
      path: ["channels"],
      message: "Оберіть хоча б один канал повідомлень",
    });
  });
});
