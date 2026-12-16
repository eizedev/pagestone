// The time zone aspect: an IANA time zone checked once, and the wall clock of an instant in it. The
// data readers use it for a datetime with an offset, the formatters for an instant such as the time
// a report was made. Both give a WallTime (data/table.ts), so there is one way from an instant to
// what a clock shows.

/** A checked time zone, ready to give the wall clock of instants. */
export type ZoneClock = Intl.DateTimeFormat;

/** The clock of an IANA time zone such as "Europe/Zurich" or "UTC"; a RangeError for an unknown one. */
export function zoneClock(timeZone: string): ZoneClock {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    // the era tells the years before 1 apart: 1 BC is the year 0
    era: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
}

/**
 * The wall clock of the instant `utcMs` in the zone of `clock`, as WallTime counts it: the
 * milliseconds from 1970-01-01T00:00 to that wall clock as if it were UTC.
 */
export function wallClockIn(utcMs: number, clock: ZoneClock): number {
  const fields: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {};
  const parts = clock.formatToParts(utcMs);
  for (const part of parts) fields[part.type] = Number(part.value);
  const { month = 1, day = 1, hour = 0, minute = 0, second = 0 } = fields;
  const before = parts.some((part) => part.type === "era" && part.value === "BC");
  const year = before ? 1 - (fields.year ?? 1) : (fields.year ?? 0);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, ((utcMs % 1000) + 1000) % 1000);
  return date.getTime();
}
