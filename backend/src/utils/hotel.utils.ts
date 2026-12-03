import { HotelResult, HotelSearchRequest, SupplierHotel, SupplierName } from '../types/hotel.types';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface SupplierOutcome {
  supplier: SupplierName;
  status: 'fulfilled' | 'rejected';
  hotels: SupplierHotel[];
  errorMessage?: string;
}

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Validates that a YYYY-MM-DD string corresponds to a real calendar date.
 */
export function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_REGEX.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

/**
 * Formats a Date into local YYYY-MM-DD without UTC off-by-one issues.
 */
export function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Validates hotel search input fields.
 */
export function validateSearchRequest(
  input: Partial<HotelSearchRequest>,
  todayDateStr?: string
): ValidationResult {
  const errors: string[] = [];

  const city = typeof input.city === 'string' ? input.city.trim() : '';
  const checkIn = typeof input.checkIn === 'string' ? input.checkIn.trim() : '';
  const checkOut = typeof input.checkOut === 'string' ? input.checkOut.trim() : '';

  if (!city) {
    errors.push('City is required and cannot be empty.');
  }

  if (!checkIn) {
    errors.push('Check-in date is required.');
  } else if (!isValidCalendarDate(checkIn)) {
    errors.push('Check-in date must be a valid date in YYYY-MM-DD format.');
  }

  if (!checkOut) {
    errors.push('Check-out date is required.');
  } else if (!isValidCalendarDate(checkOut)) {
    errors.push('Check-out date must be a valid date in YYYY-MM-DD format.');
  }

  const today = todayDateStr || formatLocalDate(new Date());

  if (isValidCalendarDate(checkIn) && checkIn < today) {
    errors.push('Check-in date must not be in the past.');
  }

  if (isValidCalendarDate(checkIn) && isValidCalendarDate(checkOut) && checkOut <= checkIn) {
    errors.push('Check-out date must be after check-in date.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Type guard verifying a supplier hotel item has valid fields and a finite positive price.
 */
export function isValidSupplierHotel(item: unknown): item is SupplierHotel {
  if (typeof item !== 'object' || item === null) {
    return false;
  }

  const candidate = item as Record<string, unknown>;
  const hotelId = candidate.hotelId;
  const name = candidate.name;
  const price = candidate.price;
  const currency = candidate.currency;

  if (typeof hotelId !== 'string' || hotelId.trim().length === 0) {
    return false;
  }
  if (typeof name !== 'string' || name.trim().length === 0) {
    return false;
  }
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return false;
  }
  if (typeof currency !== 'string' || currency.trim().length === 0) {
    return false;
  }

  return true;
}

/**
 * Parses and validates raw supplier payload (must be an array; malformed items are discarded).
 * Throws if payload itself is not an array (e.g., malformed JSON string or object).
 */
export function validateSupplierPayload(payload: unknown): SupplierHotel[] {
  if (!Array.isArray(payload)) {
    throw new Error('Malformed supplier response: expected an array of hotels.');
  }

  return payload.filter(isValidSupplierHotel).map((hotel) => ({
    hotelId: hotel.hotelId.trim(),
    name: hotel.name.trim(),
    price: hotel.price,
    currency: hotel.currency.trim().toUpperCase(),
  }));
}

/**
 * Selects the cheapest hotel from a supplier list. Returns null if none are valid.
 */
export function findCheapestInList(
  hotels: SupplierHotel[],
  supplier: SupplierName
): HotelResult | null {
  let cheapest: HotelResult | null = null;

  for (const hotel of hotels) {
    if (!isValidSupplierHotel(hotel)) {
      continue;
    }
    if (cheapest === null || hotel.price < cheapest.price) {
      cheapest = {
        hotelId: hotel.hotelId.trim(),
        name: hotel.name.trim(),
        price: hotel.price,
        currency: hotel.currency.trim().toUpperCase(),
        supplier,
      };
    }
  }

  return cheapest;
}

export type CheapestSelectionOutcome =
  | { kind: 'FOUND'; result: HotelResult }
  | { kind: 'NO_HOTELS'; message: string }
  | { kind: 'SUPPLIERS_FAILED'; message: string };

/**
 * Compares outcomes from Supplier A and Supplier B deterministically.
 * - Lower price wins.
 * - Tie goes deterministically to Supplier A.
 * - Partial failure uses the surviving supplier's valid hotels.
 * - Empty arrays are not treated as errors; if both have no valid hotels (without both failing), returns NO_HOTELS.
 */
export function selectCheapestHotel(
  outcomeA: SupplierOutcome,
  outcomeB: SupplierOutcome
): CheapestSelectionOutcome {
  if (outcomeA.status === 'rejected' && outcomeB.status === 'rejected') {
    const details = [
      outcomeA.errorMessage ? `Supplier A: ${outcomeA.errorMessage}` : null,
      outcomeB.errorMessage ? `Supplier B: ${outcomeB.errorMessage}` : null,
    ]
      .filter(Boolean)
      .join('; ');
    return {
      kind: 'SUPPLIERS_FAILED',
      message: details
        ? `Both hotel suppliers failed (${details})`
        : 'Both hotel suppliers failed',
    };
  }

  const cheapestA =
    outcomeA.status === 'fulfilled' ? findCheapestInList(outcomeA.hotels, 'Supplier A') : null;
  const cheapestB =
    outcomeB.status === 'fulfilled' ? findCheapestInList(outcomeB.hotels, 'Supplier B') : null;

  if (!cheapestA && !cheapestB) {
    // If one supplier failed and the other returned empty/no valid hotels, still no hotels available
    if (outcomeA.status === 'rejected' || outcomeB.status === 'rejected') {
      const failedSupplier = outcomeA.status === 'rejected' ? outcomeA : outcomeB;
      const succeededSupplier = outcomeA.status === 'fulfilled' ? outcomeA : outcomeB;
      if (succeededSupplier.hotels.length === 0) {
        return {
          kind: 'NO_HOTELS',
          message: `No hotels found (${failedSupplier.supplier} failed: ${failedSupplier.errorMessage || 'unavailable'})`,
        };
      }
      return {
        kind: 'SUPPLIERS_FAILED',
        message: 'No valid hotels returned by available suppliers',
      };
    }
    if (outcomeA.hotels.length > 0 || outcomeB.hotels.length > 0) {
      return {
        kind: 'NO_HOTELS',
        message: 'No valid hotels returned by available suppliers',
      };
    }
    return {
      kind: 'NO_HOTELS',
      message: 'No hotels found',
    };
  }

  if (cheapestA && !cheapestB) {
    return { kind: 'FOUND', result: cheapestA };
  }

  if (!cheapestA && cheapestB) {
    return { kind: 'FOUND', result: cheapestB };
  }

  // Both have valid cheapest hotels; Supplier A wins on tie (<=)
  if (cheapestA!.price <= cheapestB!.price) {
    return { kind: 'FOUND', result: cheapestA! };
  }

  return { kind: 'FOUND', result: cheapestB! };
}
