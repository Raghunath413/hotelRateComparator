import { Router, Request, Response } from 'express';
import {
  ITemporalService,
  NoHotelsFoundError,
  SuppliersFailedError,
  TemporalUnavailableError,
  WorkflowCancelledError,
} from '../services/temporal.service';
import { HotelSearchRequest } from '../types/hotel.types';
import { validateSearchRequest } from '../utils/hotel.utils';

export function createHotelRouter(temporalService: ITemporalService): Router {
  const router = Router();

  router.get('/health', async (_req: Request, res: Response): Promise<void> => {
    const temporalConnected = await temporalService.checkHealth();
    res.status(200).json({
      status: 'ok',
      service: 'hotel-rate-comparator-backend',
      temporalConnected,
      timestamp: new Date().toISOString(),
    });
  });

  router.post('/search-hotels', async (req: Request, res: Response): Promise<void> => {
    const body = (req.body ?? {}) as Partial<HotelSearchRequest>;
    const validation = validateSearchRequest(body);

    if (!validation.valid) {
      res.status(400).json({
        success: false,
        message: validation.errors.join(' '),
        errors: validation.errors,
      });
      return;
    }

    const headerToken = req.header('X-Search-Token');
    const searchToken =
      typeof headerToken === 'string' && headerToken.trim().length > 0
        ? headerToken.trim()
        : undefined;

    let activeWorkflowId: string | undefined;
    let clientDisconnected = false;

    // Safely handle abrupt client disconnection without cancelling an already completed workflow
    res.on('close', () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        if (activeWorkflowId) {
          void temporalService.cancelSearch(activeWorkflowId).catch(() => {
            // Safe no-op if workflow already completed or Temporal is shutting down
          });
        }
      }
    });

    try {
      const { workflowId, result } = await temporalService.startAndWaitSearch(
        {
          city: body.city!.trim(),
          checkIn: body.checkIn!.trim(),
          checkOut: body.checkOut!.trim(),
        },
        {
          searchToken,
          onWorkflowStarted: (id) => {
            activeWorkflowId = id;
            if (clientDisconnected) {
              void temporalService.cancelSearch(id).catch(() => {});
            }
          },
        }
      );

      if (res.writableEnded || clientDisconnected) {
        return;
      }

      res.status(200).json({
        success: true,
        workflowId,
        data: result,
      });
    } catch (error) {
      if (res.writableEnded || clientDisconnected) {
        return;
      }

      if (error instanceof WorkflowCancelledError) {
        res.status(499).json({
          success: false,
          workflowId: error.workflowId,
          cancelled: true,
          message: 'Search cancelled',
        });
        return;
      }

      if (error instanceof NoHotelsFoundError) {
        res.status(404).json({
          success: false,
          workflowId: error.workflowId,
          message: error.message || 'No hotels found',
        });
        return;
      }

      if (error instanceof SuppliersFailedError) {
        res.status(502).json({
          success: false,
          workflowId: error.workflowId,
          message: error.message,
        });
        return;
      }

      if (error instanceof TemporalUnavailableError) {
        res.status(503).json({
          success: false,
          message: error.message,
        });
        return;
      }

      res.status(500).json({
        success: false,
        message: error instanceof Error ? error.message : 'Internal server error',
      });
    }
  });

  router.get('/search-hotels/by-token/:token', async (req: Request, res: Response): Promise<void> => {
    const token = req.params.token?.trim();
    if (!token) {
      res.status(400).json({ success: false, message: 'Search token is required' });
      return;
    }

    const workflowId = temporalService.getWorkflowIdByToken(token);
    if (!workflowId) {
      res.status(202).json({
        success: true,
        pending: true,
        message: 'Initializing workflow...',
      });
      return;
    }

    try {
      const status = await temporalService.getWorkflowStatus(workflowId);
      res.status(200).json({
        success: true,
        workflowId,
        status: status?.status ?? 'RUNNING',
        progress: status?.progress ?? null,
      });
    } catch (error) {
      res.status(200).json({
        success: true,
        workflowId,
        status: 'RUNNING',
        progress: null,
        warning: error instanceof Error ? error.message : undefined,
      });
    }
  });

  router.post(
    '/search-hotels/:workflowId/cancel',
    async (req: Request, res: Response): Promise<void> => {
      const workflowId = req.params.workflowId?.trim();
      if (!workflowId) {
        res.status(400).json({
          success: false,
          message: 'Workflow ID is required',
        });
        return;
      }

      try {
        const result = await temporalService.cancelSearch(workflowId);

        if (!result.found) {
          res.status(404).json({
            success: false,
            workflowId,
            message: result.message,
          });
          return;
        }

        res.status(200).json({
          success: true,
          workflowId,
          cancelled: result.cancelled,
          alreadyCompleted: result.alreadyCompleted,
          status: result.status,
          message: result.message,
        });
      } catch (error) {
        if (error instanceof TemporalUnavailableError) {
          res.status(503).json({
            success: false,
            workflowId,
            message: error.message,
          });
          return;
        }

        res.status(500).json({
          success: false,
          workflowId,
          message: error instanceof Error ? error.message : 'Failed to cancel workflow',
        });
      }
    }
  );

  return router;
}
