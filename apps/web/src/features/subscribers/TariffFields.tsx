import { firstOfNextMonth, todayKyiv } from "@gps_crm/shared";
import { Form } from "antd";
import { useMemo } from "react";
import { DateInput, DictSelect } from "../../ui";
import { useReferenceOptions } from "../references/references.api";
import { tariffOptionsOf } from "./subscriber-form";

interface TariffFieldsProps {
  open: boolean;
  dateName: string;
  initial?: { programId: string };
}

interface TariffDateFieldProps {
  dateName: string;
  // The first tariff of a new client is from today, a change of it from the next month; any day fits both (D89; К7 of
  // D93, the same rule since 26.11.2026)
  isFirst?: boolean;
}

// П25: the program first, then its tariffs. Apart, because a new client has them in the order of К10 (D93)
export function ProgramField({ open, initial }: Pick<TariffFieldsProps, "open" | "initial">) {
  const form = Form.useFormInstance();
  const programs = useReferenceOptions("programs", open);
  return (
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
  );
}

// The tariffs of the chosen program, with the server and the period in view
export function TariffField({ open }: { open: boolean }) {
  const tariffs = useReferenceOptions("tariffs", open);
  const programId = Form.useWatch("programId") as string | undefined;
  const options = useMemo(() => tariffOptionsOf(tariffs.items, programId), [tariffs.items, programId]);
  return (
    <Form.Item label="Тариф" name="tariffId" required rules={[{ required: true, message: "Оберіть тариф" }]}>
      <DictSelect
        options={options}
        isLoading={tariffs.isLoading}
        hasError={tariffs.hasError}
        emptyText={programId ? "У цієї програми ще немає тарифів" : "Спершу оберіть програму"}
      />
    </Form.Item>
  );
}

export function TariffDateField({ dateName, isFirst = false }: TariffDateFieldProps) {
  return (
    <Form.Item
      label="Діє з"
      name={dateName}
      required
      // A new client has it apart from the tariff, below the terms of payment (К10 of D93)
      extra={isFirst ? "З якого дня діє тариф" : undefined}
      initialValue={isFirst ? todayKyiv() : firstOfNextMonth(todayKyiv())}
      rules={[{ required: true, message: "Оберіть дату" }]}
    >
      {/* D93, К7: any day, ahead too, the same for a new client, a change and an object */}
      <DateInput className="form-control-wide" />
    </Form.Item>
  );
}

export function TariffFields({ open, dateName, initial }: TariffFieldsProps) {
  return (
    <>
      <ProgramField open={open} initial={initial} />
      <TariffField open={open} />
      <TariffDateField dateName={dateName} />
    </>
  );
}
