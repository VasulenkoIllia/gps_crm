import { addDays, firstOfNextMonth, todayKyiv } from "@gps_crm/shared";
import { expect, test, type Page } from "@playwright/test";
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
  TABLET,
  typeDate,
} from "./support.ts";

const PROGRAM = "Програма А";
const OTHER_PROGRAM = "Програма Б";
// references.spec.ts gives PROGRAM three servers, so an object asks which (D96, Д6)
const SERVER = "Сервер 1";
const SECOND_SERVER = "Сервер 2";
const TARIFF = /^Тариф 1 2027,/;
const OTHER_TARIFF = /^Тариф 1,/;
const CLIENT = "Клієнт з об'єктами";
const OBJECT = "Об'єкт 1";
// О2 (D93): an object without a name goes by its IMEI
const SECOND_IMEI = "356938035643833";
const MODEL = "Модель 1";
const SECOND_MODEL = "Модель 2";
const CONTRACTOR = "Підрядник 1";
const REASON = "Причина 1";
const OPERATOR = "Оператор 1";
// A required field reads «* Оператор» (О2), and «Тариф оператора» ends otherwise
const OPERATOR_FIELD = /Оператор$/;
const PLAN = "План 1";
const ADDON = "Послуга 1";
const IMEI = "356938035643809";
const NEW_IMEI = "356938035643817";
const SPARE_IMEI = "356938035643825";
const ICCID = "8938003990000000011";
const NEW_ICCID = "8938003990000000029";
// О4 (D96): the serial number of a SIM from the client's register, where it has no ICCID
const SIM_SN = "163001234567";
const SIM_NUMBER_TEXT = "Вкажіть SN (12-13 цифр) або ICCID (19-20 цифр)";
const SIM_PHONE = "+380671234567";
// О6 (D96): a SIM of the client's own, with its number alone
const CLIENT_SIM_IMEI = "356938035643841";
const CLIENT_SIM_PHONE = "+380671112233";
const CLIENT_SIM_PHONE_SHOWN = "+380 67 111 22 33";
const OUR_ICCID = "8938003990000000037";
const SENSOR = "SENSOR-1";

const TODAY = todayKyiv();
const MONTH_AGO = addDays(TODAY, -30);
const WEEK_AGO = addDays(TODAY, -7);
const shownDate = (date: string) => date.split("-").reverse().join(".");

// О2 (D93): the order of the client's list; the date of the tracker, not on the list, next to the date of the connection
const NEW_OBJECT_LABELS = [
  "Назва",
  "Модель",
  "IMEI",
  // О6 (D96): ours or the client's
  "Чия SIM-картка",
  "ICCID або SN",
  "Номер",
  "Оператор",
  "Тариф оператора",
  "Клієнт",
  "Статус",
  "Активний з",
  "Платник",
  "Сервер",
  "Дата підключення",
  "Дата встановлення трекера",
  "Підрядник",
  "Файли",
  "Примітка",
];
// О6 (D96): a SIM of the client has nothing but its number
const OUR_SIM_ONLY = new Set(["ICCID або SN", "Оператор", "Тариф оператора"]);
const CLIENT_SIM_LABELS = NEW_OBJECT_LABELS.filter((label) => !OUR_SIM_ONLY.has(label));
// О2 п. 17 (D93): a photo of the place goes with the new object, a table is added on its card
const PHOTO = {
  name: "місце встановлення.jpg",
  mimeType: "image/jpeg",
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]),
};
const ACT = { name: "акт.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nакт") };

interface NewObject {
  name: string | null;
  imei: string;
  iccid: string;
  // D96: the day of connection and of the tracker may be left out, and then they are the day of the status
  hasExtraDates: boolean;
}

