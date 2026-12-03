import {
  findCheapestInList,
  isValidCalendarDate,
  isValidSupplierHotel,
  selectCheapestHotel,
  validateSearchRequest,
  validateSupplierPayload,
} from '../../src/utils/hotel.utils';

describe('hotel.utils unit tests', () => {
  describe('isValidCalendarDate', () => {
    it('accepts valid YYYY-MM-DD dates', () => {
      expect(isValidCalendarDate('2026-12-10')).toBe(true);
      expect(isValidCalendarDate('2028-02-29')).toBe(true);
    });

    it('rejects malformed or non-existent calendar dates', () => {
      expect(isValidCalendarDate('2026-02-30')).toBe(false);
      expect(isValidCalendarDate('10-12-2026')).toBe(false);
      expect(isValidCalendarDate('2026-13-01')).toBe(false);
      expect(isValidCalendarDate('')).toBe(false);
    });
  });

  describe('validateSearchRequest', () => {
    const referenceToday = '2026-12-03';

    it('accepts valid city and future check-in/check-out dates', () => {
      const result = validateSearchRequest(
        {
          city: 'Delhi',
          checkIn: '2026-12-10',
          checkOut: '2026-12-15',
        },
        referenceToday
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it('rejects empty or whitespace-only city', () => {
      const result = validateSearchRequest(
        {
          city: '   ',
          checkIn: '2026-12-10',
          checkOut: '2026-12-15',
        },
        referenceToday
      );
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('City is required and cannot be empty.');
    });

    it('rejects check-in date in the past', () => {
      const result = validateSearchRequest(
        {
          city: 'Mumbai',
          checkIn: '2026-12-01',
          checkOut: '2026-12-05',
        },
        referenceToday
      );
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('Check-in date must not be in the past.');
    });

    it('rejects check-out date equal to or before check-in date', () => {
      const sameDay = validateSearchRequest(
        {
          city: 'Mumbai',
          checkIn: '2026-12-10',
          checkOut: '2026-12-10',
        },
        referenceToday
      );
      expect(sameDay.valid).toBe(false);
      expect(sameDay.errors).toContain('Check-out date must be after check-in date.');

      const beforeCheckIn = validateSearchRequest(
        {
          city: 'Mumbai',
          checkIn: '2026-12-10',
          checkOut: '2026-12-08',
        },
        referenceToday
      );
      expect(beforeCheckIn.valid).toBe(false);
      expect(beforeCheckIn.errors).toContain('Check-out date must be after check-in date.');
    });
  });

  describe('supplier response validation', () => {
    it('validates and normalizes valid supplier hotels while filtering invalid entries', () => {
      const payload = [
        { hotelId: ' H101 ', name: ' Grand Palace ', price: 4500, currency: 'inr' },
        { hotelId: 'BAD1', name: 'Negative Price', price: -200, currency: 'INR' },
        { hotelId: 'BAD2', name: 'Zero Price', price: 0, currency: 'INR' },
        { hotelId: '', name: 'Missing ID', price: 3000, currency: 'INR' },
        { hotelId: 'BAD3', name: 'NaN Price', price: Number.NaN, currency: 'INR' },
        null,
      ];

      const cleaned = validateSupplierPayload(payload);
      expect(cleaned).toEqual([
        { hotelId: 'H101', name: 'Grand Palace', price: 4500, currency: 'INR' },
      ]);
    });

    it('throws when payload is not an array', () => {
      expect(() => validateSupplierPayload({ invalid: true })).toThrow(
        /Malformed supplier response/
      );
      expect(() => validateSupplierPayload('not-an-array')).toThrow(
        /Malformed supplier response/
      );
    });

    it('rejects invalid hotel objects in isValidSupplierHotel', () => {
      expect(isValidSupplierHotel(null)).toBe(false);
      expect(isValidSupplierHotel({ hotelId: 'H1', name: 'Test', price: '100', currency: 'INR' })).toBe(
        false
      );
      expect(isValidSupplierHotel({ hotelId: 'H1', name: 'Test', price: 100, currency: '' })).toBe(
        false
      );
    });
  });

  describe('cheapest hotel selection and price comparison', () => {
    it('picks the cheapest hotel within a supplier list', () => {
      const cheapest = findCheapestInList(
        [
          { hotelId: 'H1', name: 'Expensive', price: 7000, currency: 'INR' },
          { hotelId: 'H2', name: 'Budget', price: 3200, currency: 'INR' },
        ],
        'Supplier A'
      );
      expect(cheapest).toEqual({
        hotelId: 'H2',
        name: 'Budget',
        price: 3200,
        currency: 'INR',
        supplier: 'Supplier A',
      });
    });

    it('returns Supplier A when Supplier A is cheaper', () => {
      const outcome = selectCheapestHotel(
        {
          supplier: 'Supplier A',
          status: 'fulfilled',
          hotels: [{ hotelId: 'A1', name: 'Alpha', price: 4000, currency: 'INR' }],
        },
        {
          supplier: 'Supplier B',
          status: 'fulfilled',
          hotels: [{ hotelId: 'B1', name: 'Beta', price: 4500, currency: 'INR' }],
        }
      );
      expect(outcome).toEqual({
        kind: 'FOUND',
        result: { hotelId: 'A1', name: 'Alpha', price: 4000, currency: 'INR', supplier: 'Supplier A' },
      });
    });

    it('returns Supplier B when Supplier B is cheaper', () => {
      const outcome = selectCheapestHotel(
        {
          supplier: 'Supplier A',
          status: 'fulfilled',
          hotels: [{ hotelId: 'A1', name: 'Alpha', price: 5000, currency: 'INR' }],
        },
        {
          supplier: 'Supplier B',
          status: 'fulfilled',
          hotels: [{ hotelId: 'B1', name: 'Beta', price: 3900, currency: 'INR' }],
        }
      );
      expect(outcome).toEqual({
        kind: 'FOUND',
        result: { hotelId: 'B1', name: 'Beta', price: 3900, currency: 'INR', supplier: 'Supplier B' },
      });
    });

    it('selects Supplier A deterministically when rates are equal', () => {
      const outcome = selectCheapestHotel(
        {
          supplier: 'Supplier A',
          status: 'fulfilled',
          hotels: [{ hotelId: 'A1', name: 'Alpha', price: 4500, currency: 'INR' }],
        },
        {
          supplier: 'Supplier B',
          status: 'fulfilled',
          hotels: [{ hotelId: 'B1', name: 'Beta', price: 4500, currency: 'INR' }],
        }
      );
      expect(outcome).toEqual({
        kind: 'FOUND',
        result: { hotelId: 'A1', name: 'Alpha', price: 4500, currency: 'INR', supplier: 'Supplier A' },
      });
    });

    it('falls back to surviving supplier on partial failure or empty array', () => {
      const partialFail = selectCheapestHotel(
        { supplier: 'Supplier A', status: 'rejected', hotels: [], errorMessage: 'HTTP 500' },
        {
          supplier: 'Supplier B',
          status: 'fulfilled',
          hotels: [{ hotelId: 'B1', name: 'Beta', price: 4200, currency: 'INR' }],
        }
      );
      expect(partialFail.kind).toBe('FOUND');

      const partialEmpty = selectCheapestHotel(
        { supplier: 'Supplier A', status: 'fulfilled', hotels: [] },
        {
          supplier: 'Supplier B',
          status: 'fulfilled',
          hotels: [{ hotelId: 'B1', name: 'Beta', price: 4200, currency: 'INR' }],
        }
      );
      expect(partialEmpty.kind).toBe('FOUND');
    });

    it('returns NO_HOTELS when both return empty arrays', () => {
      const outcome = selectCheapestHotel(
        { supplier: 'Supplier A', status: 'fulfilled', hotels: [] },
        { supplier: 'Supplier B', status: 'fulfilled', hotels: [] }
      );
      expect(outcome).toEqual({ kind: 'NO_HOTELS', message: 'No hotels found' });
    });

    it('returns SUPPLIERS_FAILED when both fail', () => {
      const outcome = selectCheapestHotel(
        { supplier: 'Supplier A', status: 'rejected', hotels: [], errorMessage: 'Timeout' },
        { supplier: 'Supplier B', status: 'rejected', hotels: [], errorMessage: 'HTTP 500' }
      );
      expect(outcome.kind).toBe('SUPPLIERS_FAILED');
      if (outcome.kind === 'SUPPLIERS_FAILED') {
        expect(outcome.message).toContain('Both hotel suppliers failed');
      }
    });
  });
});
