import { REFERENCE_KINDS } from "@gps_crm/shared";
import { expect, test, type Page } from "@playwright/test";
import {
  ADMIN_SESSION_FILE,
  createClient,
  expectNoSidewaysScroll,
  PHONE,
  pick,
  pressInForm,
  rowAction,
  save,
  TABLET,
  typeDate,
} from "./support.ts";

const PROGRAM = "Програма А";
const SECOND_PROGRAM = "Програма Б";
const SERVER = "Сервер 1";
const SECOND_SERVER = "Сервер 2";
const TARIFF = "Тариф 1";
const NEW_TARIFF = "Тариф 1 2027";
// D88: each of the two names the other under its name
const NEW_VERSION_ROW = new RegExp(`${NEW_TARIFF} нова версія тарифу ${TARIFF}`);
const OLD_VERSION_ROW = new RegExp(`${TARIFF} є нова версія: ${NEW_TARIFF}`);
const FREE_SERVER = "Сервер безкоштовної програми";
const FREE_TARIFF = "Безкоштовний";
const ADDON = "Послуга 1";
const OPERATOR = "Оператор 1";
const PLAN_NOTE = "Для трекерів";
const PAST_DATE = "01.01.2026";
const CLIENT_COUNT_COLUMN = 5;
// К2 of D93: the series of a program, set before its first client
const PERSON_TYPE = "Фізична особа (B2C)";
const COMPANY_TYPE = "Юрособа або ФОП (B2B)";
const STATE_TYPE = "Держзамовник (B2G)";

async function openAddForm(page: Page, tab: string, label: string): Promise<void> {
  await page.goto(`/references?tab=${tab}`);
  await page.getByRole("button", { name: label }).first().click();
}

async function addNamed(page: Page, tab: string, addLabel: string, name: string): Promise<void> {
  await openAddForm(page, tab, addLabel);
  await page.getByRole("dialog").getByLabel("Назва").fill(name);
  await save(page);
  await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
}

async function fillServer(page: Page, name: string): Promise<void> {
  await page.getByRole("dialog").getByLabel("Назва").fill(name);
  await page.getByRole("dialog").getByLabel("Адреса").fill("https://monitoring.example.test");
  await page.getByRole("dialog").getByLabel("Собівартість ліцензії за 1 об'єкт").fill("12,50");
}

// The first with «Зберегти й додати ще»: the emptied fields of the next one show no refusals before a press (П7)
async function addServers(page: Page, first: string, second: string): Promise<void> {
  await openAddForm(page, "servers", "Додати сервер");
  await pick(page, "Програма", PROGRAM);
  await fillServer(page, first);
  await typeDate(page, "Собівартість діє з", PAST_DATE);
  await pressInForm(page, "Зберегти й додати ще");
  const form = page.getByRole("dialog");
  await expect(page.getByRole("row", { name: new RegExp(first) })).toBeVisible();
  await expect(form.getByLabel("Назва")).toHaveValue("");
  await expect(form.locator(".ant-form-item-explain-error")).toHaveCount(0);

  await fillServer(page, second);
  await save(page);
}

async function deactivate(page: Page, tab: string, rowName: string): Promise<void> {
  await page.goto(`/references?tab=${tab}`);
  await rowAction(page, rowName, "Деактивувати");
  await save(page, "Деактивувати");
}

