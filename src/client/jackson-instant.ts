// Whether Jackson's InstantDeserializer (Jackson 3 on JDK 25, as in the Java service) would read a
// value as a java.time.Instant. The rules below were derived from, and match on, the cases compared
// against the running Java service (scripts/backend-parity-check.ts) and against the service's own
// Jackson and Instant.parse (parity-results/20261202-review-dec02/); they are not a proof of
// equivalence for every input.

// Instant.MIN and Instant.MAX in epoch seconds.
const MIN_EPOCH_SECOND = -31557014167219200n;
const MAX_EPOCH_SECOND = 31556889864403199n;

// A JSON number, read as epoch seconds with an optional fraction.
export function isInstantNumber(source: string): boolean {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(source);
  if (!match) return false;
  const [, sign, int, frac = '', exp = '0'] = match;
  const digits = (int! + frac).replace(/^0+/, '');
  if (!digits) return true; // zero
  // Shift the decimal point by the exponent; anything over 20 integer digits is out of range anyway.
  const pointAt = int!.length + Number(exp);
  if (pointAt > 20) return false;
  const whole = pointAt <= 0 ? 0n : BigInt((int! + frac).slice(0, pointAt).padEnd(pointAt, '0'));
  const fractional = /[1-9]/.test((int! + frac).slice(Math.max(pointAt, 0)));
  return inRange(sign === '-' ? -whole - (fractional ? 1n : 0n) : whole);
}

// A JSON string: trimmed; empty reads as null; a plain number reads as epoch seconds; anything
// else must be an ISO-8601 instant as DateTimeFormatter.ISO_INSTANT parses it, strictly.
export function isInstantString(value: string): boolean {
  // Java's String.trim(): code points up to U+0020.
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
  if (text === '') return true;

  const numeric = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (numeric && /\d/.test(text)) {
    // Long.parseLong for an integer, BigDecimal for a decimal; either way it must fit in an Instant.
    const [, sign, int = '', frac] = numeric;
    return isInstantNumber(`${sign === '-' ? '-' : ''}${int || '0'}${frac ? `.${frac}` : ''}`);
  }

  return isIsoInstant(replaceZeroOffsetAsZ(text));
}

// Jackson rewrites a trailing "+00", "+0000" or "+00:00" offset as "Z" before parsing.
function replaceZeroOffsetAsZ(text: string): string {
  const plus = text.lastIndexOf('+');
  const offset = plus < 0 ? '' : text.slice(plus + 1);
  return offset === '00' || offset === '0000' || offset === '00:00' ? `${text.slice(0, plus)}Z` : text;
}

const ISO_INSTANT =
  /^([+-]?)(\d{4,10})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{0,9}))?(?:Z|([+-])(\d{2}):(\d{2})(?::(\d{2}))?)$/i;

function isIsoInstant(text: string): boolean {
  const m = ISO_INSTANT.exec(text);
  if (!m) return false;
  const [, yearSign, yearDigits, mo, d, h, mi, s, nanos = '', offSign, offH, offM, offS] = m;
  // SignStyle.EXCEEDS_PAD: four digits unsigned, more than four only with a sign, '+' only then.
  if (yearSign === '' && yearDigits!.length > 4) return false;
  if (yearSign === '+' && yearDigits!.length <= 4) return false;
  // Strict parsing rejects a negative zero year ("-0000").
  if (yearSign === '-' && !/[1-9]/.test(yearDigits!)) return false;
  const year = Number(yearDigits) * (yearSign === '-' ? -1 : 1);
  const [month, day, hour, minute, second] = [mo, d, h, mi, s].map(Number) as [number, number, number, number, number];

  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return false;
  if (minute > 59) return false;
  // 24:00:00 is the start of the next day; 23:59:60 is read as a leap second on any date.
  const endOfDay = hour === 24 && minute === 0 && second === 0 && !/[1-9]/.test(nanos);
  if (hour > 23 && !endOfDay) return false;
  if (second > 59 && !(second === 60 && hour === 23 && minute === 59)) return false;

  let offset = 0;
  if (offSign !== undefined) {
    const [oh, om, os] = [offH, offM, offS ?? '0'].map(Number) as [number, number, number];
    if (oh > 18 || om > 59 || os > 59 || oh * 3600 + om * 60 + os > 18 * 3600) return false;
    offset = (oh * 3600 + om * 60 + os) * (offSign === '-' ? -1 : 1);
  }

  // The resolved instant, after the offset and the 24:00 roll-over (a leap second reads as :59),
  // must fit in Instant, as Instant.from checks.
  const secondOfDay = hour * 3600 + minute * 60 + Math.min(second, 59) - offset;
  return inRange(epochDay(BigInt(year), month, day) * 86400n + BigInt(secondOfDay));
}

// Days from 1970-01-01 in the proleptic Gregorian calendar (H. Hinnant's days_from_civil).
function epochDay(year: bigint, month: number, day: number): bigint {
  const y = month <= 2 ? year - 1n : year;
  const era = (y >= 0n ? y : y - 399n) / 400n;
  const yearOfEra = y - era * 400n;
  const dayOfYear = BigInt(Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1);
  const dayOfEra = yearOfEra * 365n + yearOfEra / 4n - yearOfEra / 100n + dayOfYear;
  return era * 146097n + dayOfEra - 719468n;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function inRange(epochSecond: bigint): boolean {
  return epochSecond >= MIN_EPOCH_SECOND && epochSecond <= MAX_EPOCH_SECOND;
}
