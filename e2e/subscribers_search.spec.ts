import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { ADMIN_SESSION_FILE, createClient, expectNoSidewaysScroll, PHONE } from "./support.ts";

// What subscribers_objects.spec.ts leaves behind: an active object with this tracker on it
const OBJECT = "Об'єкт 1";
const OBJECT_IMEI = "356938035643825";
const CLIENT = "Клієнт для пошуку";
const CLIENT_PHONE = "+380939876543";
const PROGRAM = "Програма А";
const TARIFF = /^Тариф 1 2027,/;
// The worker takes a task within its polling interval, then the screen asks every 1.5 s
const EXPORT_TIMEOUT_MS = 60_000;

const headerSearch = (page: Page) => page.locator(".app-header").getByLabel("Пошук по системі");

async function typeInHeader(page: Page, text: string): Promise<void> {
  await headerSearch(page).click();
  await headerSearch(page).fill(text);
}

test.describe.serial("the search, the home page and the export", () => {
  test.use({ storageState: ADMIN_SESSION_FILE });

  test("the header finds an object by the last digits of its IMEI", async ({ page }) => {
    await page.goto("/objects");
    await typeInHeader(page, OBJECT_IMEI.slice(-6));
    await expect(page.getByRole("option", { name: new RegExp(`^IMEI ${OBJECT_IMEI}`) })).toBeVisible();
    await page.getByRole("option", { name: new RegExp(`^${OBJECT}`) }).click();
    await expect(page.getByRole("heading", { name: OBJECT, exact: true })).toBeVisible();
    await expect(headerSearch(page)).toHaveValue("");
  });

  test("the header finds a client by the last digits of a phone, and Enter opens all results", async ({ page }) => {
    await createClient(page, { name: CLIENT, program: PROGRAM, tariff: TARIFF, phone: CLIENT_PHONE });
    const lastDigits = CLIENT_PHONE.slice(-7);
    // The line of the contact, its name and phone: the client's own line now reads «name, ID …» too
    const contactLine = new RegExp(`^${CLIENT} \\+380`);

    await page.goto("/objects");
    await typeInHeader(page, lastDigits);
    await page.getByRole("option", { name: contactLine }).click();
    await expect(page.getByRole("heading", { name: CLIENT, exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Контакти", selected: true })).toBeVisible();

    await typeInHeader(page, lastDigits);
    await expect(page.getByRole("option", { name: contactLine })).toBeVisible();
    await headerSearch(page).press("Enter");
    await expect(page).toHaveURL(new RegExp(`/search\\?q=${lastDigits}$`));
    const contacts = page.getByRole("region", { name: "Контакти" });
    await expect(contacts.getByRole("link", { name: CLIENT, exact: true })).toBeVisible();

    await page.getByLabel("Що шукати").fill("0000000");
    await expect(page.getByText("Нічого не знайдено. Перевірте номер або назву.")).toBeVisible();
  });

  test("the home page counts the records, and the clients and objects of each program", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Головна" })).toBeVisible();
    // The tiles are links now, beside the same words in the menu
    const tiles = page.getByRole("main");
    await expect(tiles.getByRole("link", { name: /^Клієнти \d+ Відкрити список$/ })).toBeVisible();
    await expect(tiles.getByRole("link", { name: /^Активні об'єкти \d+ Відкрити список$/ })).toBeVisible();
    // D93, Г1-Г3: a block of each program in place of the last records and changes
    await expect(page.getByRole("region", { name: "Мої останні записи" })).toHaveCount(0);
    const program = page.getByRole("region", { name: PROGRAM, exact: true });
    for (const label of ["Клієнти", "Призупинені об'єкти", "Об'єкти на ремонті", "Відключені об'єкти"]) {
      await expect(program.getByRole("link", { name: new RegExp(`^${label} \\d+$`) })).toBeVisible();
    }
    await program.getByRole("link", { name: /^Активні об'єкти [1-9]/ }).click();
    await expect(page).toHaveURL(/\/objects\?.*status=active/);
    await expect(page).toHaveURL(/programId=/);
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();

    await page.goto("/");
    await page.getByRole("main").getByLabel("Пошук по системі").fill(OBJECT_IMEI.slice(-6));
    await page.getByRole("option", { name: new RegExp(`^${OBJECT}`) }).click();
    await expect(page.getByRole("heading", { name: OBJECT, exact: true })).toBeVisible();
  });

  test("a filtered list goes to Excel, and the journal keeps who took it", async ({ page }) => {
    const query = OBJECT_IMEI.slice(-6);
    await page.goto(`/objects?q=${query}`);
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();

    const download = page.waitForEvent("download", { timeout: EXPORT_TIMEOUT_MS });
    await page.getByRole("button", { name: "Excel" }).click();
    await expect(page.getByRole("button", { name: /Готую файл/ })).toBeVisible();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^Об'єкти \d{2}\.\d{2}\.\d{4}\.xlsx$/);
    await expect(page.getByText("Об'єкти: файл готовий, рядків: 1. Він зберігається 24 години.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Завантажити" })).toBeVisible();

    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await file.path());
    const sheet = book.getWorksheet("Об'єкти");
    expect(sheet?.rowCount).toBe(2);
    expect(sheet?.getRow(2).values).toContain(OBJECT);

    await page.goto("/activity?action=export.completed");
    const row = page.getByRole("row", { name: /Експорт в Excel/ });
    await expect(row).toHaveCount(1);
    await row.getByRole("button").click();
    const details = page.getByRole("dialog");
    await expect(details).toContainText("Об'єкти");
    await expect(details).toContainText(`Пошук: «${query}»`);
    await page.keyboard.press("Escape");

    await page.goto("/activity?action=export.downloaded");
    await expect(page.getByRole("row", { name: /Скачування експорту/ })).toHaveCount(1);
  });

  // D93, К4 і О1: the order and the hidden columns are the person's own, kept on the server, and Excel follows them
  test("the columns of a list move and hide, stay after a reload, go to Excel, and come back", async ({ page }) => {
    const query = OBJECT_IMEI.slice(-6);
    const headers = page.getByRole("columnheader");
    await page.goto(`/objects?q=${query}`);
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();

    await headers.filter({ hasText: "Статус" }).dragTo(headers.filter({ hasText: "Назва" }));
    await expect(headers.nth(0)).toHaveText("Статус");
    await expect(headers.nth(1)).toContainText("Назва");

    // The menu from the keyboard: it takes the focus, and Escape gives it back to the button
    const columnsButton = page.getByRole("button", { name: "Колонки" });
    const menu = page.getByRole("group", { name: "Колонки списку" });
    await columnsButton.focus();
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("checkbox", { name: "Назва" })).toBeDisabled();
    await menu.getByRole("checkbox", { name: "Трекер" }).focus();
    await page.keyboard.press("Space");
    await expect(menu.getByRole("checkbox", { name: "Трекер" })).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(columnsButton).toBeFocused();
    await expect(headers.filter({ hasText: "Трекер" })).toHaveCount(0);

    await page.reload();
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();
    await expect(headers.nth(0)).toHaveText("Статус");
    await expect(headers.filter({ hasText: "Трекер" })).toHaveCount(0);

    const download = page.waitForEvent("download", { timeout: EXPORT_TIMEOUT_MS });
    await page.getByRole("button", { name: "Excel" }).click();
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await (await download).path());
    expect(book.getWorksheet("Об'єкти")?.getRow(1).values).toEqual([
      undefined,
      "Статус",
      "Статус з",
      "Назва",
      "ID клієнта",
      "Клієнт",
      "Програма",
      "Тариф",
      "Власний тариф",
      "Послуги",
      "Дата підключення",
      "Створено",
    ]);

    // On a phone the headers stay in place under the finger, the name is pinned first, and the menu says where the
    // order is set
    await page.setViewportSize(PHONE);
    await expect(headers.nth(0)).toContainText("Назва");
    await expect(headers.nth(1)).toHaveText("Статус");
    await expect(headers.nth(0)).not.toHaveAttribute("draggable", "true");
    await columnsButton.click();
    await expect(menu).toContainText("Порядок колонок змінюється на комп'ютері");
    await expectNoSidewaysScroll(page);
    await menu.getByRole("button", { name: "Стандартний вигляд" }).click();
    await expect(menu.getByRole("button", { name: "Стандартний вигляд" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(headers.nth(1)).toContainText("Клієнт");
    await expect(headers.filter({ hasText: "Трекер" })).toHaveCount(1);

    // The list of clients keeps its own view
    await page.setViewportSize({ width: 1440, height: 680 });
    await page.goto("/subscribers");
    await columnsButton.click();
    await menu.getByRole("checkbox", { name: "Менеджер" }).click();
    await expect(menu.getByRole("checkbox", { name: "Менеджер" })).not.toBeChecked();
    await page.keyboard.press("Escape");
    await expect(headers.filter({ hasText: "Менеджер" })).toHaveCount(0);
    await columnsButton.click();
    await menu.getByRole("button", { name: "Стандартний вигляд" }).click();
    await page.keyboard.press("Escape");
    await expect(headers.filter({ hasText: "Менеджер" })).toHaveCount(1);
  });

  test("the home page and the search fit a phone, and the header leads to the search", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Головна" })).toBeVisible();
    // The heading comes before the numbers: the width is measured once the programs are on the page
    await expect(page.getByRole("region", { name: PROGRAM, exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.goto("/objects");
    await page.getByRole("button", { name: "Відкрити пошук" }).click();
    await expect(page).toHaveURL(/\/search$/);
    await page.getByLabel("Що шукати").fill(OBJECT_IMEI.slice(-6));
    const objects = page.getByRole("region", { name: "Об'єкти" });
    await expect(objects.getByRole("link", { name: OBJECT, exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
