export function getZonedDateKey(date: Date, timeZone?: string): string;
export function getAdvancedRenewalDateKey(
  value: string | Date | null | undefined,
  frequency: string,
  now?: Date,
  timeZone?: string,
): string | null;
