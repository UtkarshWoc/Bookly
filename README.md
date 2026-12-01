# Bookly 🎟️

**Event ticket booking built as loosely coupled microservices.** Browse events, pick the exact seats you want on a live seat map, hold them for five minutes, pay, and get a ticket. Under the hood the project uses an nginx API gateway, REST and gRPC, Redis in five different roles, and per-service MongoDB databases.

![stack](https://img.shields.io/badge/gateway-nginx-009639) ![stack](https://img.shields.io/badge/services-Node.js%20%2B%20Express-339933) ![stack](https://img.shields.io/badge/RPC-gRPC-244c5a) ![stack](https://img.shields.io/badge/cache%20%2F%20locks-Redis-dc382d) ![stack](https://img.shields.io/badge/DB-MongoDB-47a248) ![stack](https://img.shields.io/badge/frontend-Next.js-000000)

---

## Current status

This is the current repository and deployment snapshot as of **2026-12-01**.

| Area | Status |
| --- | --- |
| Codebase | Microservices monorepo on the `main` branch with Docker Compose, Kubernetes manifests, CI, smoke tests and a Next.js frontend. |
| Live frontend | [https://bookly-drab.vercel.app](https://bookly-drab.vercel.app) on Vercel, rooted at `frontend/`. |
| Live backend | Low-cost AWS EC2 deployment at `18.206.171.248`, running the Compose stack behind the nginx `api-gateway`. |
| Public API | `http://18.206.171.248/api/...`; the Vercel app proxies its same-origin `/api/*` requests to this gateway. |
| Runtime footprint | One `t3.small` EC2 instance, one booking replica, local Docker MongoDB and Redis; this is intentionally a low-cost, single-host deployment. |
| High availability | Not enabled: there is currently no AWS API Gateway, Application Load Balancer, target group, Auto Scaling Group or per-service compute. |
| MongoDB Atlas | Supported by setting `MONGO_URI`, but the EC2 Atlas cutover is not verified in this snapshot. The deployed bootstrap path currently provisions local MongoDB. |
| Payments | Mock payments are available by default; the AWS deployment was configured for Razorpay test mode. Never commit payment keys or webhook secrets. |
| Google authentication | Not implemented; the current authentication flow is email/password plus JWT-backed sessions. |

The deployed AWS host is ephemeral because it does not use an Elastic IP. If the instance is stopped and started, update the frontend gateway environment variable and any DNS or allowlists that reference its public IP.

## Table of contents

1. [Current status](#current-status)
2. [Quick start](#quick-start)
3. [Architecture](#architecture)
4. [The services](#the-services)
5. [Where each technology is used](#where-each-technology-is-used)
6. [Booking a seat, step by step](#booking-a-seat-step-by-step)
7. [API reference](#api-reference)
8. [Project structure](#project-structure)
9. [Configuration (`.env`)](#configuration-env)
10. [Testing](#testing)
11. [Local development without Docker](#local-development-without-docker)
12. [Deployment](#deployment)
13. [Design decisions and trade-offs](#design-decisions-and-trade-offs)
14. [Troubleshooting](#troubleshooting)

---

## Quick start

**Prerequisites:** Docker Desktop (Compose v2) and Node.js 20+. Node is only needed for the test scripts.

```bash
git clone https://github.com/UtkarshWoc/Bookly.git
cd Bookly
cp .env.example .env          # then set a long random JWT_SECRET
docker compose up -d --build  # first build takes a few minutes
```

| What | URL |
| --- | --- |
| Web app | http://localhost:8080 (or https://localhost:8443 with TLS) |
| API explorer (try every endpoint) | http://localhost:8080/explorer |
| REST API (through the gateway) | http://localhost:8080/api/... |
| gRPC proxy to seat-service (dev only, loopback) | `127.0.0.1:9090` |

**Demo accounts and cards**

These credentials and test cards are documented development defaults. `ADMIN_PASSWORD` and `JWT_SECRET` must be changed before running anywhere other than a local development machine. The bootstrap admin password is only applied when the account is created; changing `ADMIN_PASSWORD` later does not automatically change an existing account.

| | |
| --- | --- |
| Admin login | `admin@bookly.dev` / `Admin@12345` (from `.env`, created on first start) |
| Card that succeeds | `4242 4242 4242 4242`, any future expiry, any CVC |
| Card that is declined | `4000 0000 0000 0002` |

Eight sample events are seeded automatically (`SEED_EVENTS=true`). For a production catalog, set `SEED_EVENTS=false` after the initial demo data has been created.

The payment provider is selected by `PAYMENT_PROVIDER`:

- `mock` uses the documented test cards and is the default when Razorpay credentials are absent.
- `razorpay` uses Razorpay Checkout and requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`.
- `auto` selects Razorpay when both Razorpay API credentials are present, otherwise it falls back to mock payments.

---

## Architecture

```mermaid
flowchart TB
    Browser["Browser<br/>(Next.js app)"]

    subgraph GW["api-gateway (nginx)"]
        direction LR
        R[routing] --- A[auth_request] --- RL[rate limits] --- C[proxy_cache] --- LB[load balancing]
    end

    Browser -- "HTTP :8080" --> GW

    GW -- "/" --> FE[frontend<br/>Next.js]
    GW -- "/api/auth" --> AUTH[auth-service<br/>REST]
    GW -- "/api/events, /api/admin" --> EVT[event-service<br/>REST]
    GW -- "/api/bookings, /api/availability" --> BK1[booking-service #1<br/>REST]
    GW -- round-robin --> BK2[booking-service #2<br/>REST]
    GW -- "/api/notifications" --> NTF[notification-service<br/>REST]

    BK1 & BK2 -- "gRPC" --> SEAT[seat-service<br/>gRPC only, internal]
    BK1 & BK2 -- "REST GET /events/:id" --> EVT
    BK1 & BK2 -. "Pub/Sub booking.*" .-> NTF

    AUTH --> R0[(Redis db0<br/>JWT blacklist)]
    EVT --> R1[(Redis db1<br/>cache-aside)]
    SEAT --> R2[(Redis db2<br/>seat locks)]
    BK1 & BK2 --> R3[(Redis db3<br/>idempotency keys)]

    AUTH --> M1[(Mongo<br/>bookly_auth)]
    EVT --> M2[(Mongo<br/>bookly_events)]
    SEAT --> M3[(Mongo<br/>bookly_seats)]
    BK1 & BK2 --> M4[(Mongo<br/>bookly_bookings)]
    NTF --> M5[(Mongo<br/>bookly_notifications)]
```

- **Only the gateway is published to the host.** Every service sits on the private Docker network, which is why services can trust the `X-User-Id` header the gateway forwards.
- **Each service owns its data.** It has its own logical MongoDB database and its own Redis database index. No service ever reads another service's tables.
- **Services talk through contracts only:** a REST URL, the `proto/seat.proto` file, or a Pub/Sub message shape. There is no shared code library, and each service builds and deploys independently.

---

## The services

| Service | Protocol | Responsibility | Storage |
| --- | --- | --- | --- |
| **api-gateway** | HTTP, HTTP/2 | Single entry point: routing, JWT check via `auth_request`, rate limiting, response caching, load balancing, JSON error pages | nginx disk cache |
| **auth-service** | REST | Register, login, issue JWTs, `/verify` for nginx, logout via a token blacklist, bootstrap admin | Mongo `bookly_auth` + Redis db0 |
| **event-service** | REST | Event catalog (list, search, filter, detail), admin create/update/delete, seed data | Mongo `bookly_events` + Redis db1 cache |
| **seat-service** | **gRPC only** | Lock, confirm and release seats; seat map. Not reachable from outside | Redis db2 locks + Mongo `bookly_seats` (sold seats) |
| **booking-service** ×2 by default | REST | Orchestrates hold → pay → confirm, calls seat-service over gRPC, supports mock or Razorpay payment, compensation, idempotency | Mongo `bookly_bookings` + Redis db3 |
| **notification-service** | REST + Pub/Sub | Subscribes to `booking.*` events, stores in-app notifications, logs simulated emails | Mongo `bookly_notifications` |
| **frontend** | HTTP | Next.js app: events, seat map, checkout, tickets, admin, API explorer | — |

---

## Where each technology is used

### nginx ([`api-gateway/templates/default.conf.template`](api-gateway/templates/default.conf.template))

| Feature | How |
| --- | --- |
| Routing | `/api/auth/*` → auth, `/api/events*` and `/api/admin/*` → event, `/api/bookings*` and `/api/availability/*` → booking, `/api/notifications*` → notification, `/` → frontend |
| Auth offloading | `auth_request /_auth_verify` calls auth-service `/verify`; `auth_request_set` copies `X-User-Id` / `X-User-Role` into the upstream request. Downstream services never parse a JWT. Public routes **blank** those headers so clients can't spoof them |
| Rate limiting | `limit_req` at 5 req/min per IP on login/register (regex location, so `/LOGIN/` can't bypass it) and 20 req/s on booking routes. Exceeding it returns a JSON 429 |
| Response caching | `proxy_cache` on public `GET /api/events*` for 15s with `proxy_cache_lock` and stale-while-revalidate. Exposed as the `X-Gateway-Cache: HIT/MISS` header |
| Load balancing | `upstream booking_service` resolves to both replicas, round-robin with `max_fails`/`fail_timeout`. The replica that answered is shown in the `X-Served-By` header |
| gRPC proxying | A second `server` with `http2 on` and `grpc_pass` to seat-service, bound to `127.0.0.1:9090` for tooling only |

The config is a **template**. nginx's entrypoint fills in ports, rate limits and cache TTLs from the same root `.env` with `envsubst`.

### Redis: five different roles

| # | Database | Job | Where | Keys / Channels |
| --- | --- | --- | --- | --- |
| 1 | db0 | **JWT blacklist** (logout) | auth-service | `jwt:blacklist:{jti}` with TTL equal to the token's remaining lifetime |
| 2 | db1 | **Cache-aside** for event detail | event-service | `event:{id}` with TTL. Deleted on admin update/delete. Exposed as the `X-Cache: HIT/MISS` header |
| 3 | db2 | **Distributed seat lock** | seat-service | `SET seat:{eventId}:{seatNo} {userId} NX EX 300`. Two users can't hold the same seat, and abandoned holds expire on their own. Release is a Lua compare-and-delete so you can only free your own lock |
| 4 | db3 | **Idempotency keys** | booking-service | `idem:{user}:{route}:{key}`, so a retried `POST /bookings` or `/pay` replays the first response instead of creating a duplicate or charging twice. Shared by both replicas |
| 5 | db4 | **Streams event bus** | notification-service | Producer (`XADD`) to `bookly.bookings.stream`; consumer group `notification-workers` (`XREADGROUP` + `XAUTOCLAIM` + `XACK`) for at-least-once delivery |

### gRPC ([`proto/seat.proto`](proto/seat.proto))

```proto
service SeatService {
  rpc LockSeats(LockRequest)       returns (LockResponse);
  rpc ConfirmSeats(ConfirmRequest) returns (ConfirmResponse);
  rpc ReleaseSeats(ReleaseRequest) returns (ReleaseResponse);
  rpc GetSeatMap(SeatMapRequest)   returns (SeatMapResponse);
}
```

- **booking-service is the client** ([`clients/seat.client.js`](services/booking-service/src/clients/seat.client.js)). Every call has a **deadline** (`GRPC_DEADLINE_MS`) and up to `GRPC_MAX_RETRIES` **retries with exponential backoff** on `UNAVAILABLE` and `DEADLINE_EXCEEDED`. Retrying is safe because every RPC is idempotent. If seat-service is down, the user gets a clean `503` instead of a hang.
- Stubs are generated from the `.proto` at runtime with `@grpc/proto-loader`. The `.proto` reaches both images through a Docker Compose `additional_contexts` entry, so it is the only artifact the two services share.

---

## Booking a seat, step by step

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant G as nginx gateway
    participant A as auth-service
    participant B as booking-service
    participant E as event-service
    participant S as seat-service (gRPC)
    participant R as Redis
    participant N as notification-service

    U->>G: POST /api/auth/login
    G->>A: (rate limited) /login
    A-->>U: JWT

    U->>G: GET /api/events/42
    Note over G: proxy_cache HIT? → return
    G->>E: /events/42 → Redis event:42 → Mongo on miss

    U->>G: POST /api/bookings {eventId, seats} + Bearer + Idempotency-Key
    G->>A: auth_request /verify
    A-->>G: 200 + X-User-Id
    G->>B: forward with X-User-Id (round-robin replica)
    B->>R: claim idempotency key
    B->>E: GET /events/42 (price, layout)
    B->>S: LockSeats
    S->>R: SET seat:42:A1 user NX EX 300 (per seat)
    alt any seat taken
        S->>R: release the ones it got
        B-->>U: 409 failedSeats
    else all locked
        B-->>U: 201 booking PENDING (hold expires in 5 min)
    end

    U->>G: POST /api/bookings/:id/pay {card}
    G->>B: (auth_request again)
    B->>B: mock payment
    alt approved
        B->>S: ConfirmSeats → Mongo booked seats, delete locks
        B->>R: PUBLISH booking.confirmed
        B-->>U: 200 CONFIRMED
    else declined
        B->>S: ReleaseSeats (compensation)
        B->>R: PUBLISH booking.failed
        B-->>U: 402 FAILED
    end
    R-->>N: booking.* → store notification
```

If the user never pays, nothing needs cleaning up. The Redis lock expires after `SEAT_LOCK_TTL_SECONDS`, and the booking is marked `EXPIRED` the next time it is read.

**Booking states:** `PENDING` → `CONFIRMED` | `FAILED` | `CANCELLED` | `EXPIRED`

**Abuse protection:** at most `MAX_ACTIVE_HOLDS_PER_USER` unpaid holds, and at most `MAX_SEATS_PER_BOOKING` seats held per event. Hold creation is serialized per user with a short Redis mutex, so parallel requests can't slip past those limits.

---

## API reference

All routes are relative to `http://localhost:8080/api` locally. In the current deployment, use the Vercel origin (`https://bookly-drab.vercel.app/api`) for browser requests or the EC2 gateway (`http://18.206.171.248/api`) for direct smoke tests. Access levels:

- **Public:** no token needed.
- **User:** `Authorization: Bearer <jwt>`, verified by nginx.
- **Admin:** a user token whose role is `admin`.

The **API explorer** at `/explorer` lets you call each of these from the browser and highlights the interesting headers.

### auth-service

| Method | Path | Access | Status | Description |
| --- | --- | --- | --- | --- |
| POST | `/auth/register` | Public | 201 | `{ name, email, password }` → `{ user, token, expiresAt }` (rate limited) |
| POST | `/auth/login` | Public | 200 | `{ email, password }` → `{ user, token, expiresAt }` (5/min per IP) |
| GET | `/auth/me` | User | 200 | Current profile `{ user }` |
| GET | `/auth/verify` | User | 200 | Used by nginx; returns `X-User-Id`, `X-User-Role` headers |
| POST | `/auth/logout` | User | 200 | Blacklists the token in Redis until it expires: `{ message, revokedForSeconds }` |

### event-service

| Method | Path | Access | Status | Description |
| --- | --- | --- | --- | --- |
| GET | `/events` | Public | 200 | Query: `q, category, city, upcoming (true), page, limit (≤50)` → `{ data, pagination }` |
| GET | `/events/categories` | Public | 200 | List available categories: `{ categories }` |
| GET | `/events/:id` | Public | 200 | `{ event }` + `X-Cache` (Redis), `X-Gateway-Cache` (nginx) headers |
| POST | `/admin/events` | Admin | 201 | Create event: `{ title, description, category, venue, city, startsAt, price, currency, layout: { rows, seatsPerRow } }` |
| PATCH | `/admin/events/:id` | Admin | 200 | Partial update; invalidates Redis cache: `{ event }` |
| DELETE | `/admin/events/:id` | Admin | 204 | Delete event (empty body) |

### booking-service

| Method | Path | Access | Status | Description |
| --- | --- | --- | --- | --- |
| GET | `/availability/:eventId` | Public | 200 | `{ eventId, lockedSeats, bookedSeats, lockTtlSeconds }`, never cached |
| GET | `/bookings` | User | 200 | Your bookings: `{ data }` |
| GET | `/bookings/payment-config` | User | 200 | Active checkout provider and, for Razorpay, the public key ID |
| POST | `/bookings` | User | 201 | Hold seats: `{ eventId, seats: ["A1","A2"] }` → `PENDING`. Supports `Idempotency-Key` |
| GET | `/bookings/:id` | User | 200 | One booking: `{ booking }` (only your own, 404 otherwise) |
| POST | `/bookings/:id/pay` | User | 200 / 402 | `{ cardHolder, cardNumber, expiry: "MM/YY", cvc }` → `CONFIRMED`, or 402 if declined. Supports `Idempotency-Key` |
| POST | `/bookings/:id/razorpay/order` | User | 200 | Create a Razorpay order for a pending booking. Supports `Idempotency-Key` |
| POST | `/bookings/:id/razorpay/verify` | User | 200 | Verify and capture a Razorpay Checkout payment. Supports `Idempotency-Key` |
| POST | `/bookings/:id/cancel` | User | 200 | Release a pending hold: `{ booking }`. Supports `Idempotency-Key` |

### notification-service

| Method | Path | Access | Status | Description |
| --- | --- | --- | --- | --- |
| GET | `/notifications` | User | 200 | `{ data, unread }` |
| POST | `/notifications/read-all` | User | 200 | Mark all read: `{ updated }` |
| PATCH | `/notifications/:id/read` | User | 200 | Mark one read: `{ notification }` |

### api-gateway

| Method | Path | Access | Status | Description |
| --- | --- | --- | --- | --- |
| GET | `/health` | Public | 200 | Gateway liveness probe: `{"service":"api-gateway","status":"ok"}` |
| POST | `/webhooks/razorpay` | Razorpay | 200 | Server-to-server webhook; booking-service verifies `X-Razorpay-Signature` with `RAZORPAY_WEBHOOK_SECRET` |

### Errors

Every service and the gateway return the same shape:

```json
{ "error": { "status": 409, "message": "Some seats were just taken by someone else", "details": { "failedSeats": ["A2"] } } }
```

| Status | Meaning |
| --- | --- |
| 400 | Validation failed (`details` lists each field) |
| 401 | Missing, invalid, expired or revoked token (answered by nginx) |
| 402 | Payment declined (seats released) |
| 403 | Not allowed (e.g. non-admin, or a write to `/api/events`) |
| 404 | Not found |
| 409 | Seat conflict, wrong booking state, or a request already in flight |
| 422 | `Idempotency-Key` reused with a different body |
| 429 | Rate limit or hold limit reached |
| 503 | A dependency (seat-service, event catalog) is unavailable |

---

## Project structure

```text
Bookly/
├── .env.example                 # the single source of configuration (copy to .env)
├── docker-compose.yml           # whole stack; every value comes from .env
├── proto/
│   └── seat.proto               # gRPC contract between booking-service and seat-service
├── api-gateway/                 # nginx
│   ├── templates/default.conf.template
│   └── snippets/                # proxy-common.conf, auth-required.conf
├── services/
│   ├── auth-service/
│   ├── event-service/
│   ├── seat-service/
│   ├── booking-service/
│   └── notification-service/
├── frontend/                    # Next.js app (all UI code lives here)
└── scripts/
    ├── smoke-test.js            # end-to-end test through the gateway
    └── seat-race/               # 50 concurrent LockSeats for one seat
```

### Inside every backend service (MVC)

```text
services/<name>-service/
├── Dockerfile
├── package.json
└── src/
    ├── server.js          # bootstrap: connect DB/Redis, start server, graceful shutdown
    ├── app.js             # express app: security headers, parsers, routes, error handler
    ├── config/            # env parsing (reads root .env), database, redis
    ├── models/            # Mongoose schemas                     (M)
    ├── controllers/       # HTTP/gRPC in → service call → out    (C)
    ├── routes/            # URL → middleware → controller        (routing)
    ├── services/          # business logic
    ├── middlewares/       # validate, auth/identity, idempotency, errors
    ├── validators/        # zod request schemas
    ├── clients/           # (booking) outbound gRPC/REST clients
    ├── subscribers/       # (notification) Redis Pub/Sub consumers
    └── utils/             # ApiError, logger
```

The "view" in MVC is JSON. The UI lives entirely in `frontend/`:

```text
frontend/src/
├── app/            # routes: /, /events/[id], /bookings, /bookings/[id], /login, /register, /admin, /explorer
├── components/     # ui/, layout/, events/, seats/, booking/, admin/, explorer/, auth/
├── context/        # AuthContext (session), ToastContext
├── hooks/          # useCountdown, useRequireAuth
└── lib/
    ├── api/        # client.js + one module per backend service
    ├── endpoints.js# catalog that powers the API explorer
    ├── format.js
    └── seats.js
```

---

## Configuration (`.env`)

There is **one** `.env` at the repository root. Docker Compose reads it for `${VAR}` interpolation and passes it to every container as its `env_file`. nginx renders its config from it. When run outside Docker, each Node service and the Next.js config load the same file by path. `.env` is git-ignored; `.env.example` is the committed template.

| Group | Variable | Default | Description |
| --- | --- | --- | --- |
| General | `COMPOSE_PROJECT_NAME` | `bookly` | Project prefix for containers and network |
| General | `NODE_ENV` | `production` | Node environment |
| General | `LOG_LEVEL` | `info` | Logger verbosity |
| Gateway | `GATEWAY_PORT` | `8080` | Host port mapped to nginx port 80 |
| Gateway | `GATEWAY_HTTPS_PORT` | `8443` | Host port mapped to nginx TLS port 443 |
| Gateway | `TLS_CERT_PATH` | `/etc/nginx/certs/tls.crt` | Certificate path inside the gateway container |
| Gateway | `TLS_KEY_PATH` | `/etc/nginx/certs/tls.key` | Private-key path inside the gateway container |
| Gateway | `INTERNAL_GATEWAY_SECRET` | — | Shared secret proving internal service calls came through nginx; generated by the AWS bootstrap |
| Gateway | `CORS_ORIGIN` | empty | Optional exact browser origin for CORS; do not use `*` with credentials |
| Gateway | `GRPC_GATEWAY_HOST` | `127.0.0.1` | Loopback host bind for dev gRPC proxy |
| Gateway | `GRPC_GATEWAY_PORT` | `9090` | Dev gRPC proxy port |
| Gateway | `LOGIN_RATE_LIMIT` | `5r/m` | IP rate limit for /auth/login and /auth/register |
| Gateway | `LOGIN_RATE_BURST` | `3` | Login rate limit burst allowance |
| Gateway | `API_RATE_LIMIT` | `20r/s` | General API rate limit |
| Gateway | `GATEWAY_EVENTS_CACHE_SECONDS` | `15` | Nginx reverse-proxy cache TTL for public events |
| Infra | `MONGO_URI` | `mongodb://mongo:27017` | MongoDB connection URI |
| Infra | `MONGO_PORT` | `27017` | MongoDB container port |
| Infra | `REDIS_PORT` | `6379` | Redis container port |
| auth-service | `AUTH_SERVICE_PORT` | `8001` | Service port |
| auth-service | `AUTH_DB_NAME` | `bookly_auth` | Logical MongoDB database name |
| auth-service | `AUTH_REDIS_URL` | `redis://redis:6379/0` | Redis database 0 (JWT blacklist) |
| auth-service | `JWT_SECRET` | `replace-me-with-a-long-random-string` | Secret key for signing tokens |
| auth-service | `JWT_EXPIRES_IN` | `1h` | Token validity duration |
| auth-service | `BCRYPT_ROUNDS` | `10` | Password hash salt rounds |
| auth-service | `ADMIN_NAME` | `Bookly Admin` | Bootstrap admin display name |
| auth-service | `ADMIN_EMAIL` | `admin@bookly.dev` | Bootstrap admin email |
| auth-service | `ADMIN_PASSWORD` | `Admin@12345` | Bootstrap admin password |
| event-service | `EVENT_SERVICE_PORT` | `8002` | Service port |
| event-service | `EVENT_DB_NAME` | `bookly_events` | Logical MongoDB database name |
| event-service | `EVENT_REDIS_URL` | `redis://redis:6379/1` | Redis database 1 (cache-aside) |
| event-service | `EVENT_CACHE_TTL_SECONDS` | `60` | Redis cache TTL for event detail |
| event-service | `SEED_EVENTS` | `true` | Seed 8 demo events on startup |
| seat-service | `SEAT_SERVICE_PORT` | `50051` | gRPC service port |
| seat-service | `SEAT_DB_NAME` | `bookly_seats` | Logical MongoDB database name (booked seats) |
| seat-service | `SEAT_REDIS_URL` | `redis://redis:6379/2` | Redis database 2 (distributed seat locks) |
| seat-service | `SEAT_LOCK_TTL_SECONDS` | `300` | Temporary seat hold expiration (seconds) |
| booking-service | `BOOKING_SERVICE_PORT` | `8003` | Service port |
| booking-service | `BOOKING_REPLICAS` | `2` | Number of horizontally scaled replicas |
| booking-service | `BOOKING_DB_NAME` | `bookly_bookings` | Logical MongoDB database name |
| booking-service | `BOOKING_REDIS_URL` | `redis://redis:6379/3` | Redis database 3 (idempotency keys) |
| booking-service | `SEAT_SERVICE_ADDR` | `seat-service:50051` | gRPC address of seat-service |
| booking-service | `EVENT_SERVICE_URL` | `http://event-service:8002` | HTTP address of event-service |
| booking-service | `EVENT_SERVICE_TIMEOUT_MS` | `2000` | HTTP request timeout for catalog calls |
| booking-service | `GRPC_DEADLINE_MS` | `2000` | Deadline per gRPC call |
| booking-service | `GRPC_MAX_RETRIES` | `2` | Exponential backoff retries for transient errors |
| booking-service | `IDEMPOTENCY_TTL_SECONDS` | `86400` | Expiration for idempotency records |
| booking-service | `MAX_SEATS_PER_BOOKING` | `8` | Max seats allowed per single booking |
| booking-service | `MAX_ACTIVE_HOLDS_PER_USER` | `3` | Max active unpaid holds per user |
| booking-service | `PAYMENT_PROVIDER` | `auto` | `mock`, `razorpay`, or `auto` provider selection |
| booking-service | `RAZORPAY_KEY_ID` | empty | Razorpay public/test key ID; never commit it |
| booking-service | `RAZORPAY_KEY_SECRET` | empty | Razorpay server-side API secret; never expose to the frontend |
| booking-service | `RAZORPAY_WEBHOOK_SECRET` | empty | HMAC secret used to verify Razorpay webhooks |
| booking-service | `PAYMENT_LATENCY_MS` | `700` | Simulated payment processing latency |
| booking-service | `PAYMENT_DECLINE_CARD` | `4000000000000002` | Card number that simulates a decline |
| notification-service | `NOTIFICATION_SERVICE_PORT` | `8004` | Service port |
| notification-service | `NOTIFICATION_DB_NAME` | `bookly_notifications` | Logical MongoDB database name |
| notification-service | `NOTIFICATION_REDIS_URL` | `redis://redis:6379/4` | Redis database 4 (subscriber) |
| notification-service | `NOTIFICATION_CONSUMER_GROUP` | `notification-workers` | Redis Streams consumer group |
| notification-service | `NOTIFICATION_CLAIM_IDLE_MS` | `30000` | Idle time before a pending stream message can be reclaimed |
| Event bus | `BOOKING_EVENTS_CHANNEL` | `bookly.bookings` | Redis Pub/Sub topic for domain events |
| Event bus | `BOOKING_EVENTS_STREAM` | `bookly.bookings.stream` | Redis Streams event log |
| Event bus | `BOOKING_EVENTS_REDIS_URL` | `redis://redis:6379/4` | Redis connection used for booking events |
| frontend | `FRONTEND_PORT` | `3000` | Next.js server port |
| frontend | `API_GATEWAY_URL` | `http://localhost:8080` | Dev proxy target used by npm run dev |
| frontend | `NEXT_PUBLIC_API_URL` | `/api` | Browser-facing API base path |

> ⚠️ Always change `JWT_SECRET` and `ADMIN_PASSWORD` before running anywhere other than your own machine.

---

## Testing

### Unit tests (each service & frontend helpers)

Run unit tests locally with Node's built-in test runner (`node --test`):

```bash
npm --prefix services/auth-service test
npm --prefix services/event-service test
npm --prefix services/seat-service test
npm --prefix services/booking-service test
npm --prefix services/notification-service test
npm --prefix frontend test
npm --prefix frontend run lint
```

GitHub Actions CI (`.github/workflows/ci.yml`) runs all unit tests, frontend lint/build, and the Docker Compose end-to-end tests below.

### End-to-end smoke test (24 checks)

Run from the repository root:

```bash
node scripts/smoke-test.js            # default http://localhost:8080
```

It covers:

- registration, login and logout, and that a revoked token is rejected
- cache headers on event reads
- seat holds and seat conflicts (409)
- idempotent replay of a retried request
- a declined payment and the seat release that follows it
- confirmation, and that paying twice charges once
- cancellation, and that users can't read each other's bookings
- round-robin across both booking replicas
- Pub/Sub notifications

It picks free seats on its own, so you can rerun it at any time. Expected output ends with:
`All 24 checks passed.`

### Double-booking race test

Run from `scripts/seat-race`:

```bash
cd scripts/seat-race && npm install
node race.js 50          # 50 users race for one seat through nginx grpc_pass
```

Expected output:

```text
  winners : 1 (racer-0, hold 300s)
  rejected: 49
  errors  : 0
  elapsed : 45ms

PASS — exactly one user acquired the seat (lock released afterwards).
```

### Try the resilience yourself

Run from the repository root:

```bash
docker compose stop seat-service
curl -i http://localhost:8080/api/availability/<eventId>   # retries with backoff, then a clean 503
docker compose start seat-service
```

```bash
docker compose up -d --scale booking-service=3      # start a third replica
docker compose restart api-gateway                  # nginx resolves upstreams at startup, so reload it
docker compose logs -f notification-service         # watch "[email -> user …]" lines as you book
```

---

## Local development without Docker

Each service is a plain Node app that reads the root `.env`.

1. Start just the infrastructure: `docker compose up -d mongo redis`. To reach them from your host, add `ports: ["27017:27017"]` and `["6379:6379"]` to those services.
2. In `.env`, point hostnames at localhost:
   - `MONGO_URI=mongodb://localhost:27017`
   - `*_REDIS_URL=redis://localhost:6379/N`
   - `SEAT_SERVICE_ADDR=localhost:50051`
   - `EVENT_SERVICE_URL=http://localhost:8002`
3. Run a service with hot reload: `cd services/booking-service && npm install && npm run dev`.
4. Run the frontend: `cd frontend && npm install && npm run dev`. It proxies `/api/*` to `API_GATEWAY_URL`.

The gateway's features (`auth_request`, caching, rate limits) only exist in nginx. So for the full experience, keep using `docker compose up` and rebuild a single service with `docker compose up -d --build booking-service`.

---

## Deployment

The repository supports three deployment paths. The current live deployment is the low-cost AWS path; the Vercel + Render and Kubernetes paths remain documented alternatives.

### Current deployment: Vercel + one AWS EC2 host

```mermaid
flowchart LR
    U[Browser] --> V[Vercel frontend<br/>bookly-drab.vercel.app]
    V -->|same-origin /api rewrite| G[EC2 public IP<br/>nginx api-gateway]
    G --> A[auth-service]
    G --> E[event-service]
    G --> B[booking-service]
    G --> N[notification-service]
    B --> S[seat-service<br/>internal gRPC]
    A & E & S & B & N --> R[(Redis container)]
    A & E & S & B & N --> M[(MongoDB container<br/>current bootstrap path)]
```

The host is `bookly-low-cost` (`t3.small`, 20 GiB gp3) in `us-east-1`. Docker Compose runs the gateway, frontend and five backend services on one private Docker network. Only ports 80 and 443 are intended to be public; the gRPC proxy is loopback-only. The AWS bootstrap sets `BOOKING_REPLICAS=1` to fit the small instance, even though the Compose default is two replicas.

The current public entry points are:

| Entry point | Purpose |
| --- | --- |
| [Vercel frontend](https://bookly-drab.vercel.app) | Recommended browser URL |
| `http://18.206.171.248/api/health` | Direct backend health check |
| `http://18.206.171.248/api/...` | Direct backend API through nginx |
| `https://18.206.171.248` | EC2 gateway TLS listener; the bootstrap certificate is self-signed until a trusted domain certificate is installed |

To inspect the service fleet on the host:

```bash
cd /opt/bookly
docker compose ps
docker compose logs --tail=100 api-gateway auth-service event-service seat-service booking-service notification-service
```

There is currently no AWS API Gateway service, Application Load Balancer, target group, Auto Scaling Group or per-service load balancer. Nginx is the application gateway and its internal Compose upstream provides the only booking-service load balancing. A highly available deployment would move these containers to ECS/Fargate or an EC2 Auto Scaling Group behind an ALB and move MongoDB/Redis to managed services; that is a separate cost and architecture decision.

MongoDB Atlas is supported by replacing the backend-only `MONGO_URI` in `/opt/bookly/.env` and recreating the Mongo-dependent services. Do not put that URI in Git or Vercel. The Atlas cutover is not claimed here until the service environment and Mongo-backed health checks have been verified.

For the AWS bootstrap and low-cost runbook, see [`aws/ec2/README.md`](aws/ec2/README.md), [`aws/ec2/bootstrap.sh`](aws/ec2/bootstrap.sh) and [`DEPLOY.md`](DEPLOY.md). Kubernetes manifests live in [`k8s/`](k8s/README.md) (`kubectl apply -k k8s/`).

### Production prerequisites

- **Managed MongoDB**: MongoDB Atlas or self-hosted replica set with per-service databases and user access controls.
- **Managed Redis**: Redis 6+ (e.g. AWS ElastiCache, Redis Cloud) supporting databases 0–4 and Pub/Sub.
- **Container orchestration**: ECS, Kubernetes, Cloud Run, Nomad, or Docker Compose with restart policies.
- **Secrets manager**: AWS Secrets Manager, HashiCorp Vault, or cloud provider secret stores for `JWT_SECRET`, database URIs, and credentials.
- **DNS and TLS reverse proxy**: Cloudflare, ALB, Traefik, or edge reverse proxy terminating TLS on port 443 in front of the gateway.

---

## Design decisions and trade-offs

**Why the gateway validates auth once.** One component holds JWT logic. Services only see a trusted `X-User-Id`, so they stay smaller and can be written in any language. Logout works everywhere instantly because every request passes the blacklist check in one place. The cost: services must never be exposed directly, so only nginx publishes a port.

**REST vs gRPC, side by side.**
- REST (browser → gateway → services, booking → event) is easy to cache, debug with curl and proxy through nginx.
- gRPC (booking → seat) gives a typed contract in `seat.proto`, compact binary messages, first-class deadlines and status codes.

The rough edges show up too: browsers can't speak raw gRPC, so seat availability is exposed through a small REST facade.

**How a lock with a TTL prevents double-booking.**
- `SET … NX` is atomic, so exactly one client wins each seat, as the race test shows.
- `EX 300` means a crashed client or an abandoned checkout can never block a seat forever.
- A unique `(eventId, seatNo)` MongoDB index is the last line of defense once a seat is sold.

**Cache layers and what invalidation costs.** Reads hit nginx (15s), then Redis (60s), then MongoDB. An admin edit deletes the Redis key immediately. Open-source nginx has no purge, though, so the gateway copy can be up to `GATEWAY_EVENTS_CACHE_SECONDS` stale. That's why the TTL is short, and why the real-time seat map is never cached.

**Compensation instead of distributed transactions.** A booking spans seat-service and booking-service. Rather than a two-phase commit, every failure path runs an explicit compensating step (`ReleaseSeats`), and TTLs are the safety net.

**Loose coupling, deliberately.**
- No shared npm package. Each service carries its own tiny `ApiError` and logger, so it can change without coordinating releases.
- Booking stores a snapshot of the event, so reading a booking never needs event-service.
- Notifications are fire-and-forget Pub/Sub, so booking doesn't know who listens.

**MongoDB instead of Postgres.** The original plan named Postgres. This build uses MongoDB with one logical database per service, which keeps the same ownership boundaries. Swapping a service's persistence only touches its `models/` and `config/database.js`.

**Hardening implemented:**
- **Auth & CSRF:** Browsers receive `httpOnly` `bookly_token` cookies plus double-submit `bookly_csrf` / `X-CSRF-Token` verification (no JWTs in `localStorage`). Bearer tokens remain supported for CLI/API clients.
- **Transport TLS:** `api-gateway` terminates TLS 1.2/1.3 on port 443 (`8443` on host) with HSTS and security headers.
- **At-least-once events:** Booking events use Redis Streams (`XADD` + `XREADGROUP` + `XAUTOCLAIM` + `XACK`) with idempotent deduplication in MongoDB.
- **Kubernetes:** Complete Kustomize manifests in `k8s/` with health probes, HPA, Ingress TLS, and `NetworkPolicy` isolation.

**Known limitations (it's a learning project):**
- The active low-cost AWS deployment is single-host and has no automatic failover or autoscaling.
- The EC2 deployment currently uses local Docker MongoDB/Redis until an Atlas/managed-Redis cutover is completed and verified.
- Payments support mock and Razorpay test mode; live payment operations still require production credentials, webhook configuration and operational monitoring.
- No mTLS between internal services inside the private network.
- Google/OAuth login is not implemented in the current codebase.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Missing required environment variable` on start | You forgot `cp .env.example .env` |
| Gateway exits with `host not found in upstream` | A service is unhealthy. Run `docker compose ps` and `docker compose logs <service>` |
| Every login returns 429 | You hit the 5/min login limit. Wait a minute or raise `LOGIN_RATE_LIMIT` |
| Event edits don't show immediately | Expected: the gateway caches the catalog for `GATEWAY_EVENTS_CACHE_SECONDS` |
| Port 8080 or 9090 already in use | Change `GATEWAY_PORT` / `GRPC_GATEWAY_PORT` in `.env` |
| Start fresh | `docker compose down -v` (deletes the Mongo and Redis volumes) |
