import { describe, expect, it } from "vitest";
import { firstPayerOf, firstPayerSchema, payerCreateSchema, paymentProblems, type FirstPayer } from "./payers.ts";

describe("the form of a payer", () => {
  it("asks each form of payment for its own fields", () => {
    const fieldsOf = (paymentMethod: "invoice" | "vchasno" | "iban") =>
      paymentProblems({ paymentMethod }).map((problem) => problem.field);
    expect(fieldsOf("invoice")).toEqual(["legalName", "taxId"]);
    expect(fieldsOf("vchasno")).toEqual(["legalName", "taxId", "vchasnoEmail"]);
    // К10 (D93): the details go to the contacts of payment notices
    expect(fieldsOf("iban")).toEqual([]);
  });

  it("takes IBAN with no contact for the details", () => {
    expect(payerCreateSchema.safeParse({ name: "Платник", paymentMethod: "iban" }).success).toBe(true);
  });

  it("keeps a phone for the details in the form a search compares with", () => {
    const parsed = payerCreateSchema.parse({ name: "Платник", paymentMethod: "iban", detailsContact: "067 123 45 67" });
    expect(parsed.detailsContact).toBe("+380671234567");
  });

  it("takes an email for the details", () => {
    const parsed = payerCreateSchema.parse({
      name: "Платник",
      paymentMethod: "iban",
      detailsContact: "A@Example.test",
    });
    expect(parsed.detailsContact).toBe("a@example.test");
  });

  it("refuses what is neither", () => {
    const result = payerCreateSchema.safeParse({ name: "Платник", paymentMethod: "iban", detailsContact: "завтра" });
    expect(result.error?.issues[0]?.message).toBe("Вкажіть телефон або пошту, куди надсилати реквізити");
  });
});

describe("the first payer of a new client", () => {
  const firstOf = (payer: Partial<FirstPayer>) =>
    firstPayerOf({
      name: "ТОВ Клієнт",
      taxId: "12345678",
      payer: { paymentMethod: "invoice", paymentTermsNote: null, ...payer },
    });

  it("takes the name and the tax number of the client, and the name again for a bill", () => {
    expect(firstOf({})).toMatchObject({ name: "ТОВ Клієнт", taxId: "12345678", legalName: "ТОВ Клієнт" });
    expect(firstOf({ paymentMethod: "vchasno", vchasnoEmail: "bill@example.test" }).legalName).toBe("ТОВ Клієнт");
  });

  it("keeps a full legal name that came with it, but not one of spaces", () => {
    expect(firstOf({ legalName: "Товариство Клієнт" }).legalName).toBe("Товариство Клієнт");
    const spaces = firstPayerSchema.parse({ paymentMethod: "invoice", legalName: "   " });
    expect(firstOf(spaces).legalName).toBe("ТОВ Клієнт");
  });

  it("leaves the full legal name empty where no bill goes", () => {
    expect(firstOf({ paymentMethod: "iban", detailsContact: "+380671234567" }).legalName).toBeNull();
  });
});
