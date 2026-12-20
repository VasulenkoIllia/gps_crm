import { DeleteOutlined } from "@ant-design/icons";
import {
  dateText,
  OBJECT_FILE_HINT,
  OBJECT_FILE_TEXT,
  OBJECT_FILES_MAX,
  optionalObjectNameSchema,
  OBJECT_STATUS_META,
  todayKyiv,
  type ObjectStatus,
  type SubscriberCard,
} from "@gps_crm/shared";
import { App, Button, Checkbox, Form, Input } from "antd";
import { useEffect, useRef } from "react";
import { DictSelect, FileListInput, RemoteSelect, zodRule } from "../../ui";
import { PastDateField, SensorChoiceField } from "../equipment/EquipmentFields";
import { useReferenceOptions } from "../references/references.api";
import { tariffVersionsOf } from "../subscribers/subscriber-form";
import { searchSubscribers } from "../subscribers/subscribers.api";
import { ServerField, TariffFields } from "../subscribers/TariffFields";
import { OBJECT_FILE_TYPES, objectFileProblem } from "./object-files";
import { refuseRepeatedAddon, statusFromLabel, useAddonOptions } from "./object-form";

const NOTE_ROWS = 3;
const STATUS_OPTIONS = Object.entries(OBJECT_STATUS_META).map(([value, { label }]) => ({
  value,
  label,
  isActive: true,
}));

// О2 (D93): a name comes with the integration with the CMS. Until then the server names an object by its IMEI.
export function ObjectNameField() {
  return (
    <Form.Item
      label="Назва"
      name="name"
      rules={[zodRule(optionalObjectNameSchema)]}
      extra="Можна не вказувати: тоді назвою стане IMEI трекера"
    >
      <Input />
    </Form.Item>
  );
}

export function ObjectMainFields({ open, isClientFixed }: { open: boolean; isClientFixed: boolean }) {
  const form = Form.useFormInstance();
  const reasons = useReferenceOptions("disconnect-reasons", open);
  const status = Form.useWatch("status", form) as ObjectStatus | undefined;
  return (
    <>
      {!isClientFixed && (
        <Form.Item label="Клієнт" name="subscriberId" required rules={[{ required: true, message: "Оберіть клієнта" }]}>
          <RemoteSelect
            name="subscribers"
            search={searchSubscribers}
            onChange={() => form.setFieldValue("payerId", undefined)}
          />
        </Form.Item>
      )}
      <Form.Item label="Статус" name="status" required initialValue="active">
        <DictSelect options={STATUS_OPTIONS} />
      </Form.Item>
      <PastDateField
        label={statusFromLabel(status)}
        name="statusFrom"
        // D96: the client asked what this day means; stage 2 bills an active object from it
        extra={status === "active" ? "З цього дня рахуватиметься абонплата" : undefined}
      />
      {status === "disconnected" && (
        <Form.Item
          label="Причина відключення"
          name="disconnectReasonId"
          required
          rules={[{ required: true, message: "Вкажіть причину відключення" }]}
        >
          <DictSelect options={reasons.options} isLoading={reasons.isLoading} hasError={reasons.hasError} />
        </Form.Item>
      )}
    </>
  );
}

function clientTariffText(client: SubscriberCard | undefined): string {
  const { current, next } = tariffVersionsOf(client?.tariffHistory ?? [], todayKyiv());
  const tariff = current ?? next;
  if (!client || !tariff) return "Об'єкт стане на тариф клієнта.";
  const text = `Тариф клієнта: ${tariff.tariffName}, програма ${client.programName}`;
  return tariff === next ? `${text}, з ${dateText(tariff.validFrom)}.` : `${text}.`;
}

// П18: the tariff of the client unless the object has its own, of any program. D96, Д6: the server is the object's, of
// the program it stands in, the own tariff's if it has one.
export function ObjectTariffFields({ open, client }: { open: boolean; client: SubscriberCard | undefined }) {
  const form = Form.useFormInstance();
  const hasOwnTariff = Form.useWatch("hasOwnTariff", form) as boolean | undefined;
  const ownProgramId = Form.useWatch("programId", form) as string | undefined;
  return (
    <>
      <p className="form-note">{clientTariffText(client)}</p>
      <Form.Item name="hasOwnTariff" valuePropName="checked">
        <Checkbox>Свій тариф об'єкта</Checkbox>
      </Form.Item>
      {hasOwnTariff && <TariffFields open={open} dateName="ownTariffFrom" />}
      <ServerField open={open} programId={hasOwnTariff ? ownProgramId : client?.programId} />
    </>
  );
}

