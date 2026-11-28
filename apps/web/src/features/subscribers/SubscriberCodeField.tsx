import { subscriberCodeSchema, type SubscriberType } from "@gps_crm/shared";
import { useQuery } from "@tanstack/react-query";
import { Form, Input, type FormInstance } from "antd";
import { useEffect, useRef } from "react";
import { useCan } from "../../lib/session";
import { zodRule } from "../../ui";
import { fetchIdSeries, ID_SERIES_KEY } from "../id-series/id-series.api";
import { offeredCode, type CodeOffer } from "./subscriber-form";

const CODE_REQUIRED = "Вкажіть ID";
const CODE_FIELD = "code";
const RETRY_TEXT = ", спробуйте відкрити форму ще раз";

export interface OfferedCode {
  offer: CodeOffer | null;
  hasChoice: boolean;
  isLoading: boolean;
  hasError: boolean;
}

// К2, К10 of D93: the field follows the program and the type with the next ID of their series, until a person types
// one of their own. The value tells who wrote it, as with the first contact. Written as untouched: a form that only
// took an offer closes without the question about unsaved changes, also after «Створити й додати ще».
export function useOfferedCode(form: FormInstance, open: boolean): OfferedCode {
  const programId = Form.useWatch("programId", form) as string | undefined;
  const type = Form.useWatch("type", form) as SubscriberType | undefined;
  // Fresh on each opening: another person may have taken the number the list had a minute ago
  const series = useQuery({
    queryKey: ID_SERIES_KEY,
    queryFn: ({ signal }) => fetchIdSeries(signal),
    enabled: open,
    staleTime: 0,
  });
  const offer = offeredCode(series.data?.items ?? [], programId, type);
  const code = offer?.code;
  const lastOffered = useRef<string>(undefined);
  useEffect(() => {
    const typed = form.getFieldValue(CODE_FIELD) as string | undefined;
    if (typed && typed !== lastOffered.current) return;
    lastOffered.current = code;
    // Without errors set, a «Вкажіть ID» left from a submit before the choice would stay under the filled field
    if (typed !== code) form.setFields([{ name: CODE_FIELD, value: code, touched: false, errors: [] }]);
  }, [form, code]);
  return {
    offer,
    hasChoice: Boolean(programId) && Boolean(type),
    isLoading: series.isPending && open,
    hasError: series.isError,
  };
}

function hintOf({ offer, hasChoice, isLoading, hasError }: OfferedCode, canType: boolean): string {
  if (!hasChoice) return "З'явиться після вибору програми й типу клієнта";
  if (isLoading) return "Завантажую серії ID";
  if (hasError) return `Не вдалося завантажити серії ID${canType ? ": вкажіть ID" : RETRY_TEXT}`;
  if (offer) return `Наступний номер серії «${offer.seriesName}»${canType ? ". Можна змінити" : ""}`;
  return canType
    ? "Для цієї програми й типу немає вільної серії ID: вкажіть ID"
    : "Для цієї програми й типу немає вільної серії ID: призначте її на екрані «Серії ID»";
}

// Whoever may not change an ID by hand takes the one of the series, as the server does (subscribers.routes.ts)
export function SubscriberCodeField({ offered }: { offered: OfferedCode }) {
  const canType = useCan("subscribers.code.change");
  return (
    <Form.Item
      label="ID"
      name={CODE_FIELD}
      required
      validateFirst
      extra={hintOf(offered, canType)}
      rules={[{ required: true, message: CODE_REQUIRED }, zodRule(subscriberCodeSchema)]}
    >
      <Input autoComplete="off" readOnly={!canType} variant={canType ? undefined : "filled"} />
    </Form.Item>
  );
}
