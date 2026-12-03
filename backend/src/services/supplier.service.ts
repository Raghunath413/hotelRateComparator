import { getSupplierBehaviorFromEnv } from '../config/env';
import { SupplierBehaviorConfig, SupplierHotel } from '../types/hotel.types';

const CITY_CATALOG_A: Record<string, SupplierHotel[]> = {
  delhi: [
    { hotelId: 'H101', name: 'Grand Palace Hotel', price: 4500, currency: 'INR' },
    { hotelId: 'H102', name: 'City Comfort Inn', price: 5200, currency: 'INR' },
    { hotelId: 'H103', name: 'Connaught Heritage Suites', price: 6800, currency: 'INR' },
  ],
  mumbai: [
    { hotelId: 'H201', name: 'Marine Drive Residency', price: 6200, currency: 'INR' },
    { hotelId: 'H202', name: 'Bandra Bay Retreat', price: 5400, currency: 'INR' },
  ],
  bangalore: [
    { hotelId: 'H301', name: 'Garden City Executive', price: 4100, currency: 'INR' },
    { hotelId: 'H302', name: 'Indiranagar Boutique Stay', price: 4900, currency: 'INR' },
  ],
  jaipur: [
    { hotelId: 'H401', name: 'Pink City Haveli', price: 3800, currency: 'INR' },
    { hotelId: 'H402', name: 'Amber Fort View Resort', price: 5600, currency: 'INR' },
  ],
};

const CITY_CATALOG_B: Record<string, SupplierHotel[]> = {
  delhi: [
    { hotelId: 'B101', name: 'Metro Crown Plaza', price: 4800, currency: 'INR' },
    { hotelId: 'B102', name: 'Lotus Garden Hotel', price: 5100, currency: 'INR' },
    { hotelId: 'B103', name: 'Capital Luxe Suites', price: 7200, currency: 'INR' },
  ],
  mumbai: [
    { hotelId: 'B201', name: 'Gateway Harbour Inn', price: 4950, currency: 'INR' },
    { hotelId: 'B202', name: 'Juhu Sands Hotel', price: 5800, currency: 'INR' },
  ],
  bangalore: [
    { hotelId: 'B301', name: 'Silicon Valley Suites', price: 3950, currency: 'INR' },
    { hotelId: 'B302', name: 'Cubbon Park Lodge', price: 4600, currency: 'INR' },
  ],
  jaipur: [
    { hotelId: 'B401', name: 'Royal Rajputana Palace', price: 4200, currency: 'INR' },
    { hotelId: 'B402', name: 'Johari Bazaar Comfort', price: 3600, currency: 'INR' },
  ],
};

// Track request attempts per supplier for failCount testing
const attemptCounters: Record<'A' | 'B', number> = {
  A: 0,
  B: 0,
};

// Optional runtime overrides (used in tests or dynamic configuration without restarting)
const runtimeOverrides: Partial<Record<'A' | 'B', Partial<SupplierBehaviorConfig>>> = {};

export function setSupplierBehaviorOverride(
  supplier: 'A' | 'B',
  override: Partial<SupplierBehaviorConfig> | null
): void {
  if (override === null) {
    delete runtimeOverrides[supplier];
  } else {
    runtimeOverrides[supplier] = { ...runtimeOverrides[supplier], ...override };
  }
  attemptCounters[supplier] = 0;
}

export function resetSupplierState(): void {
  attemptCounters.A = 0;
  attemptCounters.B = 0;
  delete runtimeOverrides.A;
  delete runtimeOverrides.B;
}

export function getEffectiveSupplierBehavior(supplier: 'A' | 'B'): SupplierBehaviorConfig {
  const envBehavior = getSupplierBehaviorFromEnv(supplier);
  const override = runtimeOverrides[supplier];
  return override ? { ...envBehavior, ...override } : envBehavior;
}

export function nextSupplierAttempt(supplier: 'A' | 'B'): number {
  attemptCounters[supplier] += 1;
  return attemptCounters[supplier];
}

/**
 * Generates deterministic realistic hotels for any city (including custom city names).
 * Also scales price mildly by number of nights so date selections remain meaningful.
 */
export function getDeterministicHotels(
  supplier: 'A' | 'B',
  city: string,
  checkIn: string,
  checkOut: string
): SupplierHotel[] {
  const normalizedCity = city.trim().toLowerCase();

  // Special deterministic test city supporting empty results cleanly
  if (normalizedCity === 'nowhere' || normalizedCity === 'emptycity') {
    return [];
  }

  const catalog = supplier === 'A' ? CITY_CATALOG_A : CITY_CATALOG_B;
  const baseHotels = catalog[normalizedCity] ?? buildFallbackHotels(supplier, city.trim());

  const nights = calculateNights(checkIn, checkOut);
  const multiplier = nights > 1 ? 1 + Math.min(nights - 1, 14) * 0.05 : 1;

  return baseHotels.map((hotel) => ({
    ...hotel,
    price: Math.round((hotel.price * multiplier) / 10) * 10,
  }));
}

function buildFallbackHotels(supplier: 'A' | 'B', cityName: string): SupplierHotel[] {
  let hash = 0;
  for (let i = 0; i < cityName.length; i += 1) {
    hash = (hash * 31 + cityName.charCodeAt(i)) % 1000;
  }

  const formattedCity = cityName.charAt(0).toUpperCase() + cityName.slice(1);
  if (supplier === 'A') {
    return [
      {
        hotelId: `SA-${hash + 101}`,
        name: `${formattedCity} Grand Palace`,
        price: 4200 + (hash % 15) * 100,
        currency: 'INR',
      },
      {
        hotelId: `SA-${hash + 102}`,
        name: `${formattedCity} Central Residency`,
        price: 5100 + (hash % 12) * 100,
        currency: 'INR',
      },
    ];
  }

  return [
    {
      hotelId: `SB-${hash + 201}`,
      name: `${formattedCity} Royal Suites`,
      price: 4400 + (hash % 14) * 100,
      currency: 'INR',
    },
    {
      hotelId: `SB-${hash + 202}`,
      name: `${formattedCity} Horizon Inn`,
      price: 5000 + (hash % 10) * 100,
      currency: 'INR',
    },
  ];
}

function calculateNights(checkIn: string, checkOut: string): number {
  const start = Date.parse(checkIn);
  const end = Date.parse(checkOut);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    return 1;
  }
  return Math.max(1, Math.round((end - start) / (1000 * 60 * 60 * 24)));
}
