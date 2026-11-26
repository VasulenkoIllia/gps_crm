import { z } from "zod";
import { emailSchema } from "./auth.ts";
import { phoneSchema } from "./phone.ts";
import { emptyToNull, noteTextSchema, pageOf, versionField } from "./references.ts";

const NAME_MAX_LENGTH = 200;
const POSITION_MAX_LENGTH = 200;
const CHAT_ID_MAX_LENGTH = 100;
const URL_MAX_LENGTH = 500;
const LONG_VALUE = "Занадто довге значення";
const NAME_REQUIRED = "Вкажіть ПІБ";

export const CONTACT_CHANNELS = { telegram: "Telegram", viber: "Viber", email: "Email" } as const;
export type ContactChannel = keyof typeof CONTACT_CHANNELS;
const CONTACT_CHANNEL_KEYS = Object.keys(CONTACT_CHANNELS) as ContactChannel[];

export const CONTACT_STATUS_META = {
  active: { label: "Активна", tone: "good" },
  inactive: { label: "Неактивна", tone: "neutral" },
} as const;

export const CRM_URL_TEXT = "Вставте повне посилання з CRM, наприклад https://…";

const crmUrlSchema = z
  .string({ error: CRM_URL_TEXT })
  .trim()
  .max(URL_MAX_LENGTH, LONG_VALUE)
  .regex(/^https?:\/\/\S+$/, CRM_URL_TEXT);

// A form holds "" for a field it left alone, and "" is no email, no phone and no chat id
export const blankToNull = (value: unknown) => (value === "" ? null : value);
// For a text a field may leave out: spaces alone say nothing either
export const spacesToNull = (value: unknown) => (typeof value === "string" && !value.trim() ? null : value);

// К10 (D93): a client and a contact may go without a link to the CRM
export const optionalCrmUrlSchema = z.preprocess(spacesToNull, crmUrlSchema.nullable());

export const contactNameSchema = z
  .string({ error: NAME_REQUIRED })
  .trim()
  .min(1, NAME_REQUIRED)
  .max(NAME_MAX_LENGTH, LONG_VALUE);

export const positionSchema = z.string().trim().max(POSITION_MAX_LENGTH, LONG_VALUE);
export const contactEmailSchema = z.preprocess(blankToNull, emailSchema.nullable());
export const secondPhoneSchema = z.preprocess(blankToNull, phoneSchema.nullable());
// A chat as the CRM gives it, a number or a Bitrix24 open line code such as `imol|telegrambot|...` with Latin
// letters; spaces alone are no chat either
const chatIdSchema = z.preprocess(
  blankToNull,
  z.string().trim().max(CHAT_ID_MAX_LENGTH, LONG_VALUE).nullable().transform(emptyToNull),
);
export const telegramChatIdSchema = chatIdSchema;
export const viberChatIdSchema = chatIdSchema;
export const CHANNELS_REQUIRED = "Оберіть хоча б один канал повідомлень";
// D93, К10 (owner, 26.11.2026): several channels at once, all equal; kept in the order of CONTACT_CHANNELS, once each
const channelsSchema = z
  .array(z.enum(CONTACT_CHANNEL_KEYS, { error: CHANNELS_REQUIRED }), { error: CHANNELS_REQUIRED })
  .min(1, CHANNELS_REQUIRED)
  .transform((chosen) => CONTACT_CHANNEL_KEYS.filter((key) => chosen.includes(key)));

export function channelsText(channels: ContactChannel[]): string {
  return channels.map((channel) => CONTACT_CHANNELS[channel]).join(", ");
}

interface ChannelFields {
  channels: ContactChannel[];
  email?: string | null;
  telegramChatId?: string | null;
  viberChatId?: string | null;
}

const REQUIRED_BY_CHANNEL: Record<ContactChannel, { field: keyof ChannelFields; message: string }> = {
  telegram: { field: "telegramChatId", message: "Для каналу Telegram потрібен Chat ID з CRM" },
  viber: { field: "viberChatId", message: "Для каналу Viber потрібен Chat ID з CRM" },
  email: { field: "email", message: "Для каналу Email вкажіть адресу" },
};