export function ObjectAddonFields({ open, programId }: { open: boolean; programId: string | undefined }) {
  const form = Form.useFormInstance();
  const { message } = App.useApp();
  const addons = useAddonOptions(programId, open);
  // П24: a service belongs to a program, so another program leaves nothing here that could stay. No program yet is not
  // another one: a person ticking a tariff of their own may stay in the same program. О2 put the services above the
  // tariff, out of sight when it changes: a word says where they went.
  const lastProgramId = useRef(programId);
  useEffect(() => {
    if (!programId || programId === lastProgramId.current) return;
    if (lastProgramId.current) {
      const rows = (form.getFieldValue("addons") ?? []) as ({ addonId?: string } | undefined)[];
      form.setFields([{ name: "addons", value: [], touched: false }]);
      if (rows.some((row) => row?.addonId)) void message.info("Послуги прибрано: вони з іншої програми");
    }
    lastProgramId.current = programId;
  }, [form, message, programId]);
  return (
    <Form.List name="addons" rules={[{ validator: refuseRepeatedAddon }]}>
      {(rows, { add, remove }, { errors }) => (
        <>
          {rows.map(({ key, name }) => (
            <div key={key} className="form-list-row">
              <Form.Item
                label="Послуга"
                name={[name, "addonId"]}
                required
                rules={[{ required: true, message: "Оберіть послугу" }]}
              >
                <DictSelect options={addons.options} isLoading={addons.isLoading} hasError={addons.hasError} />
              </Form.Item>
              <PastDateField label="Діє з" name={[name, "validFrom"]} />
              <Button
                className="form-list-row-action"
                type="text"
                icon={<DeleteOutlined />}
                aria-label="Прибрати послугу"
                onClick={() => remove(name)}
              />
            </div>
          ))}
          <Form.Item>
            <Button onClick={() => add()}>Додати послугу</Button>
            <Form.ErrorList errors={errors} />
          </Form.Item>
        </>
      )}
    </Form.List>
  );
}

function SensorRows() {
  return (
    <Form.List name="sensors">
      {(rows, { add, remove }) => (
        <>
          {rows.map(({ key, name }) => (
            <div key={key} className="form-list-row">
              <SensorChoiceField name={[name, "serialNo"]} />
              <PastDateField label="Встановлено" name={[name, "installedOn"]} />
              <Button
                className="form-list-row-action"
                type="text"
                icon={<DeleteOutlined />}
                aria-label="Прибрати датчик"
                onClick={() => remove(name)}
              />
            </div>
          ))}
          <Form.Item>
            <Button onClick={() => add()}>Додати датчик</Button>
          </Form.Item>
        </>
      )}
    </Form.List>
  );
}

// D96: an active object asks one date, the one of its status; these two follow it when left empty (the server fills
// them). A suspended, repaired or disconnected one was connected before that day, so its connection is asked.
export function ObjectExtraDateFields() {
  const form = Form.useFormInstance();
  const status = Form.useWatch("status", form) as ObjectStatus | undefined;
  const isActive = status === undefined || status === "active";
  return (
    <>
      <PastDateField
        label="Дата підключення"
        name="connectedOn"
        isOptional={isActive}
        extra={isActive ? "Якщо не вказати, буде як «Активний з»" : undefined}
      />
      <PastDateField
        label="Дата встановлення трекера"
        name="installedOn"
        isOptional
        extra="Якщо не вказати, буде як дата підключення"
      />
    </>
  );
}

export function ObjectExtraFields() {
  return (
    <>
      <SensorRows />
      <Form.Item label="Примітка" name="note">
        <Input.TextArea rows={NOTE_ROWS} />
      </Form.Item>
    </>
  );
}

// Before the object is made: a wrong file found after it would leave the object without it
function checkFiles(_: unknown, files: File[] | undefined) {
  const wrong = (files ?? []).filter((file) => objectFileProblem(file) !== null).map(({ name }) => name);
  return wrong.length > 0 ? Promise.reject(new Error(`${wrong.join(", ")}: ${OBJECT_FILE_TEXT}`)) : Promise.resolve();
}

// О2 п. 17 (D93, П28): photos of the place, tables, PDF. They go once the object is made; the card takes more later.
export function ObjectFilesField() {
  return (
    <Form.Item label="Файли" name="files" extra={OBJECT_FILE_HINT} rules={[{ validator: checkFiles }]}>
      <FileListInput label="Файли" accept={OBJECT_FILE_TYPES} maxCount={OBJECT_FILES_MAX} />
    </Form.Item>
  );
}
