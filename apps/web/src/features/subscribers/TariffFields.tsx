import { firstOfNextMonth, todayKyiv } from "@gps_crm/shared";
import { Form } from "antd";
import { useMemo } from "react";
import { DateInput, DictSelect } from "../../ui";
import { useReferenceOptions } from "../references/references.api";
import { isTariffDateRefused, tariffOptionsOf } from "./subscriber-form";

interface TariffFieldsProps {
  open: boolean;
  dateName: string;
  initial?: { programId: string };
  // The first tariff of a new client is from today and may begin on any day (D89, К7 of D93); a change of it is
  // from the next month, with no day ahead but the first of it
  isFirst?: boolean;
}

// П25: the program first, then its tariffs, with the server and the period in view
export function TariffFields({ open, dateName, initial, isFirst = false }: TariffFieldsProps) {
  const form = Form.useFormInstance();
  const programs = useReferenceOptions("programs", open);
  const tariffs = useReferenceOptions("tariffs", open);
  const programId = Form.useWatch("programId", form) as string | undefined;
  const options = useMemo(() => tariffOptionsOf(tariffs.items, programId), [tariffs.items, programId]);

  return (
    <>
      <Form.Item
        label="Програма"
        name="programId"
        required
        initialValue={initial?.programId}
        rules={[{ required: true, message: "Оберіть програму" }]}
      >
        <DictSelect
          options={programs.options}
          isLoading={programs.isLoading}
          hasError={programs.hasError}
          onChange={() => form.setFieldValue("tariffId", undefined)}
        />
      </Form.Item>
      <Form.Item label="Тариф" name="tariffId" required rules={[{ required: true, message: "Оберіть тариф" }]}>
        <DictSelect
          options={options}
          isLoading={tariffs.isLoading}
          hasError={tariffs.hasError}
          emptyText={programId ? "У цієї програми ще немає тарифів" : "Спершу оберіть програму"}
        />
      </Form.Item>
      <Form.Item
        label="Діє з"
        name={dateName}
        required
        initialValue={isFirst ? todayKyiv() : firstOfNextMonth(todayKyiv())}
        rules={[{ required: true, message: "Оберіть дату" }]}
      >
        <DateInput className="form-control-wide" disabledDate={isFirst ? undefined : isTariffDateRefused} />
      </Form.Item>
    </>
  );
}
