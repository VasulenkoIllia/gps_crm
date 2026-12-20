import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { base32Decode, hotp, stepAt } from "../apps/api/src/modules/two-factor/totp.ts";

export const ADMIN_EMAIL = "admin@example.test";
export const PASSWORD = "довгий пароль для наскрізного тесту";
// A signed-in administrator for the specs after auth.spec.ts: 2FA codes stay with the Authenticator of that file
export const ADMIN_SESSION_FILE = ".tmp/e2e-admin-session.json";
export const PHONE = { width: 390, height: 844 };
export const TABLET = { width: 768, height: 1024 };

const STEP_MS = 30_000;
const POLL_MS = 500;
const MAIL_TIMEOUT_MS = 15_000;

const adminPassword = (): string => {
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!password) throw new Error("E2E_ADMIN_PASSWORD is not set");
  return password;
};

const mailpitUrl = (): string => {
  const url = process.env.E2E_MAILPIT_URL;
  if (!url) throw new Error("E2E_MAILPIT_URL is not set");
  return url;
};

// Stands for the phone: a code is spent once, so it moves to the next step the server still takes, or waits for one
export class Authenticator {
  private readonly key: Buffer;
  private lastStep = 0;

  constructor(secret: string) {
    this.key = base32Decode(secret);
  }

  async nextCode(): Promise<string> {
    const now = Date.now();
    const step = Math.max(stepAt(now) - 1, this.lastStep + 1);
    const earliest = (step - 1) * STEP_MS;
    if (earliest > now) await new Promise((resolve) => setTimeout(resolve, earliest - now));
    this.lastStep = step;
    return hotp(this.key, step);
  }
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

export async function fillLogin(page: Page, email: string, password: string): Promise<void> {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Увійти" }).click();
}

export async function loginAsNewAdmin(page: Page, baseUrl: string): Promise<void> {
  await page.goto(`${baseUrl}/login`);
  await fillLogin(page, ADMIN_EMAIL, adminPassword());
}

export async function loginAsAdmin(page: Page, phone: Authenticator, baseUrl = ""): Promise<void> {
  await page.goto(`${baseUrl}/login`);
  await fillLogin(page, ADMIN_EMAIL, adminPassword());
  await enterCode(page, await phone.nextCode());
  await expect(page.getByRole("button", { name: "Меню користувача" })).toBeVisible();
}

export async function enterCode(page: Page, code: string): Promise<void> {
  await page.getByLabel("Код").fill(code);
  await page.getByRole("button", { name: "Підтвердити" }).click();
}

// From the QR page to the app. The secret comes from the screen, the way a person types it into a phone.
export async function finishSetup(page: Page): Promise<{ phone: Authenticator; recoveryCodes: string[] }> {
  await expect(page.getByRole("heading", { name: "Двофакторний вхід" })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR-код для застосунку" })).toBeVisible();
  const secret = (await page.locator(".manual-secret").textContent()) ?? "";
  const phone = new Authenticator(secret);
  await page.getByLabel("Код із застосунку").fill(await phone.nextCode());
  await page.getByRole("button", { name: "Увімкнути" }).click();

  await expect(page.getByRole("heading", { name: "Коди відновлення" })).toBeVisible();
  const recoveryCodes = await page
    .getByRole("list", { name: "Коди відновлення" })
    .getByRole("listitem")
    .allTextContents();
  await page.getByLabel("Коди збережено").check();
  await page.getByRole("button", { name: "Перейти до роботи" }).click();
  await expect(page.getByRole("button", { name: "Меню користувача" })).toBeVisible();
  return { phone, recoveryCodes };
}

export async function inviteUser(page: Page, baseUrl: string, fullName: string, email: string): Promise<void> {
  await page.goto(`${baseUrl}/users`);
  await page.getByRole("button", { name: "Запросити" }).click();
  await page.getByLabel("ПІБ").fill(fullName);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Менеджер").check();
  await page.getByRole("dialog").getByRole("button", { name: "Запросити" }).click();
}

export async function acceptInvitation(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Повторіть пароль").fill(PASSWORD);
  await page.getByRole("button", { name: "Створити пароль" }).click();
}

interface MailSummary {
  ID: string;
  To: { Address: string }[];
}

export async function waitForLink(to: string): Promise<string> {
  const deadline = Date.now() + MAIL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const search = await fetch(`${mailpitUrl()}/api/v1/messages`);
    const { messages } = (await search.json()) as { messages: MailSummary[] };
    const letter = messages.find((message) => message.To.some(({ Address }) => Address === to));
    if (letter) {
      const body = await fetch(`${mailpitUrl()}/api/v1/message/${letter.ID}`);
      const { Text } = (await body.json()) as { Text: string };
      await fetch(`${mailpitUrl()}/api/v1/messages`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ IDs: [letter.ID] }),
      });
      const link = /https?:\/\/\S+#token=\S+/.exec(Text)?.[0];
      if (!link) throw new Error("the letter has no link");
      return link;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`no letter for ${to}`);
}

export async function newPerson(browser: Browser, baseUrl: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: baseUrl, locale: "uk-UA" });
  return context.newPage();
}

export async function pick(page: Page, label: string | RegExp, option: string | RegExp): Promise<void> {
  await page.getByRole("dialog").getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click();
}

export async function typeDate(page: Page, label: string, date: string): Promise<void> {
  const field = page.getByRole("dialog").getByLabel(label, { exact: true });
  await field.fill(date);
  await field.press("Tab");
}

export async function pressInForm(page: Page, button: string): Promise<void> {
  // Not exact: after a quick answer antd leaves the name of its spinner on the button, «loading Зберегти»
  await page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp(`${button}$`) })
    .click();
}

