import { workBeforeTrackerText, type CreatedObject, type ObjectStatus } from "@gps_crm/shared";
import { useQuery } from "@tanstack/react-query";
import { Alert, Form, type FormInstance } from "antd";
import { useEffect } from "react";
import { useNavigate } from "react-router";
import { DictSelect, FormDrawer } from "../../ui";
import { ContractorField, DeviceChoiceFields, PastDateField, SimChoiceFields } from "../equipment/EquipmentFields";
import { useRecordSave } from "../references/reference-form";
import { fetchSubscriber, refreshClients, subscriberKey } from "../subscribers/subscribers.api";
import { toObjectInput, usePayerOptions, type ObjectCreateValues } from "./object-form";
import {
  ObjectAddonFields,
  ObjectExtraFields,
  ObjectMainFields,
  ObjectNameField,
  ObjectTariffFields,
} from "./ObjectCreateFields";
import { createObject } from "./objects.api";

const ANSWER_FIELDS = {
  "ownTariff.programId": "programId",
  "ownTariff.tariffId": "tariffId",
  "ownTariff.validFrom": "ownTariffFrom",
};
// objects.md §5: the next object of the same client keeps the client, the tariff, the payer, the day and the contractor
const NEXT_OBJECT_CLEARS = [
  ["device", "imei"],
  ["device", "modelId"],
  ["sim", "iccid"],
  ["sim", "msisdn"],
  ["sim", "operatorId"],
  ["sim", "planId"],
  "name",
  "note",
  "addons",
  "sensors",
];

// A client with one payer leaves nothing to choose. Not touched: opening the form and leaving it loses nothing.
function useOnlyPayer(
  form: FormInstance<ObjectCreateValues>,
  options: { value: string; isActive: boolean }[],
  open: boolean,
) {
  useEffect(() => {
    const live = options.filter(({ isActive }) => isActive);
    const [only] = live;
    if (live.length !== 1 || !only || form.getFieldValue("payerId")) return;
    form.setFields([{ name: "payerId", value: only.value, touched: false }]);
  }, [form, options, open]);
}

// Р8: dates the server takes, and a person may have mistyped
function WorkBeforeTrackerNotice() {
  const form = Form.useFormInstance();
  const text = workBeforeTrackerText({
    status: Form.useWatch("status", form) as ObjectStatus | undefined,
    statusFrom: Form.useWatch("statusFrom", form) as string | undefined,
    connectedOn: Form.useWatch("connectedOn", form) as string | undefined,
    installedOn: Form.useWatch("installedOn", form) as string | undefined,
  });
  return text ? <Alert type="warning" showIcon className="form-alert" title={text} /> : null;
}

interface ObjectCreateDrawerProps {
  open: boolean;
  onClose: () => void;
  // From the card of a client: the client is settled
  subscriberId?: string;
}

export function ObjectCreateDrawer({ open, onClose, subscriberId }: ObjectCreateDrawerProps) {
  const [form] = Form.useForm<ObjectCreateValues>();
  const navigate = useNavigate();
  const chosenId = Form.useWatch("subscriberId", form);
  const clientId = subscriberId ?? chosenId;
  const hasOwnTariff = Form.useWatch("hasOwnTariff", form);
  const ownProgramId = Form.useWatch("programId", form);
  const client = useQuery({
    queryKey: subscriberKey(clientId ?? ""),
    queryFn: ({ signal }) => fetchSubscriber(clientId ?? "", signal),
    enabled: open && clientId !== undefined,
  });
  const payers = usePayerOptions(clientId, open);
  useOnlyPayer(form, payers.options, open);
  const save = useRecordSave((input: object): Promise<CreatedObject> => createObject(input), {
    form,
    renamed: ANSWER_FIELDS,
    clearFields: NEXT_OBJECT_CLEARS,
    isNew: true,
    addAnotherText: "Створити й додати ще",
    refresh: refreshClients,
    savedText: () => "Об'єкт створено",
    onDone: onClose,
    onSaved: ({ id }) => void navigate(`/objects/${id}`),
  });

  return (
    <FormDrawer
      {...save.modal}
      title="Новий об'єкт"
      submitLabel="Створити"
      open={open}
      onSubmit={(values, isAddingAnother) => save.submit(toObjectInput(values, subscriberId), isAddingAnother)}
    >
      <h3 className="form-section-title">Об'єкт</h3>
      <ObjectNameField />
      <h3 className="form-section-title">Трекер</h3>
      <DeviceChoiceFields open={open} isForNewObject />
      <h3 className="form-section-title">SIM-картка</h3>
      <SimChoiceFields open={open} isForNewObject />
      <h3 className="form-section-title">Клієнт і статус</h3>
      <ObjectMainFields open={open} isClientFixed={subscriberId !== undefined} />
      <Form.Item
        label="Платник"
        name="payerId"
        required
        rules={[{ required: true, message: "Оберіть платника цього клієнта" }]}
      >
        <DictSelect options={payers.options} isLoading={payers.isLoading} hasError={payers.hasError} />
      </Form.Item>
      <h3 className="form-section-title">Додаткові послуги</h3>
      <ObjectAddonFields open={open} programId={hasOwnTariff ? ownProgramId : client.data?.programId} />
      <h3 className="form-section-title">Тариф</h3>
      <ObjectTariffFields open={open} client={client.data} />
      <h3 className="form-section-title">Додатково</h3>
      <PastDateField label="Дата підключення" name="connectedOn" />
      <PastDateField label="Дата встановлення трекера" name="installedOn" />
      <WorkBeforeTrackerNotice />
      <ContractorField open={open} />
      <ObjectExtraFields />
    </FormDrawer>
  );
}