async function restoreFromArchive(page: Page, label: string): Promise<void> {
  const row = page.getByRole("row", { name: new RegExp(label) });
  await row.getByRole("button", { name: "Відновити" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Відновити" }).click();
}

// system.spec.ts runs next and starts from an empty archive: every package opened here is restored here
test.describe.serial("the references", () => {
  test.use({ storageState: ADMIN_SESSION_FILE });

  test("a list is typed in without leaving the form", async ({ page }) => {
    await openAddForm(page, "programs", "Додати програму");
    const form = page.getByRole("dialog");
    await form.getByLabel("Назва").fill(PROGRAM);
    await form.getByRole("button", { name: "Зберегти й додати ще" }).click();
    await expect(page.getByText("Збережено")).toBeVisible();
    await expect(form.getByLabel("Назва")).toHaveValue("");
    await expect(form.getByLabel("Назва")).toBeFocused();

    await form.getByLabel("Назва").fill(PROGRAM.toUpperCase());
    await pressInForm(page, "Зберегти");
    await expect(form.getByText("Така програма вже є")).toBeVisible();

    await form.getByLabel("Назва").fill(SECOND_PROGRAM);
    await save(page);
    await expect(page.getByRole("cell", { name: PROGRAM, exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: SECOND_PROGRAM, exact: true })).toBeVisible();
  });

  test("the rest of the references fill in", async ({ page }) => {
    await addServers(page, SERVER, SECOND_SERVER);
    await expect(page.getByRole("row", { name: new RegExp(SERVER) })).toContainText("12,50 грн");
    await expect(page.getByRole("row", { name: new RegExp(SERVER) })).toContainText(PAST_DATE);

    await addNamed(page, "tracker-models", "Додати модель", "Модель 1");
    await addNamed(page, "tracker-models", "Додати модель", "Модель 2");
    await addNamed(page, "sim-operators", "Додати оператора", OPERATOR);
    await addNamed(page, "contractors", "Додати підрядника", "Підрядник 1");
    await addNamed(page, "disconnect-reasons", "Додати причину", "Причина 1");

    await openAddForm(page, "sim-plans", "Додати тариф оператора");
    await pick(page, "Оператор", OPERATOR);
    await page.getByRole("dialog").getByLabel("Назва").fill("План 1");
    await page.getByRole("dialog").getByLabel("Примітка").fill(PLAN_NOTE);
    await pressInForm(page, "Зберегти й додати ще");
    await expect(page.getByRole("row", { name: /План 1/ })).toContainText(OPERATOR);
    // Д4 of D96: the note stands in the table, not in the form alone
    await expect(page.getByRole("row", { name: /План 1/ })).toContainText(PLAN_NOTE);

    // The operator stays for the next plan, and that is no unsaved work to ask about
    await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a tariff offers only the servers of its program", async ({ page }) => {
    await openAddForm(page, "tariffs", "Додати тариф");
    const form = page.getByRole("dialog");
    await pick(page, "Програма", SECOND_PROGRAM);
    await form.getByRole("combobox", { name: "Сервер" }).click();
    await expect(page.getByRole("option", { name: SERVER })).toHaveCount(0);
    await form.getByRole("combobox", { name: "Сервер" }).press("Escape");

    await pick(page, "Програма", PROGRAM);
    await pick(page, "Сервер", SERVER);
    await form.getByLabel("Назва").fill(TARIFF);
    await form.getByLabel("Ціна за період").fill("150");
    await save(page);
    await expect(page.getByRole("row", { name: new RegExp(TARIFF) })).toContainText("150,00 грн");
  });

  test("a tariff nobody chose yet takes a corrected price", async ({ page }) => {
    await page.goto("/references?tab=tariffs");
    await rowAction(page, TARIFF, "Змінити");
    await page.getByRole("dialog").getByLabel("Ціна за період").fill("165,50");
    await save(page);
    await expect(page.getByRole("row", { name: new RegExp(TARIFF) })).toContainText("165,50 грн");
  });

  // Д1 of D96: a free program costs 0 for its server and a free tariff asks 0, with no 1 kopeck to get past the form.
  // Both in PROGRAM, so its deactivation below takes them along.
  test("a free program costs 0 and a free tariff asks 0", async ({ page }) => {
    await openAddForm(page, "servers", "Додати сервер");
    await pick(page, "Програма", PROGRAM);
    await page.getByRole("dialog").getByLabel("Назва").fill(FREE_SERVER);
    await page.getByRole("dialog").getByLabel("Собівартість ліцензії за 1 об'єкт").fill("0");
    await save(page);
    await expect(page.getByRole("row", { name: new RegExp(FREE_SERVER) })).toContainText("0,00 грн");

    await openAddForm(page, "tariffs", "Додати тариф");
    const form = page.getByRole("dialog");
    await pick(page, "Програма", PROGRAM);
    await pick(page, "Сервер", FREE_SERVER);
    await form.getByLabel("Назва").fill(FREE_TARIFF);
    await form.getByLabel("Ціна за період").fill("abc");
    await pressInForm(page, "Зберегти");
    await expect(form.getByText("Вкажіть суму в гривнях, наприклад 150 або 150,50")).toBeVisible();
    await form.getByLabel("Ціна за період").fill("0");
    await save(page);
    // Not a tail of 10,00 or 150,00: the sum stands after the period, with no digit before it
    await expect(page.getByRole("row", { name: new RegExp(FREE_TARIFF) })).toContainText(/(^|[^\d,])0,00 грн/);
  });

  // Д3 of D96: the server waits for Д6, which may take it from the tariff
  test("tariffs and servers filter by program", async ({ page }) => {
    await page.goto("/references?tab=tariffs");
    await page.getByRole("combobox", { name: "Програма" }).click();
    await page.getByRole("option", { name: SECOND_PROGRAM, exact: true }).click();
    await expect(page.getByText("За цими фільтрами нічого немає")).toBeVisible();
    await expect(page).toHaveURL(/programId=/);

    await page.getByRole("combobox", { name: "Програма" }).click();
    await page.getByRole("option", { name: PROGRAM, exact: true }).click();
    await expect(page.getByRole("row", { name: new RegExp(FREE_TARIFF) })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("row", { name: new RegExp(FREE_TARIFF) })).toBeVisible();

    await page.getByRole("tab", { name: "Сервери" }).click();
    await expect(page).not.toHaveURL(/programId=/);
    await expect(page.getByRole("row", { name: new RegExp(FREE_SERVER) })).toBeVisible();
    await page.getByRole("combobox", { name: "Програма" }).click();
    await page.getByRole("option", { name: SECOND_PROGRAM, exact: true }).click();
    await expect(page.getByText("За цими фільтрами нічого немає")).toBeVisible();
  });

  test("the series of ID of a program are set on their own screen, and a type moves over with a warning", async ({
    page,
  }) => {
    await page.goto("/id-series");
    await expect(page.getByText("Серій ще немає")).toBeVisible();
    for (const series of [
      { name: "Фізособи", types: [PERSON_TYPE], from: "10001", to: "49999" },
      { name: "Юрособи", types: [COMPANY_TYPE, STATE_TYPE], from: "50001", to: "99999" },
    ]) {
      await page.getByRole("button", { name: "Нова серія" }).click();
      const form = page.getByRole("dialog");
      await form.getByLabel("Назва").fill(series.name);
      await pick(page, "Програма", PROGRAM);
      for (const type of series.types) await pick(page, "Типи клієнтів", type);
      await form.getByLabel("Літери ID").fill("u");
      await form.getByLabel("Від").fill(series.from);
      await form.getByLabel("До").fill(series.to);
      await form.getByLabel("Наступний номер").fill(series.from);
      await save(page);
    }
    await expect(page.getByRole("row", { name: /Фізособи/ })).toContainText("U10001");
    await expect(page.getByRole("row", { name: /Фізособи/ })).toContainText(PROGRAM);

    await page.getByRole("button", { name: "Нова серія" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("Назва").fill("Держзамовники");
    await pick(page, "Програма", PROGRAM);
    await pick(page, "Типи клієнтів", STATE_TYPE);
    await expect(form.getByText("перейде із серії «Юрособи»", { exact: false })).toBeVisible();
    await form.getByLabel("Від").fill("100000");
    await form.getByLabel("До").fill("199999");
    await form.getByLabel("Наступний номер").fill("100000");
    await save(page);
    await expect(page.getByRole("row", { name: /Держзамовники/ })).toContainText(STATE_TYPE);
    await expect(page.getByRole("row", { name: /Юрособи/ })).not.toContainText(STATE_TYPE);

    await page.getByRole("button", { name: "Нова серія" }).click();
    await form.getByLabel("Назва").fill("Перетин");
    await pick(page, "Програма", PROGRAM);
    await form.getByLabel("Літери ID").fill("U");
    await form.getByLabel("Від").fill("15000");
    await form.getByLabel("До").fill("16000");
    await form.getByLabel("Наступний номер").fill("15000");
    await pressInForm(page, "Зберегти");
    await expect(form.getByText("перетинається", { exact: false }).first()).toBeVisible();
    await form.getByRole("button", { name: "Скасувати" }).click();
    await page
      .getByRole("dialog", { name: "Закрити без збереження?" })
      .getByRole("button", { name: "Закрити", exact: true })
      .click();
  });

  test("a chosen tariff is not rewritten, even from a form opened before", async ({ page, context }) => {
    await page.goto("/references?tab=tariffs");
    await rowAction(page, TARIFF, "Змінити");
    const form = page.getByRole("dialog");
    await form.getByLabel("Ціна за період").fill("170");

    const clientPage = await context.newPage();
    await createClient(clientPage, { name: "Клієнт тарифу", program: PROGRAM, tariff: new RegExp(`^${TARIFF},`) });
    await clientPage.close();
    await pressInForm(page, "Зберегти");
    await expect(form.getByText("Тариф уже використовується", { exact: false }).first()).toBeVisible();

    await page.reload();
    const row = page.getByRole("row", { name: new RegExp(TARIFF) });
    await expect(row).toContainText("165,50 грн");
    await expect(row.getByRole("cell").nth(CLIENT_COUNT_COLUMN)).toHaveText("1");
    await rowAction(page, TARIFF, "Змінити");
    await expect(form.getByLabel("Ціна за період")).toBeDisabled();
    await expect(form.getByRole("combobox", { name: "Програма" })).toBeDisabled();
    await expect(form.getByLabel("Назва")).toBeEnabled();
  });

  test("a new price is a new tariff, and the old one stays as it was", async ({ page }) => {
    await page.goto("/references?tab=tariffs");
    await rowAction(page, TARIFF, "Нова версія тарифу");
    const form = page.getByRole("dialog");
    await form.getByLabel("Назва нового тарифу").fill(NEW_TARIFF);
    await form.getByLabel("Нова ціна за період").fill("180");
    await save(page, "Створити тариф");

    await expect(page.getByRole("row", { name: NEW_VERSION_ROW })).toContainText("180,00 грн");
    await expect(page.getByRole("row", { name: OLD_VERSION_ROW })).toContainText("165,50 грн");
  });

  test("an addon's price goes forward by date, never back", async ({ page }) => {
    await openAddForm(page, "addons", "Додати послугу");
    const form = page.getByRole("dialog");
    await form.getByLabel("Назва").fill(ADDON);
    await pick(page, "Для яких програм", PROGRAM);
    await pick(page, "Для яких програм", SECOND_PROGRAM);
    await form.getByLabel("Ціна за місяць").fill("50");
    await typeDate(page, "Діє з", PAST_DATE);
    await save(page);
    const row = page.getByRole("row", { name: new RegExp(ADDON) });
    await expect(row).toContainText(`${PROGRAM}, ${SECOND_PROGRAM}`);
    await expect(row).toContainText("50,00 грн");

    await rowAction(page, ADDON, "Нова ціна");
    await form.getByLabel("Ціна за місяць").fill("60");
    await save(page, "Додати");
    await expect(row).toContainText("60,00 грн з ");

    await rowAction(page, ADDON, "Нова ціна");
    await form.getByLabel("Ціна за місяць").fill("70");
    await typeDate(page, "Діє з", "02.01.2026");
    await pressInForm(page, "Додати");
    // D87: a planned price stands after the one in force, and the refusal says where to remove a wrong one
    await expect(form.getByText(/^Уже є запланована з .*: нова має діяти пізніше/)).toBeVisible();
    await form.getByRole("button", { name: "Скасувати" }).click();
    await page
      .getByRole("dialog", { name: "Закрити без збереження?" })
      .getByRole("button", { name: "Закрити", exact: true })
      .click();

    await rowAction(page, ADDON, "Історія цін");
    await expect(page.getByRole("dialog").getByText(PAST_DATE)).toBeVisible();
    await expect(page.getByRole("dialog").getByText("50,00 грн")).toBeVisible();
    await expect(page.getByRole("dialog").getByText("(чинна)")).toBeVisible();
    await expect(page.getByRole("dialog").getByText("(запланована)")).toBeVisible();
  });

  test("a deactivated program takes its servers and tariffs along, and leaves the choice", async ({ page }) => {
    await deactivate(page, "servers", SECOND_SERVER);
    await deactivate(page, "programs", PROGRAM);

    await page.goto("/references?tab=tariffs&status=inactive");
    await expect(page.getByRole("row", { name: NEW_VERSION_ROW })).toContainText("Деактивований");
    // Not edited until it is back: its menu holds the way back alone (Д5 of D96)
    await page.getByRole("button", { name: `Дії: ${NEW_TARIFF}`, exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Відновити", exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Змінити", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.goto("/references?tab=tariffs&status=active");
    await expect(page.getByText("За цими фільтрами нічого немає")).toBeVisible();

    await openAddForm(page, "tariffs", "Додати тариф");
    await page.getByRole("dialog").getByRole("combobox", { name: "Програма" }).click();
    await expect(page.getByRole("option", { name: SECOND_PROGRAM })).toBeVisible();
    await expect(page.getByRole("option", { name: PROGRAM, exact: true })).toHaveCount(0);
  });

  test("the archive brings a package back, parents first", async ({ page }) => {
    await page.goto("/archive");
    await restoreFromArchive(page, `Сервер: ${SECOND_SERVER}`);
    await expect(page.getByText(`Спочатку відновіть запис «Програма: ${PROGRAM}»`)).toBeVisible();

    await restoreFromArchive(page, `Програма: ${PROGRAM}`);
    await expect(page.getByText("Записи відновлено")).toBeVisible();
    await restoreFromArchive(page, `Сервер: ${SECOND_SERVER}`);
    await expect(page.getByText("В архіві поки нічого немає")).toBeVisible();

    await page.goto("/references?tab=tariffs&status=active");
    await expect(page.getByRole("cell", { name: NEW_VERSION_ROW })).toBeVisible();
    await page.goto("/references?tab=servers&status=inactive");
    await expect(page.getByText("За цими фільтрами нічого немає")).toBeVisible();
  });

  // Д2 and Д5 of D96: below the active ones while out, and back from its own row, with nothing left in the archive
  test("a deactivated record goes down the list and comes back from its row", async ({ page }) => {
    await deactivate(page, "tracker-models", "Модель 1");
    await expect(page.getByRole("row").nth(1)).toContainText("Модель 2");
    await expect(page.getByRole("row").nth(2)).toContainText("Модель 1");

    await rowAction(page, "Модель 1", "Відновити");
    await expect(page.getByRole("dialog")).toContainText("повернуться записи, деактивовані з ним одночасно");
    await save(page, "Відновити");
    await expect(page.getByText("Запис відновлено")).toBeVisible();
    await expect(page.getByRole("row").nth(1)).toContainText("Модель 1");
    await expect(page.getByRole("row", { name: /Модель 1/ })).toContainText("Активний");

    await page.goto("/archive");
    await expect(page.getByText("В архіві поки нічого немає")).toBeVisible();
  });

  test("the journal shows what happened to the references, in people's words", async ({ page }) => {
    await page.goto("/activity?action=reference.tariff_version_created");
    await page
      .getByRole("row", { name: /Нова версія тарифу/ })
      .getByRole("button")
      .click();
    const details = page.getByRole("dialog");
    await expect(details.getByText("180,00 грн")).toBeVisible();
    await expect(details.getByText(TARIFF, { exact: true })).toBeVisible();

    await page.goto("/activity?action=record.archived");
    const pack = page.getByRole("row", { name: new RegExp(`Програма: ${PROGRAM}`) });
    await expect(pack).toBeVisible();
    // D92: one line for the package, which opens to what went to the archive with it
    await pack.getByRole("button", { name: "Розгорнути рядок" }).click();
    await expect(page.getByText(`Деактивація запису довідника: ${PROGRAM}`, { exact: true })).toBeVisible();
    await page.goto("/activity?action=reference.restored");
    await expect(page.getByRole("row", { name: new RegExp(`Тариф: ${NEW_TARIFF}`) })).toBeVisible();
  });

  for (const [device, size] of [
    ["phone", PHONE],
    ["tablet", TABLET],
  ] as const) {
    test(`every list fits a ${device} without sideways scroll`, async ({ page }) => {
      await page.setViewportSize(size);
      for (const kind of REFERENCE_KINDS) {
        await page.goto(`/references?tab=${kind}`);
        await expect(page.getByRole("heading", { name: "Довідники", exact: true })).toBeVisible();
        await expect(page.getByRole("cell").first()).toBeVisible();
        await expectNoSidewaysScroll(page);
      }
    });
  }
});
