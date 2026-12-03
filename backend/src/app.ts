import cors from 'cors';
import express, { Express, NextFunction, Request, Response } from 'express';
import { getAppConfig } from './config/env';
import { createHotelRouter } from './routes/hotel.routes';
import supplierRouter from './routes/supplier.routes';
import { ITemporalService, TemporalService } from './services/temporal.service';

export function createApp(temporalService?: ITemporalService): {
  app: Express;
  temporalService: ITemporalService;
} {
  const config = getAppConfig();
  const app = express();
  const resolvedTemporalService = temporalService ?? new TemporalService();

  app.use(
    cors({
      origin: config.frontendUrl,
      credentials: true,
    })
  );
  app.use(express.json());

  // Mock Supplier endpoints
  app.use('/', supplierRouter);

  // Hotel Search & Temporal Workflow API
  app.use('/api', createHotelRouter(resolvedTemporalService));

  // Fallback 404 handler
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      message: 'Endpoint not found',
    });
  });

  // Global error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(500).json({
      success: false,
      message: err.message || 'Internal server error',
    });
  });

  return { app, temporalService: resolvedTemporalService };
}
