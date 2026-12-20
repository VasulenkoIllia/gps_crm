import { addDays, firstOfNextMonth, todayKyiv } from "@gps_crm/shared";
import { expect, test, type Page, type Request } from "@playwright/test";
import {
  ADMIN_SESSION_FILE,
  cardAction,
  cardChange,
  createClient,
  expectNoSidewaysScroll,
  formLabels,
  PHONE,
  pick,
  pressInForm,
  openPageTab,
  pageTabs,
  rowAction,
  save,
  typeDate,
} from "./support.ts";

const PROGRAM = "Програма А";
const TARIFF = /^Тариф 1 2027,/;
const OLD_TARIFF = /^Тариф 1,/;
const COMPANY_TYPE = "Юрособа або ФОП (B2B)";
const STATE_TYPE = "Держзамовник (B2G)";
const PERSON = "Петренко Петро Петрович";
const COMPANY = "Компанія 1";
const SECOND_COMPANY = "Компанія 2";
const STATE_CLIENT = "Держустанова 1";
// К1, К2 of D93: an old client keeps the ID it had, a new one gets the letters and the next number of its series
const OLD_CODE = "5077";
const PERSON_CODE = /^U1\d{4}$/;
const EDRPOU = "12345678";
const FREE_CODE = "60000";
// К13 of D94: an old client whose ID is the name of its company
const LETTERS_CODE = "TERRAGROUP";
const CONTRACT = "Д-1/2026";
const CONTRACT_FILE = "contract.pdf";

const shownDate = (date: string) => date.split("-").reverse().join(".");

