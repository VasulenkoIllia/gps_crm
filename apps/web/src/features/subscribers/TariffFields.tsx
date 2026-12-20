import { firstOfNextMonth, SERVER_REQUIRED, todayKyiv } from "@gps_crm/shared";
import { Form } from "antd";
import { useEffect, useMemo } from "react";
import { DateInput, DictSelect } from "../../ui";
import { useReferenceOptions } from "../references/references.api";
import { onlyServerOf, serverOptionsOf, tariffOptionsOf } from "./subscriber-form";

interface TariffFieldsProps {
  open: boolean;
  dateName: string;
  initial?: { programId: string };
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

interface TariffFieldProps {
  open: boolean;
  extra?: string;
}

// The tariffs of the chosen program, with the period and the price in view
export function TariffField({ open, extra }: TariffFieldProps) {
  const tariffs = useReferenceOptions("tariffs", open);
  const programId = Form.useWatch("programId") as string | undefined;
  const options = useMemo(() => tariffOptionsOf(tariffs.items, programId), [tariffs.items, programId]);
  return (
    <Form.Item
      label="Тариф"
      name="tariffId"
      required
      extra={extra}
      rules={[{ required: true, message: "Оберіть тариф" }]}
    >
      <DictSelect
        options={options}
        isLoading={tariffs.isLoading}
        hasError={tariffs.hasError}
        emptyText={programId ? "У цієї програми ще немає тарифів" : "Спершу оберіть програму"}
      />
    </Form.Item>
  );
}

// A change of the tariff, from the next month by default. A new client asks no date: its tariff is from the day it is
// made (D96).
function TariffDateField({ dateName }: { dateName: string }) {
  return (
    <Form.Item
      label="Діє з"
      name={dateName}
      required
      initialValue={firstOfNextMonth(todayKyiv())}
      rules={[{ required: true, message: "Оберіть дату" }]}
    >
      {/* D93, К7: any day, ahead too, the same for a change and an object */}
      <DateInput className="form-control-wide" />
    </Form.Item>
  );
}

interface ServerFieldProps {
  open: boolean;
  programId: string | undefined;
  label?: string;
  extra?: string;
  isRequired?: boolean;
  initialValue?: string;
}

// D96, Д6: the server an object stands on, of the program it stands in. A server of another program leaves the field,
// and the only server of a program comes into it, so a program with one server asks nothing. No program yet is not
// another one (ObjectAddonFields), and the value is read from the store: useWatch has none on the first render, which
// would take the server a form opens on for a stranger. Not touched: opening a form and leaving it loses nothing.
export function ServerField(props: ServerFieldProps) {
  const { open, programId, label = "Сервер", extra, isRequired = true, initialValue } = props;
  const form = Form.useFormInstance();
  const servers = useReferenceOptions("servers", open);
  const options = useMemo(() => serverOptionsOf(servers.items, programId), [servers.items, programId]);
  useEffect(() => {
    if (!servers.items || !programId) return;
    const chosen = form.getFieldValue("serverId") as string | undefined;
    if (options.some((option) => option.value === chosen)) return;
    const only = onlyServerOf(options);
    if (only !== chosen) form.setFields([{ name: "serverId", value: only, touched: false }]);
  }, [servers.items, options, programId, form]);
  return (
    <Form.Item
      label={label}
      name="serverId"
      required={isRequired}
      extra={extra}
      initialValue={initialValue}
      rules={[{ required: isRequired, message: SERVER_REQUIRED }]}
    >
      <DictSelect
        options={options}
        isLoading={servers.isLoading}
        hasError={servers.hasError}
        emptyText={programId ? "У цієї програми ще немає серверів" : "Спершу оберіть програму"}
      />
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