export async function save(page: Page, button = "Зберегти"): Promise<void> {
  await pressInForm(page, button);
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

// A tab on a wide screen, an item of the list «Вкладка» on a phone (PageTabs)
export function pageTabs(page: Page, name: string) {
  return page.getByRole("tab", { name }).or(page.getByRole("combobox", { name: "Вкладка" }));
}

export async function openPageTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole("tab", { name });
  await expect(pageTabs(page, name)).toBeVisible();
  if ((await tab.count()) > 0) {
    await tab.click();
    return;
  }
  await page.getByRole("combobox", { name: "Вкладка" }).click();
  // antd gives the role «option» only to the items next to the chosen one: the list as seen holds them all by title
  await page.locator(".ant-select-dropdown").getByTitle(name, { exact: true }).click();
}

export async function rowAction(page: Page, rowName: string, action: string): Promise<void> {
  await page.getByRole("button", { name: `Дії: ${rowName}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

// The head of a card (CardActions, D96 М1): every change under «Змінити»
export async function cardChange(page: Page, cardName: string, item: string): Promise<void> {
  await page.getByRole("button", { name: `Змінити: ${cardName}`, exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

// ...and the record itself under «Ще»: archive, restore, delete
export async function cardAction(page: Page, cardName: string, action: string): Promise<void> {
  await page.getByRole("button", { name: `Ще: ${cardName}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

export interface NewClient {
  name: string;
  program: string;
  tariff: RegExp;
  type?: string;
  taxId?: string;
  // К1 of D93: the ID of an old client, typed over the one of the series
  code?: string;
  phone?: string;
}

const PERSON = "Фізична особа (B2C)";
// К10 (D93): the order the client asked for, the client first, then its first person, then the payer
const NEW_CLIENT_LABELS = [
  "Програма",
  "ID",
  "Назва або ПІБ",
  "ЄДРПОУ / ІПН",
  "Тип клієнта",
  "Тариф",
  "Знижка",
  "Відстрочка оплати, днів",
  "Посилання на CRM",
  "Примітка",
  "ПІБ",
  "Телефон",
  "Email",
  "Посада",
  "Посилання на CRM",
  "Канали повідомлень",
  "Telegram Chat ID",
  "Viber Chat ID",
  "Спосіб оплати",
];
const IBAN_NOTE = "Реквізити отримають контакти з позначкою «Отримує повідомлення про оплату»";

// The labels of the fields of a form, top to bottom
export function formLabels(form: Locator): Locator {
  return form.locator(".ant-form-item-label > label");
}
const DEFAULT_PHONE = "+380501112233";
// What the CRM gives for a Telegram chat: a Bitrix24 open line code, Latin letters included
const TELEGRAM_CHAT = "imol|telegrambot|26|123456789|1001";

// From the list to the card of a new client, and back with the ID it was given
export async function createClient(page: Page, client: NewClient): Promise<string> {
  const type = client.type ?? PERSON;
  await page.goto("/subscribers");
  await page.getByRole("button", { name: "Новий клієнт" }).click();
  const form = page.getByRole("dialog");
  await expect(formLabels(form)).toHaveText(NEW_CLIENT_LABELS);
  await pick(page, "Тип клієнта", type);
  // The one who creates a client is its manager: the form does not ask. Checked once the form is there to look at
  await expect(form.getByLabel("Менеджер")).toHaveCount(0);
  await form.getByLabel("Назва або ПІБ").fill(client.name);
  if (client.taxId) await form.getByLabel("ЄДРПОУ / ІПН").fill(client.taxId);
  // The client's link, the first of two: its first person has one of its own below
  await form.getByLabel("Посилання на CRM").first().fill("https://crm.example.test/clients/1");
  await pick(page, "Програма", client.program);
  // К2, К10: the program and the type bring the next ID of their series, and a person may type another one
  const code = form.getByLabel("ID", { exact: true });
  await expect(code).toHaveValue(/^[A-Z]{0,3}\d{4,}$/);
  if (client.code) await code.fill(client.code);
  await pick(page, "Тариф", client.tariff);
  if (type === PERSON) await expect(form.getByLabel("ПІБ", { exact: true })).toHaveValue(client.name);
  else await form.getByLabel("ПІБ", { exact: true }).fill("Контактна Особа");
  await form.getByLabel("Телефон").fill(client.phone ?? DEFAULT_PHONE);
  await form.getByRole("checkbox", { name: "Telegram" }).check();
  await form.getByLabel("Telegram Chat ID").fill(TELEGRAM_CHAT);
  if (type === PERSON) {
    await pick(page, "Спосіб оплати", "IBAN-реквізити");
    // К10: IBAN asks for nothing more, the details go to the contacts of payment notices
    await expect(form.getByText(IBAN_NOTE)).toBeVisible();
    await expect(form.getByLabel("Куди надсилати реквізити: телефон або пошта")).toHaveCount(0);
  } else {
    await pick(page, "Спосіб оплати", "Рахунок");
    // К9: the first payer takes the client's name for a bill, and its terms are set on the payer later
    await expect(form.getByLabel("Повна назва юрособи")).toHaveCount(0);
    await expect(form.getByLabel("Умови оплати")).toHaveCount(0);
  }
  await pressInForm(page, "Створити");
  const created = page.getByText(/Клієнта створено, ID [A-Z]{0,3}\d+/);
  await expect(created).toBeVisible();
  await expect(page.getByRole("heading", { name: client.name, exact: true })).toBeVisible();
  return /[A-Z]{0,3}\d+$/.exec((await created.textContent()) ?? "")?.[0] ?? "";
}
