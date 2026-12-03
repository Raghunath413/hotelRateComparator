# Hotel Rate Comparator Using Temporal Workflows

## 1. Project Overview

**Hotel Rate Comparator** is a full-stack TypeScript application that searches hotel rates across two independent mock suppliers (**Supplier A** and **Supplier B**) using **Temporal.io** workflows for reliable, fault-tolerant orchestration.

Both suppliers are queried concurrently in parallel, guarded by a strict 5-second per-supplier deadline, automatic retries with exponential backoff, cooperative cancellation, malformed-payload isolation, and deterministic cheapest-rate selection.

---

## 2. Features

- **Parallel Supplier Orchestration**: Executes Supplier A and Supplier B Temporal activities concurrently via `Promise.allSettled`.
- **5-Second Per-Supplier Deadline**: Uses deterministic Temporal workflow timers (`sleep`) and isolated `CancellationScope`s to cancel any supplier exceeding 5 seconds while preserving the other supplier's valid response.
- **Automatic Retry Policy**: Retries transient supplier failures (HTTP 5xx, network errors, timeouts) up to 3 attempts with exponential backoff (`500ms`, backoff coefficient `2`) while failing fast on non-retryable errors (`VALIDATION_ERROR`, `MALFORMED_RESPONSE`, `CLIENT_ERROR`).
- **Deterministic Cheapest-Rate Selection**: Compares valid hotels across suppliers, selects the lowest price, and breaks ties deterministically in favor of **Supplier A**.
- **Partial Failure & Empty Response Resilience**: Survives single-supplier failures, malformed JSON, invalid hotel items, or empty responses; distinguishes `"No hotels found"` from supplier outages.
- **End-to-End Workflow Cancellation**: Supports cancelling an in-flight search from the React UI or API (`POST /api/search-hotels/:workflowId/cancel`), propagating cancellation cooperatively to active HTTP requests via Temporal heartbeats and `AbortSignal`.
- **Live Search Progress**: Queries the running Temporal workflow (`getSearchProgress`) so the frontend shows the active workflow ID and per-supplier status in real time.
- **Configurable Mock Suppliers**: Supports normal, delayed, >5s slow, HTTP 500, empty array, network reset, malformed JSON, and transient fail-N-times behaviors through environment variables without changing source code.

---

## 3. Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite, Axios, Responsive CSS |
| **Backend** | Node.js, TypeScript, Express.js, Axios, dotenv, cors |
| **Workflow Engine** | Temporal.io TypeScript SDK (`@temporalio/client`, `@temporalio/worker`, `@temporalio/workflow`, `@temporalio/activity`, `@temporalio/common`) |
| **Testing** | Jest, ts-jest, `@temporalio/testing`, Supertest |

---

## 4. Architecture

The system separates the React UI, Express API server, Temporal Worker, Temporal Server, and the two independent mock supplier endpoints into clean, decoupled components:

```mermaid
flowchart LR
    UI["React Frontend (Vite :3000)"] -->|POST /api/search-hotels| API["Express API Server (:5000)"]
    UI -->|GET /api/search-hotels/by-token/:token| API
    UI -->|POST /api/search-hotels/:workflowId/cancel| API

    API -->|Start / Query / Cancel Workflow| TS["Temporal Server (:7233)"]
    TS -->|Poll Task Queue: hotel-search-queue| WK["Temporal Worker Process"]

    WK -->|Execute in Parallel| ACT_A["Activity: fetchSupplierAHotels"]
    WK -->|Execute in Parallel| ACT_B["Activity: fetchSupplierBHotels"]

    ACT_A -->|GET /supplierA/hotels| SUP_A["Mock Supplier A"]
    ACT_B -->|GET /supplierB/hotels| SUP_B["Mock Supplier B"]
```

---

## 5. Folder Structure

