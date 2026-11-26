import type { ClientObjectsStatus, ClientObjectsStatusResult, SubscriberCard } from "@gps_crm/shared";
import { Form, Input } from "antd";
import { FormModal } from "../../ui";
import { PastDateField } from "../equipment/EquipmentFields";
import { useRecordSave } from "../references/reference-form";
import { refreshClients } from "../subscribers/subscribers.api";
import { statusFromLabel } from "./object-form";
import { changeClientObjectsStatus } from "./objects.api";

const NOTE_ROWS = 3;

interface Wording {
  title: string;
  submitLabel: string;
  consequence: (card: SubscriberCard) => string;
  savedText: (changed: number) => string;
}

// К11 (D93): the disconnected ones stay, and an object the client does not renew goes off in its own card; those under
// repair stay too and come back each in its own card (О3)
const WORDING: Record<ClientObjectsStatus, Wording> = {
  suspended: {
    title: "Призупинити об'єкти",
    submitLabel: "Призупинити",
    consequence: (card) =>
      `Активні об'єкти клієнта (${card.objectsActive}) стануть призупиненими. ` +
      "Об'єкти на ремонті й відключені не зміняться.",
    savedText: (changed) => `Призупинено об'єктів: ${changed}`,
  },
  active: {
    title: "Активувати об'єкти",
    submitLabel: "Активувати",
    consequence: (card) =>
      `Призупинені об'єкти клієнта (${card.objectsSuspended}) стануть активними. ` +
      "Ті, що клієнт не подовжує, відключіть потім у картці об'єкта.",
    savedText: (changed) => `Активовано об'єктів: ${changed}`,
  },
};

interface StatusValues {
  validFrom: string;
  note?: string;
}

interface ClientObjectsStatusModalProps {
  card: SubscriberCard;
  status: ClientObjectsStatus;
  open: boolean;
  onClose: () => void;
}

export function ClientObjectsStatusModal({ card, status, open, onClose }: ClientObjectsStatusModalProps) {
  const [form] = Form.useForm<StatusValues>();
  const wording = WORDING[status];
  const save = useRecordSave(changeClientObjectsStatus, {
    form,
    refresh: refreshClients,
    onDone: onClose,
    savedText: ({ changed }: ClientObjectsStatusResult) => wording.savedText(changed),
  });
  return (
    <FormModal
      {...save.modal}
      submitLabel={wording.submitLabel}
      title={`${wording.title}: ${card.name}`}
      open={open}
      onSubmit={({ validFrom, note }) =>
        save.submit({ subscriberId: card.id, status, validFrom, note: note || null }, false)
      }
    >
      <p className="form-note">{wording.consequence(card)}</p>
      <PastDateField label={statusFromLabel(status)} name="validFrom" />
      <Form.Item label="Примітка" name="note">
        <Input.TextArea rows={NOTE_ROWS} />
      </Form.Item>
    </FormModal>
  );
}
