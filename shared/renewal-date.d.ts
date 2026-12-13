export function getZonedDateKey(date: Date, timeZone?: string): string;
export function getAdvancedRenewalDateKey(
  value: string | Date | null | undefined,
  frequency: string,
  now?: Date,
  timeZone?: string,
): string | null;
export function renewalOccurrenceKey(anchorKey: string, frequency: string, period: number): string | null;
export function renewalKeyOnOrAfter(anchorKey: string, frequency: string, targetKey: string): string | null;
export function listRenewalOccurrenceKeys(
  anchorKey: string,
  frequency: string,
  fromKey: string,
  toKey: string,
  notBeforeKey?: string | null,
): string[];
