import { noteTextSchema, type Contact } from "@gps_crm/shared";
import { Checkbox, Form, Input } from "antd";
import { FormDrawer, zodRule } from "../../ui";
import { useReferenceSave } from "../references/reference-form";
import { ContactFields } from "./ContactFields";
import { createContact, refreshClients, updateContact } from "./subscribers.api";

interface ContactValues {
  fullName: string;
  phone: string;
  channels: string[];
  crmUrl?: string;
  isPrimary: boolean;
  billingNotify: boolean;
  techNotify: boolean;
  isActive: boolean;
  position?: string;
  phone2?: string;
  email?: string;
  telegramChatId?: string;
  viberChatId?: string;
  note?: string;
}

// A change carries the whole record (D59), and a field never touched comes out of the form as undefined
function wholeRecord(values: ContactValues) {
  return {
    ...values,
    position: values.position || null,
    phone2: values.phone2 || null,
    email: values.email || null,
    telegramChatId: values.telegramChatId || null,
    viberChatId: values.viberChatId || null,
    crmUrl: values.crmUrl || null,
    note: values.note || null,
  };
}

interface ContactFormProps {
  subscriberId: string;
  clientCrmUrl: string | null;
  row: Contact | null;
  open: boolean;
  onClose: () => void;
}

export function ContactForm({ subscriberId, clientCrmUrl, row, open, onClose }: ContactFormProps) {
  const [form] = Form.useForm<ContactValues>();
  const save = useReferenceSave(
    (input: object) => (row ? updateContact(row.id, input) : createContact(subscriberId, input)),
    { form, refresh: refreshClients, onDone: onClose },
  );

  return (
    <FormDrawer
      {...save.modal}
      title={row ? `Змінити: ${row.fullName}` : "Додати контакт"}
      open={open}
      onSubmit={(values) => save.submit(row ? { ...wholeRecord(values), version: row.version } : wholeRecord(values))}
    >
      {/* The client's link is a start for a new contact only: one may go without a link now (К10 of D93) */}
      <ContactFields initial={{ ...row, crmUrl: row ? row.crmUrl : clientCrmUrl }} hasSecondPhone />
      <Form.Item name="isPrimary" valuePropName="checked" initialValue={row?.isPrimary ?? false}>
        <Checkbox>Основна особа</Checkbox>
      </Form.Item>
      <Form.Item name="billingNotify" valuePropName="checked" initialValue={row?.billingNotify ?? true}>
        <Checkbox>Отримує повідомлення про оплату</Checkbox>
      </Form.Item>
      <Form.Item name="techNotify" valuePropName="checked" initialValue={row?.techNotify ?? true}>
        <Checkbox>Отримує технічні повідомлення</Checkbox>
      </Form.Item>
      <Form.Item name="isActive" valuePropName="checked" initialValue={row?.isActive ?? true}>
        <Checkbox>Активна</Checkbox>
      </Form.Item>
      <Form.Item
        label="Примітка"
        name="note"
        initialValue={row?.note ?? undefined}
        rules={[zodRule(noteTextSchema.optional())]}
      >
        <Input.TextArea autoSize={{ minRows: 2 }} />
      </Form.Item>
    </FormDrawer>
  );
}
