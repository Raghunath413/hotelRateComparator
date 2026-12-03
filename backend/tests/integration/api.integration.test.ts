import http from 'http';
import { AddressInfo } from 'net';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import axios from 'axios';
import request from 'supertest';
import * as activities from '../../src/activities/supplier.activities';
import { createApp } from '../../src/app';
import { getAppConfig } from '../../src/config/env';
import { resetSupplierState, setSupplierBehaviorOverride } from '../../src/services/supplier.service';
import { TemporalService } from '../../src/services/temporal.service';
import { formatLocalDate } from '../../src/utils/hotel.utils';

function futureDate(daysAhead: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return formatLocalDate(date);
}

const CHECK_IN = futureDate(7);
const CHECK_OUT = futureDate(12);

describe('API & End-to-End Integration Tests', () => {
  afterEach(() => {
    resetSupplierState();
  });

  describe('Mock Supplier Endpoints', () => {
    const { app } = createApp();

    it('returns deterministic hotels for GET /supplierA/hotels and GET /supplierB/hotels', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 0 });
      setSupplierBehaviorOverride('B', { delayMs: 0 });

      const resA = await request(app)
        .get('/supplierA/hotels')
        .query({ city: 'Delhi', checkIn: CHECK_IN, checkOut: CHECK_OUT });
      expect(resA.status).toBe(200);
      expect(Array.isArray(resA.body)).toBe(true);
      expect(resA.body.length).toBeGreaterThan(0);
      expect(resA.body[0]).toHaveProperty('hotelId');
      expect(resA.body[0]).toHaveProperty('price');

      const resB = await request(app)
        .get('/supplierB/hotels')
        .query({ city: 'Delhi', checkIn: CHECK_IN, checkOut: CHECK_OUT });
      expect(resB.status).toBe(200);
      expect(Array.isArray(resB.body)).toBe(true);
      expect(resB.body.length).toBeGreaterThan(0);
    });

    it('supports configurable empty, HTTP 500, malformed JSON, and failCount behaviors', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 0, empty: true });
      const emptyRes = await request(app)
        .get('/supplierA/hotels')
        .query({ city: 'Delhi', checkIn: '2026-12-10', checkOut: '2026-12-15' });
      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body).toEqual([]);

      setSupplierBehaviorOverride('A', { delayMs: 0, empty: false, failure: true });
      const errRes = await request(app)
        .get('/supplierA/hotels')
        .query({ city: 'Delhi', checkIn: '2026-12-10', checkOut: '2026-12-15' });
      expect(errRes.status).toBe(500);

      setSupplierBehaviorOverride('B', { delayMs: 0, malformed: true });
      const malformedRes = await request(app)
        .get('/supplierB/hotels')
        .query({ city: 'Delhi', checkIn: CHECK_IN, checkOut: CHECK_OUT })
        .buffer(true)
        .parse((res, callback) => {
          let raw = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            raw += chunk;
          });
          res.on('end', () => callback(null, raw));
        });
      expect(malformedRes.status).toBe(200);
      expect(malformedRes.body).toContain('invalid_json');

      setSupplierBehaviorOverride('A', { delayMs: 0, failure: false, failCount: 2 });
      const attempt1 = await request(app)
        .get('/supplierA/hotels')
        .query({ city: 'Delhi', checkIn: '2026-12-10', checkOut: '2026-12-15' });
      const attempt2 = await request(app)
        .get('/supplierA/hotels')
        .query({ city: 'Delhi', checkIn: '2026-12-10', checkOut: '2026-12-15' });
      const attempt3 = await request(app)
        .get('/supplierA/hotels')
        .query({ city: 'Delhi', checkIn: '2026-12-10', checkOut: '2026-12-15' });
      expect(attempt1.status).toBe(500);
      expect(attempt2.status).toBe(500);
      expect(attempt3.status).toBe(200);
    });

    it('validates supplier query parameters', async () => {
      const badRes = await request(app)
        .get('/supplierA/hotels')
        .query({ city: '', checkIn: '2026-12-10', checkOut: '2026-12-15' });
      expect(badRes.status).toBe(400);
      expect(badRes.body.success).toBe(false);
    });
  });

  describe('Request Validation on /api/search-hotels', () => {
    const { app } = createApp();

    it('rejects empty city, past check-in, and invalid check-out with HTTP 400', async () => {
      const res = await request(app).post('/api/search-hotels').send({
        city: '',
        checkIn: '2020-01-01',
        checkOut: '2020-01-01',
      });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(Array.isArray(res.body.errors)).toBe(true);
      expect(res.body.errors.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Full End-to-End API + Temporal Worker + Mock Suppliers', () => {
    let testEnv: TestWorkflowEnvironment;
    let httpServer: http.Server;
    let worker: Worker;
    let workerPromise: Promise<void>;
    let baseUrl: string;

    beforeAll(async () => {
      testEnv = await TestWorkflowEnvironment.createLocal();
      const config = getAppConfig();

      // Bind an ephemeral HTTP server so real activities call real Express supplier routes
      const placeholderApp = createApp();
      httpServer = await new Promise<http.Server>((resolve) => {
        const s = placeholderApp.app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const port = (httpServer.address() as AddressInfo).port;
      baseUrl = `http://127.0.0.1:${port}`;

      const temporalService = new TemporalService({
        client: testEnv.client,
        supplierAUrl: `${baseUrl}/supplierA/hotels`,
        supplierBUrl: `${baseUrl}/supplierB/hotels`,
      });

      const realSetup = createApp(temporalService);
      // Swap Express listener request handler to use the wired TemporalService
      httpServer.removeAllListeners('request');
      httpServer.on('request', realSetup.app);

      worker = await Worker.create({
        connection: testEnv.nativeConnection,
        namespace: config.temporalNamespace,
        taskQueue: config.temporalTaskQueue,
        workflowsPath: require.resolve('../../src/workflows/hotel.workflow'),
        activities,
        defaultHeartbeatThrottleInterval: '250ms',
      });

      workerPromise = worker.run();
    }, 60000);

    afterAll(async () => {
      worker?.shutdown();
      await workerPromise?.catch(() => {});
      await new Promise<void>((resolve) => httpServer?.close(() => resolve()));
      await testEnv?.teardown();
    }, 30000);

    it('reports healthy status via GET /api/health', async () => {
      const res = await request(baseUrl).get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.temporalConnected).toBe(true);
    });

    it('finds cheapest hotel across Supplier A and Supplier B via POST /api/search-hotels', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 50 });
      setSupplierBehaviorOverride('B', { delayMs: 80 });

      const delhiRes = await request(baseUrl).post('/api/search-hotels').send({
        city: 'Delhi',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
      });

      expect(delhiRes.status).toBe(200);
      expect(delhiRes.body.success).toBe(true);
      expect(delhiRes.body.workflowId).toMatch(/^hotel-search-/);
      expect(delhiRes.body.data.supplier).toBe('Supplier A');
      expect(delhiRes.body.data.hotelId).toBe('H101');

      const mumbaiRes = await request(baseUrl).post('/api/search-hotels').send({
        city: 'Mumbai',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
      });

      expect(mumbaiRes.status).toBe(200);
      expect(mumbaiRes.body.data.supplier).toBe('Supplier B');
      expect(mumbaiRes.body.data.hotelId).toBe('B201');
    });

    it('returns "No hotels found" when both suppliers return empty arrays', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 20, empty: true });
      setSupplierBehaviorOverride('B', { delayMs: 20, empty: true });

      const res = await request(baseUrl).post('/api/search-hotels').send({
        city: 'Delhi',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
      });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('No hotels found');
    });

    it('retries Supplier A twice via Temporal and returns Supplier A on third attempt', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 20, failCount: 2 });
      setSupplierBehaviorOverride('B', { delayMs: 20 });

      const res = await request(baseUrl).post('/api/search-hotels').send({
        city: 'Delhi',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.supplier).toBe('Supplier A');
    });

    it('cancels a slow supplier (>5s) and returns the surviving supplier', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 8000 });
      setSupplierBehaviorOverride('B', { delayMs: 50 });

      const start = Date.now();
      const res = await request(baseUrl).post('/api/search-hotels').send({
        city: 'Delhi',
        checkIn: CHECK_IN,
        checkOut: CHECK_OUT,
      });
      const elapsed = Date.now() - start;

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.supplier).toBe('Supplier B');
      expect(elapsed).toBeLessThan(7500);
    }, 15000);

    it('cancels an in-flight workflow via POST /api/search-hotels/:workflowId/cancel and handles already-completed safely', async () => {
      setSupplierBehaviorOverride('A', { delayMs: 4000 });
      setSupplierBehaviorOverride('B', { delayMs: 4000 });

      const searchToken = 'integration-cancel-token-1';

      const searchPromise = axios.post(
        `${baseUrl}/api/search-hotels`,
        {
          city: 'Delhi',
          checkIn: CHECK_IN,
          checkOut: CHECK_OUT,
        },
        {
          headers: { 'X-Search-Token': searchToken },
          validateStatus: () => true,
        }
      );

      // Poll token endpoint until workflowId is registered
      let workflowId: string | undefined;
      for (let i = 0; i < 30; i += 1) {
        const statusRes = await request(baseUrl).get(`/api/search-hotels/by-token/${searchToken}`);
        if (statusRes.body.workflowId) {
          workflowId = statusRes.body.workflowId;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      expect(workflowId).toBeDefined();

      const cancelRes = await request(baseUrl).post(`/api/search-hotels/${workflowId}/cancel`);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.success).toBe(true);
      expect(cancelRes.body.cancelled).toBe(true);

      const searchRes = await searchPromise;
      expect(searchRes.status).toBe(499);
      expect(searchRes.data.success).toBe(false);
      expect(searchRes.data.cancelled).toBe(true);
      expect(searchRes.data.message).toBe('Search cancelled');

      // Cancelling an already-finished workflow must succeed safely without throwing
      const secondCancelRes = await request(baseUrl).post(
        `/api/search-hotels/${workflowId}/cancel`
      );
      expect(secondCancelRes.status).toBe(200);
      expect(secondCancelRes.body.alreadyCompleted).toBe(true);
    }, 20000);
  });
});
