import { addWeeks, addMonths, addYears, isBefore, startOfDay } from "date-fns";

export type Frequency = "WEEKLY" | "MONTHLY" | "YEARLY";

/**
 * Compute the next due date after a charge is generated.
 */
export function computeNextDueDate(currentDue: Date, frequency: Frequency): Date {
  switch (frequency) {
    case "WEEKLY":
      return addWeeks(currentDue, 1);
    case "MONTHLY":
      return addMonths(currentDue, 1);
    case "YEARLY":
      return addYears(currentDue, 1);
  }
}

/**
 * Return all due dates from `startDate` up to and including `upToDate`.
 * Used when the cron hasn't run for a while and needs to catch up.
 */
export function getDueDates(
  startDate: Date,
  frequency: Frequency,
  upToDate: Date
): Date[] {
  const dates: Date[] = [];
  let current = startOfDay(startDate);
  const until = startOfDay(upToDate);

  while (!isBefore(until, current)) {
    dates.push(new Date(current));
    current = computeNextDueDate(current, frequency);
  }

  return dates;
}

/**
 * Prorate a monthly charge for a partial period.
 * E.g. someone joining on the 15th of a 30-day month pays 50%.
 */
export function prorateAmount(
  fullAmountCents: number,
  periodStart: Date,
  periodEnd: Date,
  joinDate: Date
): number {
  const effectiveStart = isBefore(joinDate, periodStart) ? periodStart : joinDate;
  const totalDays = Math.max(
    1,
    Math.round((periodEnd.getTime() - periodStart.getTime()) / 86_400_000)
  );
  const activeDays = Math.max(
    0,
    Math.round((periodEnd.getTime() - effectiveStart.getTime()) / 86_400_000)
  );
  return Math.round((fullAmountCents * activeDays) / totalDays);
}