// П4: the text of what a chosen channel cannot go without
export function channelRequirementText(channel: ContactChannel): string {
  return REQUIRED_BY_CHANNEL[channel].message;
}

// П4: every chosen channel wants its own identifier
function channelProblems(contact: ChannelFields): { field: string; message: string }[] {
  return contact.channels.map((channel) => REQUIRED_BY_CHANNEL[channel]).filter(({ field }) => !contact[field]);
}

const refineChannel = (contact: ChannelFields, context: z.RefinementCtx) => {
  for (const { field, message } of channelProblems(contact))
    context.addIssue({ code: "custom", path: [field], message });
};

const channelFields = {
  channels: channelsSchema,
  email: contactEmailSchema.optional(),
  telegramChatId: telegramChatIdSchema.optional(),
  viberChatId: viberChatIdSchema.optional(),
};

// What the form of a new client asks about the first person (subscribers.md §5)
export const firstContactSchema = z
  .strictObject({
    fullName: contactNameSchema,
    position: positionSchema.nullish().transform(emptyToNull),
    phone: phoneSchema,
    // Left out, the first person takes the link of the client (subscribers.md §5)
    crmUrl: optionalCrmUrlSchema.optional(),
    ...channelFields,
  })
  .superRefine(refineChannel);
export type FirstContact = z.infer<typeof firstContactSchema>;

const contactFieldsInput = {
  fullName: contactNameSchema,
  position: positionSchema.nullish().transform(emptyToNull),
  phone: phoneSchema,
  phone2: secondPhoneSchema.optional(),
  crmUrl: optionalCrmUrlSchema.optional(),
  isPrimary: z.boolean().default(false),
  billingNotify: z.boolean().default(true),
  techNotify: z.boolean().default(true),
  isActive: z.boolean().default(true),
  note: noteTextSchema.nullish().transform(emptyToNull),
  ...channelFields,
};

export const contactCreateSchema = z.strictObject(contactFieldsInput).superRefine(refineChannel);
export type ContactCreate = z.infer<typeof contactCreateSchema>;

// A change carries the whole record (D59): a field left out is refused, a default would erase what it held
export const contactUpdateSchema = z
  .strictObject({
    fullName: contactNameSchema,
    position: positionSchema.nullable().transform(emptyToNull),
    phone: phoneSchema,
    phone2: secondPhoneSchema,
    crmUrl: optionalCrmUrlSchema,
    isPrimary: z.boolean(),
    billingNotify: z.boolean(),
    techNotify: z.boolean(),
    isActive: z.boolean(),
    note: noteTextSchema.nullable().transform(emptyToNull),
    channels: channelsSchema,
    email: contactEmailSchema,
    telegramChatId: telegramChatIdSchema,
    viberChatId: viberChatIdSchema,
    ...versionField,
  })
  .superRefine(refineChannel);
export type ContactUpdate = z.infer<typeof contactUpdateSchema>;

const contactSchema = z.strictObject({
  id: z.string(),
  version: z.number(),
  subscriberId: z.string(),
  fullName: z.string(),
  position: z.string().nullable(),
  phone: z.string(),
  phone2: z.string().nullable(),
  email: z.string().nullable(),
  telegramChatId: z.string().nullable(),
  viberChatId: z.string().nullable(),
  // Empty only after the transfer of data (D36): the form asks for one at least
  channels: z.array(z.enum(CONTACT_CHANNEL_KEYS)),
  crmUrl: z.string().nullable(),
  isPrimary: z.boolean(),
  billingNotify: z.boolean(),
  techNotify: z.boolean(),
  isActive: z.boolean(),
  note: z.string().nullable(),
  isArchived: z.boolean(),
});
export type Contact = z.infer<typeof contactSchema>;

export const contactListSchema = pageOf(contactSchema);
export type ContactList = z.infer<typeof contactListSchema>;