async function fillNewObject(page: Page, { name, imei, iccid, hasExtraDates }: NewObject): Promise<void> {
  const form = page.getByRole("dialog");
  if (name) await form.getByLabel("Назва").fill(name);
  await form.getByLabel("IMEI").fill(imei);
  await form.getByLabel("ICCID або SN").fill(iccid);
  // The day of a status reads as the status: «Активний з» for a new object
  await typeDate(page, "Активний з", shownDate(MONTH_AGO));
  if (hasExtraDates) {
    await typeDate(page, "Дата підключення", shownDate(MONTH_AGO));
    await typeDate(page, "Дата встановлення трекера", shownDate(WEEK_AGO));
  }
  await pick(page, "Підрядник", CONTRACTOR);
  await pick(page, "Сервер", SERVER);
}

async function leaveForm(page: Page): Promise<void> {
  await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).first().click();
  await page.getByRole("dialog", { name: "Закрити без збереження?" }).getByRole("button", { name: "Закрити" }).click();
}

// What a list field of a form shows: antd keeps the chosen title or the placeholder beside its combobox, not in it
function shownChoice(page: Page, label: string) {
  return page
    .getByRole("dialog")
    .locator(".ant-select")
    .filter({ has: page.getByRole("combobox", { name: label }) });
}

