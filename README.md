# Event Ticketing & Reservation Backend

Concurrency-safe event ticketing API built with **Node.js, TypeScript, Express, Prisma, PostgreSQL 17, Redis, and BullMQ**. Designed to eliminate overbooking, zombie unpaid reservations, promo-code over-redemption, and opaque organizer payouts/refunds.

---

## Features

- **Zero Overbooking Under Concurrency:** PostgreSQL row-level locking (`SELECT ... FOR UPDATE` inside `$transaction`) backed by database `CHECK` constraints (`sold_count + reserved_count <= capacity`).
- **VIP & Regular Ticket Tiers:** Per-tier pricing and capacity bounded by total `venueCapacity` (`sum(tiers.capacity) <= venueCapacity`).
- **Automatic Reservation Expiry:** Configurable hold TTL (default **10 minutes**) enforced by a Redis/BullMQ delayed worker, a 30-second PostgreSQL sweeper fallback, and a lazy expiration check on confirmation.
- **Promo Codes with Atomic Usage Limits:** Percentage or fixed-amount discounts, optional event scoping, expiry dates, and `FOR UPDATE` locking enforcing `used_count <= max_uses`.
- **Deterministic Refund Policy & 10% Platform Fee:**
  - `> 48 hours` before event start: **100% refund**
  - `24–48 hours` before event start: **50% refund**
  - `< 24 hours` before event start: **no self-service refund**
  - Organizer event cancellation: **100% refund** for all confirmed bookings regardless of timing
- **Organizer Earnings Summary:** Real-time per-event and aggregate reporting of sold/reserved/available tickets, gross revenue, refunds, 10% platform fee, and net payout.
- **Role-Based Auth, Validation & Docs:** Dual-token JWT auth (short-lived `accessToken` + `httpOnly` `refreshToken` rotation via `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`) with roles (`BUYER`, `ORGANIZER`, `ADMIN`), Zod request validation, Swagger/OpenAPI UI at `/api-docs`, ESLint + Prettier, and Vitest + Supertest integration tests.

---

## Setup Steps

### Prerequisites

- Node.js `>= 20` (tested on `v22.18.0`)
- `pnpm` (`>= 9`)
- Docker & Docker Compose (for PostgreSQL 17 & Redis 8.6)

### 1. Start PostgreSQL & Redis

```bash
docker compose up -d
```

### 2. Configure Environment Variables

```bash
cp .env.example .env
```

Review `.env` (defaults match `docker-compose.yml`).

### 3. Install Dependencies, Migrate & Seed

```bash
pnpm install
pnpm prisma:migrate
pnpm prisma:seed
```

### 4. Run the Server

```bash
pnpm dev
```

- API base URL: `http://localhost:5000/api`
- Health check: `http://localhost:5000/api/health`
- Swagger UI: `http://localhost:5000/api-docs`
- OpenAPI JSON: `http://localhost:5000/api-docs.json`

### Demo Seed Accounts & Promos

| Role        | Email                     | Password        |
| ----------- | ------------------------- | --------------- |
| `ADMIN`     | `admin@ticketing.dev`     | `Admin123!`     |
| `ORGANIZER` | `organizer@ticketing.dev` | `Organizer123!` |
| `BUYER`     | `buyer@ticketing.dev`     | `Buyer123!`     |

Seeded promo codes: `WELCOME20` (20% off, global, `maxUses: 10`), `VIP15` ($15.00 off, Grand Midnight Concert, `maxUses: 5`).

---

## Verification, Tests & Concurrency Proof

Run the full automated test suite (auth/RBAC, events, promos, 60-request concurrency, BullMQ + sweeper + lazy expiry, refunds, organizer summary, Swagger):

```bash
pnpm test
```

Run the standalone **60-concurrent-requests overbooking proof** script:

```bash
pnpm prove:concurrency
```

Example output:

```text
Sending 60 concurrent POST /api/bookings requests for a 20-seat VIP tier...
--- Concurrency Proof Result ---
Elapsed time      : 154ms
Total requests    : 60
Succeeded (201)   : 20
Rejected (409)    : 40
Other statuses    : 0
DB tier state     : capacity=20, reserved=20, sold=0
PASS: Zero overbooking confirmed.
```

Lint, format check, and TypeScript build:

```bash
pnpm lint
pnpm format:check
pnpm build
```

---

## Decisions

### Assumptions

- Payments are simulated through an explicit, idempotent `POST /api/bookings/:id/confirm` endpoint rather than a third-party PSP webhook.
- Seats are modeled as fungible tier quantities (`VIP`, `REGULAR`) bounded by `venueCapacity` rather than numbered seat coordinates (e.g. Row A, Seat 12).
- All monetary values are stored and calculated in integer cents to eliminate floating-point rounding drift.

### Key Engineering & Product Decisions & Why

1. **PostgreSQL `SELECT ... FOR UPDATE` + DB `CHECK` Constraints (over Redis-only counters):**
   Row-level locking in a single ACID transaction guarantees strict serialization per tier and per promo code (`TicketTier` locked before `PromoCode` to prevent deadlocks). Database `CHECK` constraints (`sold_count + reserved_count <= capacity`, `used_count <= max_uses`) provide defense-in-depth at the storage layer.
2. **10-Minute Unpaid Hold TTL + Three-Layer Expiry:**
   A 10-minute default (`RESERVATION_TTL_MINUTES=10`, configurable via `.env`) balances checkout UX with inventory turnover. Expiry is enforced via (a) BullMQ delayed jobs in Redis, (b) a 30-second PostgreSQL sweeper fallback in case Redis restarts, and (c) a lazy expiration check inside `confirmBooking` so an expired hold can never be confirmed even in the milliseconds before a worker runs.
3. **Promo Code Restoration Policy (Intentional Open Decision):**
   - **Unpaid `PENDING` -> `EXPIRED` / `CANCELLED`:** Promo usage **is restored** (`usedCount - 1`) because checkout was never completed and abandoned carts should not burn limited promo slots.
   - **Paid `CONFIRMED` -> `REFUNDED`:** Promo usage is **NOT restored**. Restoring a promo on refund would let buyers game limited campaigns (buy -> refund -> block others or reuse) and distorts promotional accounting.
4. **Time-Tiered Refund Policy & 10% Platform Fee Accounting:**
   - Buyers get **100%** (>48h), **50%** (24–48h), or **0%** (<24h); organizer event cancellations always refund **100%**.
   - The **10% platform fee** is calculated on **retained net sales** (`totalAmountCents - refundedCents`), guaranteeing `refundedCents + platformFeeCents + organizerNetCents === totalAmountCents` on every booking (including partial 50% refunds).
5. **Express Layered Monolith over NestJS:**
   Chosen for explicit transaction boundaries, minimal boilerplate, and fast live inspection/modification during walkthroughs.

### What I Would Improve With More Time

- Add a payment intent / webhook abstraction with persisted `Idempotency-Key` headers for real PSP integration (Stripe/SSLCommerz).
- Add per-user active `PENDING` reservation limits (e.g., max 2 concurrent holds per user per event) to mitigate intentional inventory hoarding.
- Emit structured JSON logs (Pino) with request correlation IDs and OpenTelemetry metrics for lock wait times and expiry lag.
- Add GitHub Actions CI running Postgres + Redis service containers, lint, typecheck, and the full test suite on every push.
