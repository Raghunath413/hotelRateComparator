import { HotelSearchFormValues, ValidationErrors } from '../types/hotel.types';

export function getLocalTodayString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysToDateString(baseDateStr: string, days: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function validateHotelSearchForm(values: HotelSearchFormValues): ValidationErrors {
  const errors: ValidationErrors = {};
  const today = getLocalTodayString();

  if (!values.city.trim()) {
    errors.city = 'Please enter a city name.';
  }

  if (!values.checkIn) {
    errors.checkIn = 'Please select a check-in date.';
  } else if (values.checkIn < today) {
    errors.checkIn = 'Check-in date cannot be in the past.';
  }

  if (!values.checkOut) {
    errors.checkOut = 'Please select a check-out date.';
  } else if (values.checkIn && values.checkOut <= values.checkIn) {
    errors.checkOut = 'Check-out date must be after check-in date.';
  }

  return errors;
}
