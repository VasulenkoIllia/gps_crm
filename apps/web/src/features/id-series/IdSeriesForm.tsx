import {
  seriesNameSchema,
  seriesNumberSchema,
  seriesPrefixSchema,
  SUBSCRIBER_TYPES,
  type IdSeries,
  type SubscriberType,
} from "@gps_crm/shared";
import { Alert, Form, Input, InputNumber } from "antd";
import { DictSelect, FormModal, zodRule } from "../../ui";
import { useReferenceOptions } from "../references/references.api";
import { useReferenceSave } from "../references/reference-form";
import { refreshClients } from "../subscribers/subscribers.api";
import { createIdSeries, updateIdSeries } from "./id-series.api";

const TYPE_OPTIONS = Object.entries(SUBSCRIBER_TYPES).map(([value, label]) => ({ value, label, isActive: true }));

interface SeriesValues {
  name: string;
  programId: string;
  prefix?: string;
  types: SubscriberType[];
  rangeFrom: number;
  rangeTo: number;
  nextNumber: number;
}

interface NumberFieldProps {
  label: string;
  name: "rangeFrom" | "rangeTo" | "nextNumber";
  initialValue: number | undefined;
}

function NumberField({ label, name, initialValue }: NumberFieldProps) {
  return (
    <Form.Item label={label} name={name} required initialValue={initialValue} rules={[zodRule(seriesNumberSchema)]}>
      <InputNumber precision={0} className="form-number" />
    </Form.Item>
  );
}

// D62: a type named here moves over from the series of the program that held it, so the form says it before the save
// does it
function movedTypes(chosen: SubscriberType[] | undefined, programId: string | undefined, others: IdSeries[]): string[] {
  return (chosen ?? []).flatMap((type) => {
    const holder = others.find((series) => series.programId === programId && series.types.includes(type));
    return holder ? [`${SUBSCRIBER_TYPES[type]} перейде із серії «${holder.name}»`] : [];
  });
}

interface IdSeriesFormProps {
  row: IdSeries | null;
  all: IdSeries[];
  open: boolean;
  onClose: () => void;
}

export function IdSeriesForm({ row, all, open, onClose }: IdSeriesFormProps) {
  const [form] = Form.useForm<SeriesValues>();
  const chosen = Form.useWatch("types", form);
  const programId = Form.useWatch("programId", form);
  const programs = useReferenceOptions("programs", open);
  const moved = movedTypes(
    chosen,
    programId,
    all.filter((series) => series.id !== row?.id),
  );
  const save = useReferenceSave((input: object) => (row ? updateIdSeries(row.id, input) : createIdSeries(input)), {
    form,
    refresh: refreshClients,
    onDone: onClose,
  });

  return (
    <FormModal
      {...save.modal}
      title={row ? `Змінити: ${row.name}` : "Нова серія"}
      open={open}
      onSubmit={(values) => {
        // A change names the letters every time, also none: a request without them would be refused
        const input = { ...values, prefix: values.prefix ?? "" };
        return save.submit(row ? { ...input, version: row.version } : input);
      }}
    >
      <Form.Item label="Назва" name="name" required initialValue={row?.name} rules={[zodRule(seriesNameSchema)]}>
        <Input autoComplete="off" autoFocus />
      </Form.Item>
      <Form.Item
        label="Програма"
        name="programId"
        required
        initialValue={row?.programId}
        rules={[{ required: true, message: "Оберіть програму" }]}
      >
        <DictSelect options={programs.options} isLoading={programs.isLoading} hasError={programs.hasError} />
      </Form.Item>
      <Form.Item label="Типи клієнтів" name="types" initialValue={row?.types ?? []}>
        <DictSelect<SubscriberType[]> isMultiple options={TYPE_OPTIONS} />
      </Form.Item>
      {moved.length > 0 && <Alert type="warning" showIcon className="form-alert" title={moved.join(". ")} />}
      <Form.Item
        label="Літери ID"
        name="prefix"
        extra="Стоять перед номером: U для U10001. Можна без літер"
        initialValue={row?.prefix}
        rules={[zodRule(seriesPrefixSchema.optional())]}
      >
        <Input autoComplete="off" maxLength={3} />
      </Form.Item>
      <NumberField label="Від" name="rangeFrom" initialValue={row?.rangeFrom} />
      <NumberField label="До" name="rangeTo" initialValue={row?.rangeTo} />
      <NumberField label="Наступний номер" name="nextNumber" initialValue={row?.nextNumber} />
    </FormModal>
  );
}
