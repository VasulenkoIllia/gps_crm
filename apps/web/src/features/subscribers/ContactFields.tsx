import {
  CHANNELS_REQUIRED,
  CONTACT_CHANNELS,
  channelRequirementText,
  contactEmailSchema,
  contactNameSchema,
  optionalCrmUrlSchema,
  phoneSchema,
  positionSchema,
  secondPhoneSchema,
  telegramChatIdSchema,
  viberChatIdSchema,
  type Contact,
  type ContactChannel,
} from "@gps_crm/shared";
import { Checkbox, Form, Input } from "antd";
import type { RuleRender } from "antd/es/form";
import { zodRule } from "../../ui";

const CHANNEL_OPTIONS = Object.entries(CONTACT_CHANNELS).map(([value, label]) => ({ value, label }));

type ContactInitial = Partial<
  Pick<
    Contact,
    "fullName" | "position" | "phone" | "phone2" | "email" | "telegramChatId" | "viberChatId" | "channels" | "crmUrl"
  >
>;

interface ContactFieldsProps {
  // Under `contact` in the form of a new client, at the top of a form of a contact
  prefix?: string[];
  initial?: ContactInitial;
  // A form of a contact asks for a second phone, the first person of a new client goes without one
  hasSecondPhone?: boolean;
}

// A rule that reads the form, because it runs on a change of the channels, before the render that would hand it new ones
function needsValueFor(channel: ContactChannel, channelsField: string[]): RuleRender {
  return ({ getFieldValue }) => ({
    validator: (_, value: unknown) => {
      const chosen = (getFieldValue(channelsField) as ContactChannel[] | undefined) ?? [];
      if (!chosen.includes(channel) || value) return Promise.resolve();
      return Promise.reject(new Error(channelRequirementText(channel)));
    },
  });
}

const CHANNEL_FIELDS = {
  email: { name: "email", channel: "email", label: "Email", schema: contactEmailSchema, type: "email" },
  telegram: {
    name: "telegramChatId",
    channel: "telegram",
    label: "Telegram Chat ID",
    schema: telegramChatIdSchema,
    type: "text",
  },
  viber: { name: "viberChatId", channel: "viber", label: "Viber Chat ID", schema: viberChatIdSchema, type: "text" },
} as const;

interface ChannelValueProps {
  field: (typeof CHANNEL_FIELDS)[ContactChannel];
  prefix: string[];
  initial?: ContactInitial;
  channels: ContactChannel[];
}

// П4: required at once for every chosen channel
function ChannelValueField({ field, prefix, initial, channels }: ChannelValueProps) {
  const channelsField = [...prefix, "channels"];
  return (
    <Form.Item
      label={field.label}
      name={[...prefix, field.name]}
      initialValue={initial?.[field.name] ?? undefined}
      required={channels.includes(field.channel)}
      dependencies={[channelsField]}
      validateFirst
      rules={[needsValueFor(field.channel, channelsField), zodRule(field.schema.optional())]}
    >
      <Input type={field.type} autoComplete="off" />
    </Form.Item>
  );
}

// К10 (D93): the order the client asked for, the same in a new client and in a form of a contact
export function ContactFields({ prefix = [], initial, hasSecondPhone = false }: ContactFieldsProps) {
  // The first render has no watched value yet: the saved channels keep the marks of their identifiers from the start
  const channels = (Form.useWatch([...prefix, "channels"]) as ContactChannel[] | undefined) ?? initial?.channels ?? [];
  const channelProps = { prefix, initial, channels };
  return (
    <>
      <Form.Item
        label="ПІБ"
        name={[...prefix, "fullName"]}
        required
        initialValue={initial?.fullName}
        rules={[zodRule(contactNameSchema)]}
      >
        <Input autoComplete="off" />
      </Form.Item>
      <Form.Item
        label="Телефон"
        name={[...prefix, "phone"]}
        required
        initialValue={initial?.phone}
        rules={[zodRule(phoneSchema)]}
      >
        <Input inputMode="tel" autoComplete="off" placeholder="+380 XX XXX XX XX" />
      </Form.Item>
      {hasSecondPhone && (
        <Form.Item
          label="Додатковий телефон"
          name={[...prefix, "phone2"]}
          initialValue={initial?.phone2 ?? undefined}
          rules={[zodRule(secondPhoneSchema.optional())]}
        >
          <Input inputMode="tel" autoComplete="off" />
        </Form.Item>
      )}
      <ChannelValueField field={CHANNEL_FIELDS.email} {...channelProps} />
      <Form.Item
        label="Посада"
        name={[...prefix, "position"]}
        initialValue={initial?.position ?? undefined}
        rules={[zodRule(positionSchema.optional())]}
      >
        <Input autoComplete="off" />
      </Form.Item>
      <Form.Item
        label="Посилання на CRM"
        name={[...prefix, "crmUrl"]}
        initialValue={initial?.crmUrl ?? undefined}
        rules={[zodRule(optionalCrmUrlSchema.optional())]}
      >
        <Input autoComplete="off" placeholder="https://" />
      </Form.Item>
      {/* D93, К10: several channels at once, each wants its own identifier */}
      <Form.Item
        label="Канали повідомлень"
        name={[...prefix, "channels"]}
        required
        extra="Можна вибрати кілька"
        initialValue={initial?.channels ?? []}
        rules={[{ type: "array", required: true, message: CHANNELS_REQUIRED }]}
      >
        {/* A group of boxes is no form control, so its label does not name it */}
        <Checkbox.Group options={CHANNEL_OPTIONS} aria-label="Канали повідомлень" className="channel-boxes" />
      </Form.Item>
      <ChannelValueField field={CHANNEL_FIELDS.telegram} {...channelProps} />
      <ChannelValueField field={CHANNEL_FIELDS.viber} {...channelProps} />
    </>
  );
}