```text
hotel-rate-comparator/
├── backend/
│   ├── src/
│   │   ├── activities/
│   │   │   └── supplier.activities.ts   # Cooperative cancellable HTTP activities + heartbeats
│   │   ├── config/
│   │   │   └── env.ts                   # Environment configuration & supplier behavior loader
│   │   ├── routes/
│   │   │   ├── hotel.routes.ts          # /api/search-hotels, /cancel, /by-token, /health
│   │   │   └── supplier.routes.ts       # /supplierA/hotels and /supplierB/hotels
│   │   ├── services/
│   │   │   ├── supplier.service.ts      # Deterministic mock datasets & failure simulation
│   │   │   └── temporal.service.ts      # Temporal Client wrapper & error mapping
│   │   ├── types/
│   │   │   └── hotel.types.ts           # Shared backend TypeScript interfaces
│   │   ├── utils/
│   │   │   └── hotel.utils.ts           # Input validation, payload sanitization, cheapest selector
│   │   ├── workflows/
│   │   │   └── hotel.workflow.ts        # Deterministic Temporal workflow & deadline orchestration
│   │   ├── app.ts                       # Express app factory
│   │   ├── server.ts                    # Express HTTP server entrypoint
│   │   └── worker.ts                    # Dedicated Temporal Worker process
│   ├── tests/
│   │   ├── unit/
│   │   │   └── hotel.utils.test.ts      # Unit tests for validation & rate comparison
│   │   ├── workflows/
│   │   │   └── hotel.workflow.test.ts   # 14 Temporal time-skipping workflow tests
│   │   └── integration/
│   │       └── api.integration.test.ts  # Supertest + Local Temporal end-to-end tests
│   ├── jest.config.js
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── HotelResultCard.tsx
│   │   │   ├── SearchForm.tsx
│   │   │   └── SearchProgressCard.tsx
│   │   ├── services/
│   │   │   └── hotelApi.ts              # Axios client & error parser
│   │   ├── styles/
│   │   │   └── app.css                  # Responsive UI styling
│   │   ├── types/
│   │   │   └── hotel.types.ts
│   │   ├── utils/
│   │   │   └── validation.ts
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   └── vite-env.d.ts
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   └── vite.config.ts
├── .env.example
├── .gitignore
├── docker-compose.yml
├── package.json
└── README.md
```

---

## 6. Prerequisites