async function openObject(page: Page, name: string): Promise<void> {
  await page.goto("/objects");
  await page.getByLabel("Пошук", { exact: true }).fill(name);
  await page.getByRole("row", { name: new RegExp(name) }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

async function changeStatus(page: Page, status: string, date: string, reason?: string): Promise<void> {
  await cardChange(page, OBJECT, "Статус");
  await pick(page, "Статус", status);
  await typeDate(page, `${status} з`, shownDate(date));
  if (reason) await pick(page, "Причина відключення", reason);
  await save(page);
  await expect(page.getByRole("main").getByText(status, { exact: true }).first()).toBeVisible();
}

// system.spec.ts runs next and starts from an empty archive: every package opened here is restored here
test.describe.serial("the objects and the equipment", () => {
  test.use({ storageState: ADMIN_SESSION_FILE });

  test("a tracker is registered into the stock before any object needs it", async ({ page }) => {
    await createClient(page, { name: CLIENT, program: PROGRAM, tariff: TARIFF });

    await page.goto("/equipment");
    await page.getByRole("button", { name: "Новий трекер" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("IMEI").fill(IMEI);
    await pick(page, "Модель", MODEL);
    await pick(page, "Власність", "Оренда");
    await save(page);
    await expect(page.getByRole("row", { name: new RegExp(IMEI) })).toContainText("На складі");

    await page.getByRole("button", { name: "Новий трекер" }).click();
    await form.getByLabel("IMEI").fill(IMEI);
    await expect(form.getByText("Такий номер уже є")).toBeVisible();
    await pressInForm(page, "Зберегти");
    await expect(form.getByText("Трекер з таким IMEI уже є")).toBeVisible();
    await leaveForm(page);
  });

  test("a client gets an object with a tracker from the stock and a new SIM", async ({ page }) => {
    await page.goto("/subscribers");
    await page.getByLabel("Пошук", { exact: true }).fill(CLIENT);
    await page.getByRole("row", { name: new RegExp(CLIENT) }).click();
    // The only payer is filled in on every opening, not just the first
    await page.getByRole("button", { name: "Додати об'єкт" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).first().click();
    await page.getByRole("button", { name: "Додати об'єкт" }).click();
    const form = page.getByRole("dialog");
    // From the card of a client the client is settled
    await expect(formLabels(form)).toHaveText(NEW_OBJECT_LABELS.filter((label) => label !== "Клієнт"));
    await fillNewObject(page, { name: OBJECT, imei: IMEI, iccid: ICCID, hasExtraDates: true });
    await expect(form.getByText("Цей запис уже є і вільний: його й буде встановлено")).toBeVisible();
    await expect(form.getByLabel("Модель")).toHaveCount(0);
    await form.getByLabel("Номер").fill(SIM_PHONE);
    await pick(page, OPERATOR_FIELD, OPERATOR);
    await pick(page, "Тариф оператора", PLAN);
    await form.getByRole("button", { name: "Додати послугу" }).click();
    await pick(page, "Послуга", ADDON);
    // A service belongs to a program: another program takes it off the form
    await form.getByLabel("Свій тариф об'єкта").check();
    await expect(form.getByRole("combobox", { name: "Послуга" })).toHaveCount(1);
    await pick(page, "Програма", OTHER_PROGRAM);
    await expect(form.getByRole("combobox", { name: "Послуга" })).toHaveCount(0);
    // О2 put the services above the tariff: the form says where they went
    await expect(page.getByText("Послуги прибрано: вони з іншої програми")).toBeVisible();
    await form.getByLabel("Свій тариф об'єкта").uncheck();
    // A server of the program the own tariff had would not do: the field asks again (D96, Д6)
    await expect(shownChoice(page, "Сервер")).toHaveText("Оберіть зі списку");
    await pick(page, "Сервер", SERVER);
    await form.getByRole("button", { name: "Додати послугу" }).click();
    await pick(page, "Послуга", ADDON);
    // A file taken off the list hands the focus to the one that took its place
    await form.locator('input[type="file"]').setInputFiles([ACT, PHOTO]);
    await form.getByRole("button", { name: `Прибрати ${ACT.name}` }).click();
    await expect(form.getByText(ACT.name)).toHaveCount(0);
    await expect(form.getByText(PHOTO.name)).toBeVisible();
    await expect(form.getByRole("button", { name: `Прибрати ${PHOTO.name}` })).toBeFocused();
    await pressInForm(page, "Створити");
    await expect(page.getByRole("heading", { name: OBJECT, exact: true })).toBeVisible();
    await expect(page.getByText("Об'єкт створено")).toBeVisible();
    await expect(page.getByRole("main")).toContainText(CLIENT);
    await expect(page.getByRole("main")).toContainText(IMEI);
    await expect(page.getByRole("main")).toContainText(shownDate(WEEK_AGO));
    await expect(page.getByRole("main")).toContainText(CONTRACTOR);
    await expect(page.getByRole("main")).toContainText(SERVER);

    await page.getByRole("tab", { name: "Послуги" }).click();
    await expect(page.getByRole("row", { name: new RegExp(ADDON) })).toBeVisible();

    await page.goto("/equipment");
    await expect(page.getByRole("row", { name: new RegExp(IMEI) })).toContainText(OBJECT);
    await expect(page.getByRole("row", { name: new RegExp(IMEI) })).toContainText(CONTRACTOR);
    await page.getByRole("tab", { name: "SIM-картки" }).click();
    await expect(page.getByRole("row", { name: new RegExp(ICCID) })).toContainText(OBJECT);
  });

  test("an object keeps the files of its place: added, opened and taken off on its card", async ({ page }) => {
    await openObject(page, OBJECT);
    await page.getByRole("tab", { name: "Файли" }).click();
    const photo = page.getByRole("row", { name: new RegExp(PHOTO.name) });
    await expect(photo).toBeVisible();
    const href = await photo.getByRole("link", { name: PHOTO.name }).getAttribute("href");
    const opened = await page.request.get(href ?? "");
    expect(opened.status()).toBe(200);
    expect(opened.headers()["content-type"]).toBe("image/jpeg");
    expect(opened.headers()["content-disposition"]).toContain("inline;");

    // Through the button a person presses, so that a button left disabled fails here
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Додати файли" }).click();
    await (await chooser).setFiles([ACT]);
    await expect(page.getByText("Додано файлів: 1")).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(ACT.name) })).toBeVisible();
    // A page is no photo, whatever its name says
    await page
      .locator('input[type="file"]')
      .setInputFiles([{ name: "фото.jpg", mimeType: "image/jpeg", buffer: Buffer.from("<html></html>") }]);
    await expect(
      page.getByText(
        "Не додано жодного файлу: фото.jpg: Завантажте фото, PDF або таблицю Excel .xlsx без макросів, до 20 МБ",
      ),
    ).toBeVisible();

    await rowAction(page, ACT.name, "Прибрати");
    const dialog = page.getByRole("dialog", { name: `Прибрати файл «${ACT.name}»?` });
    await dialog.getByRole("button", { name: "Прибрати" }).click();
    await expect(page.getByText("Файл прибрано")).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(ACT.name) })).toHaveCount(0);

    await page.getByRole("tab", { name: "Журнал дій" }).click();
    await expect(page.getByText("Файл об'єкта прибрано")).toBeVisible();
    await expect(page.getByText("Завантаження файлу об'єкта").first()).toBeVisible();
  });

  test("a form says a tracker is taken, with a way to its object", async ({ page }) => {
    await page.goto("/objects");
    await page.getByRole("button", { name: "Новий об'єкт" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("IMEI").fill(IMEI);
    await expect(form.getByText(`Уже встановлено: ${OBJECT}`)).toBeVisible();
    await expect(form.getByRole("link", { name: "Відкрити об'єкт" })).toBeVisible();
    await leaveForm(page);
  });

  test("an object is found by the last digits of its IMEI, and so is its client", async ({ page }) => {
    await page.goto("/objects");
    await page.getByLabel("Пошук", { exact: true }).fill(IMEI.slice(-6));
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();
    await page.getByLabel("Пошук", { exact: true }).fill("000000");
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toHaveCount(0);

    await page.goto("/subscribers");
    await page.getByLabel("Пошук", { exact: true }).fill(IMEI.slice(-6));
    await expect(page.getByRole("row", { name: new RegExp(CLIENT) })).toBeVisible();
    await page.getByLabel("Пошук", { exact: true }).fill(ICCID);
    await expect(page.getByRole("row", { name: new RegExp(CLIENT) })).toBeVisible();
  });

  test("an object is suspended and comes back, goes under repair and back, and a disconnect asks why", async ({
    page,
  }) => {
    await openObject(page, OBJECT);
    // О3 (D93): a tracker goes to be fixed and the object comes back to work; before the pause, so the object works
    // from 2 days ago, as the next test counts on
    await changeStatus(page, "На ремонті", addDays(TODAY, -5));
    await changeStatus(page, "Активний", addDays(TODAY, -4));
    await changeStatus(page, "Призупинений", addDays(TODAY, -3));
    await changeStatus(page, "Активний", addDays(TODAY, -2));

    await page.getByRole("tab", { name: "Історія" }).click();
    await expect(page.getByRole("row", { name: /Призупинений/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /На ремонті/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Активний/ })).toHaveCount(3);
  });

  test("every object of a client goes on pause at once and comes back (К11)", async ({ page }) => {
    await page.goto("/subscribers");
    await page.getByLabel("Пошук", { exact: true }).fill(CLIENT);
    await page.getByRole("row", { name: new RegExp(CLIENT) }).click();
    await cardChange(page, CLIENT, "Призупинити об'єкти");
    const form = page.getByRole("dialog");
    await expect(form).toContainText("Активні об'єкти клієнта (1) стануть призупиненими");
    await expect(formLabels(form)).toHaveText(["Призупинений з", "Примітка"]);
    // The object came back to work 2 days ago: a day before that is refused under the field, with the object named
    await typeDate(page, "Призупинений з", shownDate(addDays(TODAY, -3)));
    await pressInForm(page, "Призупинити");
    await expect(
      form.getByText(`Об'єкт «${OBJECT}» має поточний статус з ${shownDate(addDays(TODAY, -2))}`),
    ).toBeVisible();
    await typeDate(page, "Призупинений з", shownDate(addDays(TODAY, -1)));
    await save(page, "Призупинити");
    await expect(page.getByText("Призупинено об'єктів: 1")).toBeVisible();
    await expect(page.getByRole("main")).toContainText("активні: 0, призупинені: 1");

    // Nothing active is left to pause, and the way back stands in its place
    await page.getByRole("button", { name: `Змінити: ${CLIENT}`, exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "Призупинити об'єкти" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Активувати об'єкти", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "Ті, що клієнт не подовжує, відключіть потім у картці об'єкта",
    );
    await save(page, "Активувати");
    await expect(page.getByText("Активовано об'єктів: 1")).toBeVisible();
    await expect(page.getByRole("main")).toContainText("активні: 1, призупинені: 0");

    await openObject(page, OBJECT);
    await page.getByRole("tab", { name: "Історія" }).click();
    await expect(page.getByRole("row", { name: /Призупинений/ })).toHaveCount(2);
  });

  // D96, Д6: within its program an object moves to another server from its card, its tariff the same
  test("an object moves to another server of its program, with no date", async ({ page }) => {
    await openObject(page, OBJECT);
    await cardChange(page, OBJECT, "Сервер");
    await expect(shownChoice(page, "Сервер")).toHaveText(SERVER);
    await pick(page, "Сервер", SECOND_SERVER);
    await save(page);
    await expect(page.getByRole("main")).toContainText(SECOND_SERVER);
    await expect(page.getByRole("main")).toContainText("(тариф клієнта)");
    // Opened again with the list at hand, the form keeps the server the object stands on
    await cardChange(page, OBJECT, "Сервер");
    await expect(shownChoice(page, "Сервер")).toHaveText(SECOND_SERVER);
    await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("tab", { name: "Журнал дій" }).click();
    await expect(page.getByRole("row", { name: /Зміна об'єкта.*Сервер/ })).toBeVisible();
  });

  test("an object goes on a tariff of its own, and the card keeps the version", async ({ page }) => {
    await openObject(page, OBJECT);
    await expect(page.getByRole("main")).toContainText("(тариф клієнта)");
    await cardChange(page, OBJECT, "Тариф");
    await page.getByRole("dialog").getByText("Свій тариф", { exact: true }).click();
    // A tariff of another program takes the object to a server of it (D96, Д6)
    await pick(page, "Програма", OTHER_PROGRAM);
    await expect(
      page.getByRole("dialog").getByText("об'єкт перейде на сервер цієї програми", { exact: false }),
    ).toBeVisible();
    await pick(page, "Програма", PROGRAM);
    await expect(page.getByRole("dialog").getByRole("combobox", { name: "Сервер" })).toHaveCount(0);
    await pick(page, "Тариф", OTHER_TARIFF);
    await typeDate(page, "Діє з", shownDate(firstOfNextMonth(TODAY)));
    await save(page);
    await expect(page.getByRole("main")).toContainText("Наступний тариф");
    // Found on staging 28.11.2026: the planned own tariff had no period and no price, and the form opened on the client's
    await expect(page.getByRole("main")).toContainText(
      new RegExp(`Тариф 1 \\(свій\\), (місяць|рік), .+ грн з ${shownDate(firstOfNextMonth(TODAY))}`),
    );
    await cardChange(page, OBJECT, "Тариф");
    await expect(page.getByRole("dialog").getByRole("radio", { name: "Свій тариф" })).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("tab", { name: "Історія" }).click();
    await expect(
      page.getByRole("row", { name: new RegExp(`Тариф 1.*${shownDate(firstOfNextMonth(TODAY))}`) }),
    ).toBeVisible();

    await page.goto("/objects");
    const row = page.getByRole("row", { name: new RegExp(OBJECT) });
    await expect(row).toContainText("Тариф 1 (свій)");
    await expect(row).toContainText(`з ${shownDate(firstOfNextMonth(TODAY))}`);
  });

  test("a new tracker takes over the SIM, and the old one stays in the history", async ({ page }) => {
    await openObject(page, OBJECT);
    await cardChange(page, OBJECT, "Заміна трекера");
    const form = page.getByRole("dialog");
    await form.getByLabel("IMEI").fill(NEW_IMEI);
    await pick(page, "Модель", MODEL);
    await typeDate(page, "Дата встановлення", shownDate(addDays(TODAY, -1)));
    await pick(page, "Підрядник", CONTRACTOR);
    await save(page);
    await expect(page.getByRole("main")).toContainText(NEW_IMEI);
    await expect(page.getByRole("main")).toContainText(ICCID);

    await page.getByRole("tab", { name: "Історія" }).click();
    await expect(page.getByRole("row", { name: new RegExp(IMEI) }).first()).toContainText(
      shownDate(addDays(TODAY, -1)),
    );
    await expect(page.getByRole("row", { name: new RegExp(NEW_IMEI) }).first()).toBeVisible();

    await page.goto("/equipment");
    await expect(page.getByRole("row", { name: new RegExp(IMEI) })).toContainText("На складі");
    await page.getByRole("button", { name: IMEI, exact: true }).click();
    const card = page.getByRole("dialog");
    await expect(card.getByRole("row", { name: new RegExp(OBJECT) })).toContainText(shownDate(WEEK_AGO));
    await page.keyboard.press("Escape");
  });

  // О7 (D96): a model put down wrong is put right without leaving the card of the object
  test("the model of a tracker is put right from the card of its object", async ({ page }) => {
    await openObject(page, OBJECT);
    await page.getByRole("button", { name: `Змінити: ${OBJECT}`, exact: true }).click();
    // The items are nouns, so the menu itself carries the word of its button
    await expect(page.getByRole("menu", { name: `Змінити: ${OBJECT}` })).toBeVisible();
    await page.getByRole("menuitem", { name: "Дані трекера", exact: true }).click();
    const form = page.getByRole("dialog", { name: `Змінити трекер ${NEW_IMEI}` });
    await expect(form.getByLabel("IMEI")).toHaveValue(NEW_IMEI);
    await pick(page, "Модель", SECOND_MODEL);
    await save(page);

    const model = page.locator(".fact-row").filter({ has: page.getByText("Модель", { exact: true }) });
    await expect(model).toContainText(SECOND_MODEL);
    await page.getByRole("tab", { name: "Історія" }).click();
    await expect(page.getByRole("row", { name: new RegExp(NEW_IMEI) }).first()).toContainText(SECOND_MODEL);

    // Opened again, the form takes the record as saved: an old version would be refused
    await cardChange(page, OBJECT, "Дані трекера");
    await expect(form).toContainText(SECOND_MODEL);
    await pick(page, "Модель", MODEL);
    await save(page);
    await expect(page.getByRole("row", { name: new RegExp(NEW_IMEI) }).first()).toContainText(MODEL);
  });

  test("a SIM and a sensor change on the tab of the equipment", async ({ page }) => {
    await openObject(page, OBJECT);
    await page.getByRole("button", { name: "Замінити SIM" }).click();
    await page.getByRole("dialog").getByLabel("ICCID або SN").fill(NEW_ICCID);
    await save(page);
    await expect(page.getByRole("main")).toContainText(NEW_ICCID);

    await page.getByRole("button", { name: "Додати датчик" }).click();
    await page.getByRole("dialog").getByLabel("Серійний номер").fill(SENSOR);
    await save(page);
    await expect(page.getByRole("row", { name: new RegExp(SENSOR) })).toBeVisible();
    await rowAction(page, `Датчик ${SENSOR}`, "Зняти");
    await save(page, "Зняти");
    await expect(page.getByRole("row", { name: new RegExp(SENSOR) })).toHaveCount(0);
  });

  test("a client with a working object does not go to the archive, and a payer stays", async ({ page }) => {
    await page.goto("/subscribers");
    await page.getByLabel("Пошук", { exact: true }).fill(CLIENT);
    await page.getByRole("row", { name: new RegExp(CLIENT) }).click();
    await cardAction(page, CLIENT, "Архівувати");
    await page.getByRole("dialog").getByRole("button", { name: "Архівувати" }).click();
    await expect(page.getByText(/об'єкт/).first()).toBeVisible();
  });

  test("a disconnected object leaves for the archive and frees what stood on it", async ({ page }) => {
    await openObject(page, OBJECT);
    await changeStatus(page, "Відключений", TODAY, REASON);
    await expect(page.getByRole("main")).toContainText(REASON);
    await cardAction(page, OBJECT, "Архівувати");
    await page.getByRole("dialog").getByRole("button", { name: "Архівувати" }).click();
    await expect(page.getByRole("main")).toContainText("В архіві");

    await page.goto("/equipment");
    await expect(page.getByRole("row", { name: new RegExp(NEW_IMEI) })).toContainText("На складі");

    await page.goto("/archive");
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();
    await page.goto("/objects?archived=true");
    await page.getByRole("row", { name: new RegExp(OBJECT) }).click();
    // An archived object has nothing to change, only «Ще» with «Відновити»
    await expect(page.getByRole("button", { name: `Змінити: ${OBJECT}`, exact: true })).toHaveCount(0);
    await cardAction(page, OBJECT, "Відновити");
    await page.getByRole("dialog").getByRole("button", { name: "Відновити" }).click();
    await expect(page.getByRole("button", { name: "Встановити трекер" })).toBeVisible();
    // Back from the archive without a tracker: no status to change and no tracker to put right (D71)
    await expect(page.getByRole("button", { name: `Змінити: ${OBJECT}`, exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: "Встановити трекер" }).click();
    const form = page.getByRole("dialog");
    await form.getByLabel("IMEI").fill(SPARE_IMEI);
    await pick(page, "Модель", MODEL);
    await form.getByLabel("ICCID або SN").fill(ICCID);
    await save(page);
    await changeStatus(page, "Активний", TODAY);
    await expect(page.getByRole("main")).toContainText(SPARE_IMEI);
  });

  test("a second object of the same day is typed without starting over, with the SN of its SIM, and goes by its IMEI", async ({
    page,
  }) => {
    await page.goto("/objects");
    await page.getByRole("button", { name: "Новий об'єкт" }).click();
    const form = page.getByRole("dialog");
    await expect(formLabels(form)).toHaveText(NEW_OBJECT_LABELS);
    await form.getByRole("combobox", { name: "Клієнт" }).click();
    await form.getByRole("combobox", { name: "Клієнт" }).fill(CLIENT);
    await page.getByRole("option", { name: new RegExp(CLIENT) }).click();
    // О4 (D96): an IMEI typed as the number of the SIM is refused
    await fillNewObject(page, { name: null, imei: SECOND_IMEI, iccid: SECOND_IMEI, hasExtraDates: false });
    // О2: a new tracker wants its model, a new SIM its operator and plan
    await pressInForm(page, "Створити й додати ще");
    for (const text of ["Оберіть модель трекера", SIM_NUMBER_TEXT, "Оберіть оператора", "Оберіть тариф оператора"]) {
      await expect(form.getByText(text, { exact: true })).toBeVisible();
    }
    // and the SN of the client's register taken
    await form.getByLabel("ICCID або SN").fill(SIM_SN);
    await expect(form.getByText(SIM_NUMBER_TEXT, { exact: true })).toHaveCount(0);
    await pick(page, "Модель", MODEL);
    await pick(page, OPERATOR_FIELD, OPERATOR);
    await pick(page, "Тариф оператора", PLAN);
    await pressInForm(page, "Створити й додати ще");
    await expect(page.getByText("Об'єкт створено")).toBeVisible();
    await expect(form.getByLabel("Назва")).toHaveValue("");
    await expect(form.getByLabel("IMEI")).toHaveValue("");
    await expect(form).toContainText(CLIENT);
    await expect(form).toContainText(CONTRACTOR);
    await form.getByRole("button", { name: "Скасувати" }).click();
    // Found by the SN as by an ICCID
    await page.getByLabel("Пошук", { exact: true }).fill(SIM_SN);
    await page.getByRole("row", { name: new RegExp(SECOND_IMEI) }).click();
    await expect(page.getByRole("heading", { name: SECOND_IMEI, exact: true })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(SIM_SN);
    // D96: both dates left out, the object is connected on the day of its status
    const connected = page.locator(".fact-row").filter({ has: page.getByText("Дата підключення", { exact: true }) });
    await expect(connected).toContainText(shownDate(MONTH_AGO));
    await cardAction(page, SECOND_IMEI, "Видалити");
    await page.getByRole("dialog").getByRole("button", { name: "Видалити" }).click();
    await expect(page.getByRole("heading", { name: "Об'єкти" })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(SECOND_IMEI) })).toHaveCount(0);
  });

  // О6 (D96): a SIM of the client's own is a number at most, never a record of the register of SIMs
  test("an object takes the client's own SIM by its number alone, is found by it and gets one of ours in its place", async ({
    page,
  }) => {
    await page.goto("/objects");
    await page.getByRole("button", { name: "Новий об'єкт" }).click();
    const form = page.getByRole("dialog");
    await form.getByRole("combobox", { name: "Клієнт" }).click();
    await form.getByRole("combobox", { name: "Клієнт" }).fill(CLIENT);
    await page.getByRole("option", { name: new RegExp(CLIENT) }).click();
    await form.getByText("SIM клієнта", { exact: true }).click();
    await expect(formLabels(form)).toHaveText(CLIENT_SIM_LABELS);
    await pick(page, "Модель", MODEL);
    await form.getByLabel("IMEI").fill(CLIENT_SIM_IMEI);
    await form.getByLabel("Номер").fill(CLIENT_SIM_PHONE);
    await typeDate(page, "Активний з", shownDate(MONTH_AGO));
    await pick(page, "Сервер", SERVER);
    await pressInForm(page, "Створити");
    await expect(page.getByRole("heading", { name: CLIENT_SIM_IMEI, exact: true })).toBeVisible();
    await expect(page.getByRole("main")).toContainText("SIM клієнта");
    await expect(page.getByRole("main").getByRole("link", { name: CLIENT_SIM_PHONE_SHOWN })).toBeVisible();

    await page.goto("/objects");
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toBeVisible();
    await page.getByLabel("Пошук", { exact: true }).fill(CLIENT_SIM_PHONE.slice(-7));
    // The search, not the fresh row on top: the other object leaves the list
    await expect(page.getByRole("row", { name: new RegExp(OBJECT) })).toHaveCount(0);
    await page.getByRole("row", { name: new RegExp(CLIENT_SIM_IMEI) }).click();
    await page.getByRole("button", { name: "Замінити SIM" }).click();
    await expect(page.getByRole("dialog").getByRole("radio", { name: "Наша SIM-картка" })).toBeChecked();
    await page.getByRole("dialog").getByLabel("ICCID або SN").fill(OUR_ICCID);
    await save(page);
    await expect(page.getByRole("main")).toContainText(OUR_ICCID);
    await expect(page.getByRole("main")).not.toContainText("SIM клієнта");
    await cardAction(page, CLIENT_SIM_IMEI, "Видалити");
    await page.getByRole("dialog").getByRole("button", { name: "Видалити" }).click();
    await expect(page.getByRole("heading", { name: "Об'єкти" })).toBeVisible();
  });

  for (const [device, size] of [
    ["phone", PHONE],
    ["tablet", TABLET],
  ] as const) {
    test(`the objects and the equipment fit a ${device} without sideways scroll`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/objects");
      await expect(page.getByRole("cell").first()).toBeVisible();
      await expectNoSidewaysScroll(page);

      await page.getByRole("button", { name: "Новий об'єкт" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expectNoSidewaysScroll(page);
      await page.getByRole("dialog").getByRole("button", { name: "Скасувати" }).click();

      await page.getByRole("row", { name: new RegExp(OBJECT) }).click();
      await expect(pageTabs(page, "Обладнання")).toBeVisible();
      for (const tab of ["Обладнання", "Послуги", "Файли", "Історія", "Журнал дій"]) {
        await openPageTab(page, tab);
        await expectNoSidewaysScroll(page);
      }

      await page.goto("/equipment");
      await expect(page.getByRole("cell").first()).toBeVisible();
      for (const tab of ["Трекери", "SIM-картки", "Датчики"]) {
        await openPageTab(page, tab);
        await expectNoSidewaysScroll(page);
      }
    });
  }
});