async function openCard(page: Page, name: string): Promise<void> {
  await page.goto("/subscribers");
  await page.getByLabel("Пошук", { exact: true }).fill(name);
  await page.getByRole("row", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

async function openTab(page: Page, tab: string): Promise<void> {
  await openPageTab(page, tab);
}

async function searchList(page: Page, text: string): Promise<void> {
  await page.goto("/subscribers");
  await page.getByLabel("Пошук", { exact: true }).fill(text);
}

// system.spec.ts runs next and starts from an empty archive: every package opened here is restored here
test.describe.serial("the clients", () => {
  test.use({ storageState: ADMIN_SESSION_FILE });

  // The series of «Програма А» come from references.spec.ts, and the clients there and before took the first numbers
  let personCode = "";

  test("a person, a company and a state client take their ID from their own series", async ({ page }) => {
    personCode = await createClient(page, { name: PERSON, program: PROGRAM, tariff: TARIFF });
    expect(personCode).toMatch(PERSON_CODE);
    // D96: the form asks no date, and the first tariff is from the day the client is made
    const startedOn = page.locator(".fact-row").filter({ has: page.getByText("Тариф діє з", { exact: true }) });
    await expect(startedOn).toContainText(shownDate(todayKyiv()));

    // К1: an old client, its ID typed over the offer of the series
    const companyCode = await createClient(page, {
      name: COMPANY,
      type: COMPANY_TYPE,
      taxId: EDRPOU,
      code: OLD_CODE,
      program: PROGRAM,
      tariff: TARIFF,
      phone: "+380502223344",
    });
    expect(companyCode).toBe(OLD_CODE);

    const stateCode = await createClient(page, {
      name: STATE_CLIENT,
      type: STATE_TYPE,
      taxId: "87654322",
      program: PROGRAM,
      tariff: TARIFF,
      phone: "+380503334455",
    });
    expect(stateCode).toBe("100000");
  });

  test("a client is found by its ID, with letters typed small or without letters", async ({ page }) => {
    await searchList(page, OLD_CODE);
    await expect(page.getByRole("row", { name: new RegExp(COMPANY) })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(PERSON) })).toHaveCount(0);
    // The day a client came in, right after its name
    await expect(page.getByRole("columnheader").nth(1)).toContainText("Створено");
    const companyRow = page.getByRole("row", { name: new RegExp(COMPANY) });
    await expect(companyRow.getByRole("cell").nth(1)).toContainText(shownDate(todayKyiv()));

    await searchList(page, personCode.toLowerCase());
    await expect(page.getByRole("row", { name: new RegExp(PERSON) })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(COMPANY) })).toHaveCount(0);
    await expect(page.getByText("Клієнтів: 1")).toBeVisible();
  });

  test("a form warns about a duplicate without stopping the work", async ({ page }) => {
    await page.goto("/subscribers");
    await page.getByRole("button", { name: "Новий клієнт" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("ЄДРПОУ / ІПН").fill(EDRPOU);
    await expect(form.getByText("Можливі дублікати")).toBeVisible();
    await expect(form.getByRole("link", { name: COMPANY })).toBeVisible();
    await form.getByRole("button", { name: "Скасувати" }).click();
    await page
      .getByRole("dialog", { name: "Закрити без збереження?" })
      .getByRole("button", { name: "Закрити", exact: true })
      .click();
  });

  test("the change of a client keeps the manager, so a client can be handed over", async ({ page }) => {
    await openCard(page, COMPANY);
    await cardChange(page, COMPANY, "Дані клієнта");
    const form = page.getByRole("dialog");
    await expect(form.getByLabel("Назва або ПІБ")).toHaveValue(COMPANY);
    // К10 (D93): the order of a new client, the manager on top
    await expect(formLabels(form)).toHaveText([
      "Менеджер",
      "Назва або ПІБ",
      "ЄДРПОУ / ІПН",
      "Тип клієнта",
      "Знижка",
      "Відстрочка оплати, днів",
      "Посилання на CRM",
      "Примітка",
    ]);
    await form.getByRole("button", { name: "Скасувати" }).click();
    await expect(form).toBeHidden();
  });

  test("an ID changed by hand stands in the journal, and the old one is free again", async ({ page }) => {
    await openCard(page, COMPANY);
    await cardChange(page, COMPANY, "ID клієнта");
    const form = page.getByRole("dialog");
    await form.getByLabel("Новий ID").fill(personCode);
    await expect(form.getByText("ID уже використовує клієнт", { exact: false })).toBeVisible();

    await form.getByLabel("Новий ID").fill(FREE_CODE);
    await save(page);
    await expect(page.getByText(FREE_CODE, { exact: true })).toBeVisible();

    await openTab(page, "Журнал дій");
    await expect(page.getByRole("row", { name: /Новий клієнт/ })).toBeVisible();
    await page
      .getByRole("row", { name: /Зміна ID клієнта/ })
      .getByRole("button")
      .click();
    await expect(page.getByRole("dialog").getByText(`Було: ${OLD_CODE}`)).toBeVisible();
    await expect(page.getByRole("dialog").getByText(`Стало: ${FREE_CODE}`)).toBeVisible();

    await page.goto("/activity?action=subscriber.code_changed");
    await expect(page.getByRole("row", { name: /Зміна ID клієнта/ })).toContainText(COMPANY);
  });

  test("a tariff changes from a date, and the card keeps the versions", async ({ page }) => {
    await openCard(page, PERSON);
    await cardChange(page, PERSON, "Тариф");
    // D96, Д6: a tariff of another program takes the objects to a server of it, and the form asks which
    await pick(page, "Програма", "Програма Б");
    await expect(page.getByRole("dialog").getByText("Сервер об'єктів", { exact: true })).toBeVisible();
    await pick(page, "Програма", PROGRAM);
    await expect(page.getByRole("dialog").getByText("Сервер об'єктів", { exact: true })).toHaveCount(0);
    await pick(page, "Тариф", OLD_TARIFF);
    await expect(page.getByRole("dialog").getByLabel("Діє з", { exact: true })).toHaveValue(
      shownDate(firstOfNextMonth(todayKyiv())),
    );
    await save(page);

    await expect(page.getByText("Тариф 1, місяць", { exact: false })).toBeVisible();
    await cardChange(page, PERSON, "Тариф");
    // П3: the one in force now and the planned one, each under its own word
    await expect(page.getByRole("dialog").getByText("Зараз", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog").getByText("Тариф 1 2027", { exact: false })).toBeVisible();
    await expect(page.getByRole("dialog").getByText("Заплановано", { exact: true })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).click();

    // D91: the list shows the newest version, with the day it takes over
    await page.goto("/subscribers");
    await page.getByLabel("Пошук", { exact: true }).fill(PERSON);
    await expect(page.getByRole("row", { name: new RegExp(PERSON) })).toContainText(
      `з ${shownDate(firstOfNextMonth(todayKyiv()))}`,
    );
  });

  // К12, К13 of D94: an ID of Latin letters alone, and the day a tariff began corrected after saving
  test("an ID may be letters alone, and the date of a tariff is corrected in place", async ({ page }) => {
    await openCard(page, STATE_CLIENT);
    await cardChange(page, STATE_CLIENT, "ID клієнта");
    await page.getByRole("dialog").getByLabel("Новий ID").fill("terra group");
    await save(page);
    await expect(page.getByText(LETTERS_CODE, { exact: true })).toBeVisible();

    // Its first tariff is from the day it was made (D96): corrected into the past, it stands under «Тариф діє з»
    const corrected = shownDate(addDays(todayKyiv(), -10));
    await cardChange(page, STATE_CLIENT, "Дата початку тарифу");
    await expect(page.getByRole("dialog").getByText("Тариф лишається той самий", { exact: false })).toBeVisible();
    await typeDate(page, "Нова дата", corrected);
    await save(page);
    const startedOn = page.locator(".fact-row").filter({ has: page.getByText("Тариф діє з", { exact: true }) });
    await expect(startedOn).toContainText(corrected);

    await openTab(page, "Журнал дій");
    await expect(page.getByRole("row", { name: /Зміна дати тарифу клієнта/ })).toBeVisible();
    await searchList(page, "erragr");
    await expect(page.getByRole("row", { name: new RegExp(STATE_CLIENT) })).toContainText(LETTERS_CODE);
  });

  test("a second contact takes over as the primary one", async ({ page }) => {
    await openCard(page, COMPANY);
    await openTab(page, "Контакти");
    await expect(page.getByRole("row", { name: /Контактна Особа/ })).toContainText("Основна");

    await page.getByRole("button", { name: "Додати контакт" }).click();
    const form = page.getByRole("dialog");
    // К10 (D93): the order of the first person of a new client, with the fields only this form has
    await expect(formLabels(form)).toHaveText([
      "ПІБ",
      "Телефон",
      "Додатковий телефон",
      "Email",
      "Посада",
      "Посилання на CRM",
      "Канали повідомлень",
      "Telegram Chat ID",
      "Viber Chat ID",
      "Примітка",
    ]);
    await form.getByLabel("ПІБ").fill("Другий Контакт");
    await form.getByLabel("Телефон", { exact: true }).fill("+380504445566");
    // D93, К10: several channels at once; of their identifiers only the address is a must (D96, К15)
    await form.getByRole("checkbox", { name: "Email" }).check();
    await form.getByRole("checkbox", { name: "Viber" }).check();
    await expect(form.getByRole("textbox", { name: "Email" })).toHaveAttribute("aria-required", "true");
    await expect(form.getByLabel("Viber Chat ID")).not.toHaveAttribute("aria-required", "true");
    await form.getByRole("textbox", { name: "Email" }).fill("contact@example.test");
    await save(page);
    await expect(page.getByRole("row", { name: /Другий Контакт/ })).toContainText("Viber, Email");

    await rowAction(page, "Другий Контакт", "Зробити основною");
    await page.getByRole("dialog").getByRole("button", { name: "Зробити основною" }).click();
    await expect(page.getByRole("row", { name: /Другий Контакт/ })).toContainText("Основна");
    await expect(page.getByRole("row", { name: /Контактна Особа/ })).not.toContainText("Основна");
  });

  test("one payer serves two clients, and the same tax number is a hint", async ({ page }) => {
    await createClient(page, {
      name: SECOND_COMPANY,
      type: COMPANY_TYPE,
      taxId: "87654322",
      program: PROGRAM,
      tariff: TARIFF,
      phone: "+380505556677",
    });
    await openTab(page, "Платники");
    await page.getByRole("button", { name: "Додати платника" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("ЄДРПОУ / ІПН").fill(EDRPOU);
    await expect(form.getByText(`Платник із таким номером уже є: ${COMPANY}`)).toBeVisible();
    await form.getByRole("button", { name: "Прив'язати наявного" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: COMPANY, exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Додати платника" }).click();
    await form.getByLabel("Назва або ПІБ").fill("Платник 3");
    await pick(page, "Спосіб оплати", "Рахунок");
    await form.getByLabel("Повна назва юрособи").fill("Платник 3 повна назва");
    let sent = 0;
    const countSent = (request: Request) => {
      if (request.method() === "POST" && request.url().includes("/payers")) sent += 1;
    };
    page.on("request", countSent);
    await pressInForm(page, "Зберегти");
    await expect(form.getByText("Вкажіть ЄДРПОУ або ІПН")).toBeVisible();
    page.off("request", countSent);
    expect(sent).toBe(0);

    await pick(page, "Спосіб оплати", "IBAN-реквізити");
    await expect(form.getByLabel("Куди надсилати реквізити: телефон або пошта")).toHaveCount(0);
    await save(page);
    await expect(page.getByRole("heading", { name: "Платник 3", exact: true })).toBeVisible();

    await openCard(page, COMPANY);
    await openTab(page, "Платники");
    await expect(page.getByRole("link", { name: SECOND_COMPANY })).toBeVisible();

    // D90: the list of payers finds one by its code and names every client it pays for
    await page.goto("/payers");
    await page.getByLabel("Пошук", { exact: true }).fill(EDRPOU);
    const row = page.getByRole("row", { name: new RegExp(EDRPOU) });
    await expect(row.getByRole("link", { name: COMPANY, exact: true })).toBeVisible();
    await expect(row.getByRole("link", { name: SECOND_COMPANY, exact: true })).toBeVisible();
  });

  test("a contract with a file shows in the list as running out", async ({ page }) => {
    const today = todayKyiv();
    await openCard(page, COMPANY);
    await openTab(page, "Договори");
    await page.getByRole("button", { name: "Додати договір" }).click();
    const form = page.getByRole("dialog");
    await pick(page, "Платник", COMPANY);
    await form.getByLabel("Номер договору").fill(CONTRACT);
    await typeDate(page, "Дата підписання", shownDate(today));
    await typeDate(page, "Діє до", shownDate(addDays(today, 10)));
    await form.locator('input[type="file"]').setInputFiles({
      name: CONTRACT_FILE,
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n"),
    });
    await save(page);

    const row = page.getByRole("row", { name: new RegExp(CONTRACT) });
    await expect(row).toContainText("Діючий");
    await expect(row).toContainText("Спливає");
    const file = await row.getByRole("link", { name: CONTRACT_FILE }).getAttribute("href");
    const opened = await page.request.get(file ?? "");
    expect(opened.status()).toBe(200);
    expect(opened.headers()["content-type"]).toContain("application/pdf");

    await page.goto("/contracts?expiring=true");
    await expect(page.getByRole("row", { name: new RegExp(CONTRACT) })).toContainText("Спливає");
    await page.goto("/contracts?status=expired");
    await expect(page.getByText("За цими фільтрами нічого немає")).toBeVisible();

    await openCard(page, COMPANY);
    await expect(page.getByText(shownDate(addDays(today, 10)), { exact: true }).first()).toBeVisible();
  });

  test("a client goes to the archive with what is theirs, and comes back as a package", async ({ page }) => {
    await openCard(page, STATE_CLIENT);
    await cardAction(page, STATE_CLIENT, "Архівувати");
    await page.getByRole("dialog").getByRole("button", { name: "Архівувати" }).click();
    await expect(page.getByText("В архіві", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: `Змінити: ${STATE_CLIENT}`, exact: true })).toHaveCount(0);

    await searchList(page, STATE_CLIENT);
    await expect(page.getByText("За цими фільтрами нічого немає")).toBeVisible();

    await page.goto("/archive");
    const row = page.getByRole("row", { name: new RegExp(STATE_CLIENT) });
    await row.getByRole("button", { name: "Відновити" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Відновити" }).click();
    await expect(page.getByText("В архіві поки нічого немає")).toBeVisible();

    await openCard(page, STATE_CLIENT);
    await openTab(page, "Контакти");
    await expect(page.getByRole("row", { name: /Контактна Особа/ })).toContainText("Активна");
  });

  test("the list, the card and the forms fit a phone without sideways scroll", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/subscribers");
    await expect(page.getByRole("cell").first()).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.getByRole("button", { name: "Новий клієнт" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).click();

    await page
      .getByRole("row", { name: new RegExp(COMPANY) })
      .first()
      .click();
    await expect(pageTabs(page, "Контакти")).toBeVisible();
    await expectNoSidewaysScroll(page);
    for (const tab of ["Контакти", "Платники", "Договори", "Журнал дій"]) {
      await openTab(page, tab);
      await expectNoSidewaysScroll(page);
    }

    await page.goto("/contracts");
    await expect(page.getByRole("cell").first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.goto("/id-series");
    await expect(page.getByRole("cell").first()).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
