// The histories of 03-data-model.md §3.4: [validFrom, validTo), dates as text, which compare as they read (dates.ts)
export interface DatedPeriod {
  id: string;
  validFrom: string;
  validTo: string | null;
}

// A version replaced before it began stays as an empty period [X, X): on record, in force on no day at all (D61)
export function isLivePeriod(period: Pick<DatedPeriod, "validFrom" | "validTo">): boolean {
  return period.validTo === null || period.validTo > period.validFrom;
}

export function periodOn<T extends Pick<DatedPeriod, "validFrom" | "validTo">>(periods: T[], date: string): T | null {
  return (
    periods.find(
      (period) =>
        isLivePeriod(period) && period.validFrom <= date && (period.validTo === null || date < period.validTo),
    ) ?? null
  );
}

// The version planned after a date: the earliest live one that has not begun by then
export function periodAfter<T extends Pick<DatedPeriod, "validFrom" | "validTo">>(
  periods: T[],
  date: string,
): T | null {
  const planned = periods.filter((period) => isLivePeriod(period) && period.validFrom > date);
  return planned.reduce<T | null>(
    (first, period) => (first && first.validFrom <= period.validFrom ? first : period),
    null,
  );
}

// D91: the day the value of the newest live version took over. A version that only repeats it (a new payer under the same
// tariff) does not move the day, so a list marks a value as planned only when that value is not in force yet.
export function valueSince<T extends Pick<DatedPeriod, "validFrom" | "validTo">>(
  periods: T[],
  isSameValue: (one: T, other: T) => boolean,
): string | null {
  const live = periods.filter(isLivePeriod).sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  const [newest] = live;
  if (!newest) return null;
  let since = newest.validFrom;
  for (const period of live.slice(1)) {
    if (!isSameValue(period, newest)) break;
    since = period.validFrom;
  }
  return since;
}

export interface VersionPlan<T> {
  // A version that has begun and starts later than the new one: the past is not rewritten (objects.md П12)
  blockedBy: T | null;
  closings: { id: string; validTo: string }[];
  // The version the new one goes on from with no gap, the one in force up to the new date
  follows: T | null;
}

// What a new version from `validFrom` does to the ones before it. One of the same date or later closes on its own start,
// and so does every version that has not begun, whatever its date: one change is planned at a time, and a new one
// replaces it (D93, К7). The latest of the rest runs up to the new date, also when it ended on the start of a version now
// replaced. Those emptied come first in `closings`: the latest then grows over no other period.
export function planVersion<T extends DatedPeriod>(periods: T[], validFrom: string, today: string): VersionPlan<T> {
  const live = periods.filter(isLivePeriod);
  const blockedBy = live.find((period) => period.validFrom > validFrom && period.validFrom <= today) ?? null;
  const isReplaced = (period: T) => period.validFrom >= validFrom || period.validFrom > today;
  const closings = live.filter(isReplaced).map(({ id, validFrom: start }) => ({ id, validTo: start }));
  const latest = live
    .filter((period) => !isReplaced(period))
    .reduce<T | null>((last, period) => (last && last.validFrom > period.validFrom ? last : period), null);
  // Open, past the new date, or ending where a version replaced now began: a gap the history already had stays one
  const reachesNewDate = (end: string | null) =>
    end === null || end > validFrom || closings.some((one) => one.validTo === end);
  const follows = latest && (latest.validTo === validFrom || reachesNewDate(latest.validTo)) ? latest : null;
  if (follows && follows.validTo !== validFrom) closings.push({ id: follows.id, validTo: validFrom });
  return { blockedBy, closings, follows };
}

export interface ReturnPlan {
  // Versions that have not begun, each closed on its own start (D61)
  cancelled: { id: string; validTo: string }[];
  // The version in force that runs on with no end again, or null when it never got one
  reopened: string | null;
}

// D97: a new version with the value of the one it goes on from only repeats it. When all it replaces has not begun, the
// change cancels what is planned, and the version in force runs on; with nothing planned there is nothing to do. A version
// that has begun stays to a new one of its own date (П27), which is how a mistake is fixed.
export function planReturn<T extends DatedPeriod>(
  periods: T[],
  validFrom: string,
  today: string,
  isSameValue: (period: T) => boolean,
): ReturnPlan | null {
  const { blockedBy, closings, follows } = planVersion(periods, validFrom, today);
  if (blockedBy || !follows || !isSameValue(follows)) return null;
  const cancelled = closings.filter((one) => one.id !== follows.id);
  const hasBegun = (id: string) => periods.some((period) => period.id === id && period.validFrom <= today);
  if (cancelled.some((one) => hasBegun(one.id))) return null;
  return { cancelled, reopened: follows.validTo === null ? null : follows.id };
}

// К12 of D94: the version whose start a correction may move, the one in force on the day or, when none is, the planned
// one after it. A version that has ended stays as it was (П27).
export function correctableVersion<T extends Pick<DatedPeriod, "validFrom" | "validTo">>(
  periods: T[],
  today: string,
): T | null {
  return periodOn(periods, today) ?? periodAfter(periods, today);
}

export type StartWrite = { id: string; validFrom: string } | { id: string; validTo: string };

export interface StartPlan {
  // The new start lies outside the room the versions on either side leave: after the start of the one before it and
  // before the end of its own, which a version after it begins on, or a gap does
  limit: { side: "after" | "before"; date: string } | null;
  // In an order that never lays two versions over each other on the way: the one that shrinks goes first
  writes: StartWrite[];
}

// К12 of D94: a new start of a live version, a correction of its date and not a new version. The version before it ends
// on the new start when it ran up to the old one or would run past the new one; a gap the history had stays a gap. The
// same date is the caller's to skip: it would write the dates there are.
export function planStart<T extends DatedPeriod>(periods: T[], target: T, validFrom: string): StartPlan {
  const live = periods.filter((period) => isLivePeriod(period) && period.id !== target.id);
  const previous = live
    .filter((period) => period.validFrom < target.validFrom)
    .reduce<T | null>((last, period) => (last && last.validFrom > period.validFrom ? last : period), null);
  // A live version after this one cannot overlap it, so this one is closed by then: its end is the bound, gap or not
  const end = target.validTo;
  if (previous && validFrom <= previous.validFrom)
    return { limit: { side: "after", date: previous.validFrom }, writes: [] };
  if (end !== null && validFrom >= end) return { limit: { side: "before", date: end }, writes: [] };
  const ownWrite: StartWrite = { id: target.id, validFrom };
  const reaches = (until: string | null) => until === null || until === target.validFrom || until > validFrom;
  if (!previous || !reaches(previous.validTo)) return { limit: null, writes: [ownWrite] };
  const previousWrite: StartWrite = { id: previous.id, validTo: validFrom };
  return { limit: null, writes: validFrom < target.validFrom ? [previousWrite, ownWrite] : [ownWrite, previousWrite] };
}
