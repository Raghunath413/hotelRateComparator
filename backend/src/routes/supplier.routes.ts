import { Router, Request, Response } from 'express';
import {
  getDeterministicHotels,
  getEffectiveSupplierBehavior,
  nextSupplierAttempt,
} from '../services/supplier.service';
import { validateSearchRequest } from '../utils/hotel.utils';

const router = Router();

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Request aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Request aborted'));
    };

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function createSupplierHandler(supplier: 'A' | 'B') {
  return async (req: Request, res: Response): Promise<void> => {
    const city = typeof req.query.city === 'string' ? req.query.city : '';
    const checkIn = typeof req.query.checkIn === 'string' ? req.query.checkIn : '';
    const checkOut = typeof req.query.checkOut === 'string' ? req.query.checkOut : '';

    // Validate query parameters (skip past-date check if caller supplies historical test dates? No, keep consistent validation or allow explicit valid format)
    const validation = validateSearchRequest({ city, checkIn, checkOut }, '1970-01-01');
    if (!validation.valid) {
      res.status(400).json({
        success: false,
        message: validation.errors.join(' '),
      });
      return;
    }

    const behavior = getEffectiveSupplierBehavior(supplier);
    const attempt = nextSupplierAttempt(supplier);

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      if (behavior.delayMs > 0) {
        await sleepWithAbort(behavior.delayMs, abortController.signal);
      }

      if (behavior.networkError) {
        req.socket.destroy(new Error(`Simulated network failure from Supplier ${supplier}`));
        return;
      }

      if (behavior.failure || (behavior.failCount > 0 && attempt <= behavior.failCount)) {
        res.status(500).json({
          success: false,
          message: `Supplier ${supplier} internal server error (attempt ${attempt})`,
        });
        return;
      }

      if (behavior.malformed) {
        res.status(200).setHeader('Content-Type', 'application/json').send('{"invalid_json": [');
        return;
      }

      if (behavior.empty) {
        res.status(200).json([]);
        return;
      }

      const hotels = getDeterministicHotels(supplier, city, checkIn, checkOut);
      res.status(200).json(hotels);
    } catch (error) {
      if (!res.headersSent) {
        res.status(499).json({
          success: false,
          message: error instanceof Error ? error.message : 'Request aborted',
        });
      }
    }
  };
}

router.get('/supplierA/hotels', createSupplierHandler('A'));
router.get('/supplierB/hotels', createSupplierHandler('B'));

export default router;
