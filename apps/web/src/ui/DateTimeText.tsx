import { formatDateTime, formatDateTimeParts } from "../lib/dayjs";
import { EMPTY_VALUE } from "../lib/format";

interface DateTimeTextProps {
  value: string | null;
  // The time under the date: a list column stays as narrow as a date
  isStacked?: boolean;
}

export function DateTimeText({ value, isStacked = false }: DateTimeTextProps) {
  if (!value) return <>{EMPTY_VALUE}</>;
  if (!isStacked) return <>{formatDateTime(value)}</>;
  const { date, time } = formatDateTimeParts(value);
  return (
    <>
      {date}
      <div className="table-note">{time}</div>
    </>
  );
}