- **Node.js** >= 20.3.0 (tested on Node v22.20.0)
- **npm** >= 10
- **Temporal Development Server** via either:
  - [Temporal CLI](https://docs.temporal.io/cli) (`temporal server start-dev`), **or**
  - **Docker** + Docker Compose (using the included `docker-compose.yml`)

---

## 7. Installation Instructions

From the `hotel-rate-comparator/` root directory:

```bash
npm run install:all
```

Or install each package individually:

```bash
cd backend && npm install
cd ../frontend && npm install
```

---

## 8. Environment Configuration

Copy `.env.example` to `.env` at the project root:

```bash
cp .env.example .env
```

Default environment variables:

```env
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:3000

TEMPORAL_ADDRESS=localhost:7233
TEMPORAL_NAMESPACE=default
TEMPORAL_TASK_QUEUE=hotel-search-queue

SUPPLIER_A_URL=http://localhost:5000/supplierA/hotels
SUPPLIER_B_URL=http://localhost:5000/supplierB/hotels

SUPPLIER_A_DELAY_MS=500
SUPPLIER_B_DELAY_MS=1000
SUPPLIER_A_FAILURE=false
SUPPLIER_B_FAILURE=false
SUPPLIER_A_EMPTY=false
SUPPLIER_B_EMPTY=false
SUPPLIER_A_NETWORK_ERROR=false
SUPPLIER_B_NETWORK_ERROR=false
SUPPLIER_A_MALFORMED=false
SUPPLIER_B_MALFORMED=false
SUPPLIER_A_FAIL_COUNT=0
SUPPLIER_B_FAIL_COUNT=0

SUPPLIER_DEADLINE_MS=5000
ACTIVITY_START_TO_CLOSE_TIMEOUT_MS=10000
RETRY_INITIAL_INTERVAL_MS=500
RETRY_BACKOFF_COEFFICIENT=2
RETRY_MAX_ATTEMPTS=3

VITE_API_BASE_URL=http://localhost:5000
```

---

## 9. How to Start Temporal

### Option A: Bundled Local Temporal Dev Server (No extra install needed)

From `hotel-rate-comparator/`:

```bash
npm run dev:temporal
```

- Temporal gRPC endpoint: `localhost:7233`
- Temporal Web UI: `http://127.0.0.1:8233`

### Option B: Temporal CLI (if installed globally)

```bash
temporal server start-dev
```

- Temporal gRPC endpoint: `localhost:7233`
- Temporal Web UI: `http://localhost:8233`

### Option C: Docker Compose

```bash
docker compose up -d
```

---

## 10. How to Start the Backend

In a dedicated terminal from `hotel-rate-comparator/`:

```bash
npm run dev:backend
```

The Express server listens on `http://localhost:5000`.

---

## 11. How to Start the Temporal Worker

In a **separate** terminal from `hotel-rate-comparator/`:

```bash
npm run dev:worker
```

The worker connects to `TEMPORAL_ADDRESS` and polls the `hotel-search-queue` task queue.

---

## 12. How to Start the Frontend

In a third terminal from `hotel-rate-comparator/`:

```bash
npm run dev:frontend
```

Open `http://localhost:3000` in your browser.

---

## 13. How to Run Tests

Run all unit, Temporal workflow, and API integration tests:

```bash
npm test
```

Run individual test suites from `backend/`:

```bash
npm run test:unit
npm run test:workflows
npm run test:integration
```

Build and typecheck both frontend and backend from the root:

```bash
npm run typecheck
npm run build
```

---

## 14. API Documentation

### `GET /api/health`

Checks backend and Temporal server connectivity.

**Response (`200 OK`):**
```json
{
  "status": "ok",
  "service": "hotel-rate-comparator-backend",
  "temporalConnected": true,
  "timestamp": "2026-12-03T12:00:00.000Z"
}
```

### `POST /api/search-hotels`

Starts `hotelSearchWorkflow`, waits for completion, and returns the cheapest valid hotel.

**Request:**
```json
{
  "city": "Delhi",
  "checkIn": "2026-12-10",
  "checkOut": "2026-12-15"
}
```

**Success Response (`200 OK`):**
```json
{
  "success": true,
  "workflowId": "hotel-search-7d3f9f60-1c42-4c0f-9a25-7d89f2e12345",
  "data": {
    "hotelId": "H101",
    "name": "Grand Palace Hotel",
    "price": 5400,
    "currency": "INR",
    "supplier": "Supplier A"
  }
}
```

**No Hotels Found (`404 Not Found`):**
```json
{
  "success": false,
  "workflowId": "hotel-search-...",
  "message": "No hotels found"
}
```

**Workflow Cancelled (`499`):**
```json
{
  "success": false,
  "workflowId": "hotel-search-...",
  "cancelled": true,
  "message": "Search cancelled"
}
```

**Validation Error (`400 Bad Request`):**
```json
{
  "success": false,
  "message": "City is required and cannot be empty.",
  "errors": ["City is required and cannot be empty."]
}
```

### `POST /api/search-hotels/:workflowId/cancel`

Requests cancellation of an active Temporal workflow. Handles already-completed workflows safely.

**Response (`200 OK`):**
```json
{
  "success": true,
  "workflowId": "hotel-search-...",
  "cancelled": true,
  "alreadyCompleted": false,
  "status": "RUNNING",
  "message": "Search cancellation requested"
}
```

### `GET /api/search-hotels/by-token/:token`

Used by the frontend during an in-flight search to discover the backend-generated `workflowId` and live workflow progress (`getSearchProgress` query).

### `GET /supplierA/hotels` & `GET /supplierB/hotels`

Mock supplier endpoints accepting query parameters `city`, `checkIn`, and `checkOut`.

**Example:** `GET /supplierA/hotels?city=Delhi&checkIn=2026-12-10&checkOut=2026-12-15`

```json
[
  {
    "hotelId": "H101",
    "name": "Grand Palace Hotel",
    "price": 5400,
    "currency": "INR"
  },
  {
    "hotelId": "H102",
    "name": "City Comfort Inn",
    "price": 6240,
    "currency": "INR"
  }
]
```

---

## 15. Supplier Mock Behavior Configuration

Control Supplier A and Supplier B behavior in `.env` (restart backend to apply):

| Scenario | Environment Variables |
| --- | --- |
| Normal response | `SUPPLIER_A_DELAY_MS=500`, `SUPPLIER_A_FAILURE=false` |
| Delayed (>5s deadline) | `SUPPLIER_A_DELAY_MS=7000` |
| Server Error (HTTP 500) | `SUPPLIER_A_FAILURE=true` |
| Empty response (`[]`) | `SUPPLIER_A_EMPTY=true` |
| Network socket failure | `SUPPLIER_A_NETWORK_ERROR=true` |
| Malformed JSON payload | `SUPPLIER_B_MALFORMED=true` |
| Fail twice then succeed | `SUPPLIER_A_FAIL_COUNT=2` |

---

## 16. Temporal Workflow and Retry Explanation

1. **Determinism**: `hotelSearchWorkflow` lives in `backend/src/workflows/hotel.workflow.ts` and uses only `@temporalio/workflow` primitives (`proxyActivities`, `sleep`, `CancellationScope`, `defineQuery`) plus pure deterministic utilities in `hotel.utils.ts`. No Node I/O, timers, or HTTP clients are imported inside workflow code.
2. **Parallelism & Isolation**: Both `fetchSupplierAHotels` and `fetchSupplierBHotels` are launched concurrently inside independent `executeSupplierWithDeadline` wrappers and awaited via `Promise.allSettled`.
3. **5-Second Deadline**: Each supplier runs inside its own cancellable `CancellationScope` raced against a deterministic `sleep(5000)`. If a supplier exceeds 5 seconds, its child `CancellationScope` is cancelled without cancelling the sibling supplier or the parent workflow.
4. **Retries**: Activities use `initialInterval: 500ms`, `backoffCoefficient: 2`, `maximumAttempts: 3`, `startToCloseTimeout: 10000ms`, and `heartbeatTimeout: 1000ms`. Non-retryable errors (`VALIDATION_ERROR`, `MALFORMED_RESPONSE`, `CLIENT_ERROR`) bypass retries immediately.

---

## 17. Cancellation Implementation

- Activities emit periodic heartbeats (`ctx.heartbeat`) every `200ms` (with `heartbeatTimeout: 1000ms` and `defaultHeartbeatThrottleInterval: 250ms` on the worker) so Temporal Server delivers cancellation signals without waiting for the 10-second activity timeout.
- `ctx.cancellationSignal` is passed directly to `axios.get(..., { signal })`, immediately aborting the underlying HTTP request when cancelled and throwing `CancelledFailure`.
- The workflow checks `CancellationScope.current().consideredCancelled` so external workflow cancellation is never swallowed or disguised as a supplier failure.
- The backend API also detects unexpected HTTP client disconnections (`res.on('close')` when `!res.writableEnded`) and safely attempts cancellation without failing if the workflow already completed.

---

## 18. Known Limitations and Assumptions

- **Temporal Server Required at Runtime**: Running the full application locally requires a Temporal dev server (`temporal server start-dev` or Docker Compose). All automated tests run self-contained using `@temporalio/testing` (`TestWorkflowEnvironment.createTimeSkipping()` and `createLocal()`).
- **Currency Normalization**: Mock suppliers return rates in `INR`. Multi-currency FX conversion is out of scope for the current comparator; prices are compared numerically as returned.
- **In-Memory Token Registry**: The `X-Search-Token` to `workflowId` lookup map used for live frontend progress polling lives in backend memory and evicts entries 15 seconds after search completion.
- **Jest VM Modules Flag**: `@temporalio/worker`'s dynamic workflow bundler requires Node's `--experimental-vm-modules` flag when invoked under Jest (already configured in `backend/package.json`'s `test` scripts).
