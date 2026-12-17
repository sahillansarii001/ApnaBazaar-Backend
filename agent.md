# Apna Bazaar — Backend Agent Documentation

## 1. Project Overview

**Apna बाजार** (*Har Zaroorat Ka Ek Bazaar*) is a multi-vendor local grocery marketplace connecting neighbourhood shoppers with nearby kirana shops, society building coordinators, and delivery partners. Its core capability is resident **Group Buying**, where households combine eligible product quantities from the same shop and campaign to unlock tiered bulk discounts.

This backend powers all five React Native / Expo mobile applications inside a single modular Express + TypeScript + MongoDB codebase under `/api/v1`.

## 2. Architecture & Design Decisions

- **Single Backend, Five Role Apps**: Customer, Vendor, Delivery Partner, Building Admin, and Super Admin mobile apps share one REST API, WebSocket server, and MongoDB database.
- **Database Choice (MongoDB + Mongoose)**: Although initial specs suggested PostgreSQL/Prisma, MongoDB (`localhost:27017/apnabazaar` locally, `mongoose` `^8.13.2`) was chosen with `runAtomicSession` (`src/config/database.ts`), which executes multi-document transactions on replica sets/Atlas and falls back gracefully on standalone local `mongod`.
- **Single Credential-Based Auth**: Authentication verifies Supabase tokens (when configured) or local HMAC JWT + bcryptjs password hashes against `User` and `UserRoleAssignment` records in MongoDB. Clients submit email/phone (`identifier`) and password to `/api/v1/auth/login`; the server resolves the user's real role automatically (`user.primaryRole`) and rejects mismatched `role` overrides (`403`) or blocked accounts (`403`).
- **Integer Paise Money Handling**: Currency helpers (`src/utils/money.ts`) calculate discounts, shipping shares, platform commission, and gateway amounts in integer paise to prevent floating-point drift.
- **Third-Party Adapter Fallbacks**: Integrations (`Supabase Auth`, `Razorpay`, `Cloudinary`, `Firebase FCM`, `Google Maps`, `Resend`, `Redis/BullMQ`) run against real external APIs when keys are configured in `.env` and expose local sandbox/in-process fallbacks for offline development and automated tests.
- **Build Path Resolution**: TypeScript builds use `tsc && tsc-alias` so compiled CommonJS modules under `dist/` resolve `@/*` aliases cleanly under `node dist/server.js`.

## 3. Technology Stack

- **Runtime & HTTP**: Node.js (`>=22`), Express `^4.21.2`, TypeScript `^5.8.3`, `tsc-alias`
- **Database & ODM**: MongoDB, Mongoose `^8.13.2` (58 normalized models)
- **Validation & Security**: `zod`, `helmet`, `cors`, `compression`, `express-rate-limit`, `bcryptjs`, `jsonwebtoken`, `multer`
- **Realtime & Queues**: `socket.io`, `bullmq`, `ioredis` (with in-process sweeper fallback when `REDIS_URL` is blank)
- **External Integrations**: `@supabase/supabase-js`, `razorpay`, `cloudinary`, `firebase-admin`, `resend`, `qrcode`, Google Maps REST/HTTP adapter
- **Observability & Docs**: `pino`, `pino-http`, `swagger-ui-express` (`/api-docs`, `/api/v1/docs.json`)
- **Testing & Linting**: Jest `^29.7.0`, `ts-jest`, `supertest`, ESLint `^9.24.0`

## 4. Database Structure & Entities (58 Mongoose Models)

All Mongoose schemas live across six domain model files re-exported from `src/models/index.ts`, with indexes synced by `src/config/syncIndexes.ts`:

- **Identity & RBAC (`identity.models.ts`)**: `User`, `UserRoleAssignment`, `UserProfile`, `Customer`, `Address`, `Vendor`, `DeliveryPartner`, `DeliveryPartnerDocument`, `BuildingAdmin`, `Admin`, `AuditLog`
- **Residential Coordination (`building.models.ts`)**: `Building`, `BuildingFloor`, `Flat`, `ResidentMembership`, `BuildingDeliverySlot`, `Announcement`
- **Catalog & Inventory (`catalog.models.ts`)**: `Shop`, `ShopOperatingHour`, `ShopDocument`, `Category`, `Product`, `ProductPackOption`, `ProductImage`, `Inventory`, `InventoryMovement`, `WishlistItem`, `RecentlyViewedProduct`
- **Commerce & Group Buying (`commerce.models.ts`)**: `Cart`, `CartItem`, `GroupCampaign`, `GroupDiscountTier`, `GroupParticipant`, `Order`, `ShopOrder`, `OrderItem`, `OrderStatusHistory`, `Payment`, `PaymentAllocation`, `WebhookEvent`, `Refund`, `VendorSettlement`, `Coupon`, `CouponRedemption`
- **Delivery & Cryptographic QR (`deliveryQr.models.ts`)**: `DeliveryAssignment`, `DeliveryStop`, `DeliveryPackage`, `QRToken`, `QRScanHistory`, `DeliveryStatusHistory`, `DeliveryPayout`
- **Platform Operations (`operations.models.ts`)**: `Notification`, `NotificationDevice`, `Review`, `SupportTicket`, `SupportTicketReply`, `ServiceArea`, `PlatformSetting`

Key relationships:
- `Order` represents one combined customer checkout and owns one or more vendor-isolated `ShopOrder` records (`orderId`, `shopId`).
- Each `ShopOrder` has dedicated `DeliveryPackage` items and `QRToken` records (`PICKUP` and `HANDOVER`).
- `GroupCampaign` binds strictly to one `productId` + `shopId`, owns ordered `GroupDiscountTier` brackets, and tracks individual `GroupParticipant` commitments.

## 5. API Modules & Mounted Endpoints (`/api/v1`)

- `/auth` (`auth.routes.ts`): Register, role-verified login, OTP request/verify, password reset request/confirm, logout, and `/me`.
- `/users` (`users.routes.ts`): Authenticated self-service profile read/update (`GET / PATCH /users/me`) across all five roles returning fresh hydrated sessions, and notification preferences.
- `/customers` (`customers.routes.ts`): Personalized catalog snapshot, saved addresses CRUD + default flag, wishlist toggle, and geocoding/serviceability lookup.
- `/vendors` (`vendors.routes.ts`): Isolated vendor dashboard, open/closed toggle, shop order status transitions and rejection, payout ledger, and withdrawal requests.
- `/shops` (`shops.routes.ts`): Shop listing, nearby distance sorting, serviceability check, profile editing, operating hours, and KYC document uploads.
- `/categories` (`categories.routes.ts`): Public category directory and admin category creation.
- `/products` (`products.routes.ts`): Product search/filters/sorting, popular and recommended lists, recently viewed tracking, and approved-vendor-gated SKU creation/editing/archiving.
- `/inventory` (`inventory.routes.ts`): Stock adjustment, replenishment movements ledger, and low-stock threshold alerts.
- `/cart` (`cart.routes.ts`): Server-side shop-grouped cart, quantity mutations, group-tier pricing lookup, and coupon application.
- `/groups` (`groups.routes.ts`): Create group campaign, browse/filter deals, join/update/leave commitments, discount tier preview, share QR invite link, close/cancel campaign, and deadline shortfall resolution (`CANCEL_AND_REFUND` / `OFFER_REGULAR_WITH_CONSENT`).
- `/orders` (`orders.routes.ts`): Idempotent multi-shop checkout (splitting `Order` + isolated `ShopOrder`s + stock deductions + packages), order tracking, customer cancellation/restock, reorder, and per-shop invoice retrieval.
- `/payments` (`payments.routes.ts`): Razorpay payment order creation, server-side HMAC signature verification (`/verify`), idempotent `/webhook` handling (`WebhookEvent`), transaction history, and dev `/sandbox-authorize`.
- `/refunds` (`refunds.routes.ts`): Customer refund requests and Super Admin refund approve/reject decisions with settlement adjustments.
- `/delivery` (`delivery.routes.ts`): Duty online/offline toggle, GPS coordinate updates, atomic assignment claim/accept/reject locks, pickup/drop route stops, delivery completion gated by verified pickup + handover QRs, and payout history/withdrawal.
- `/packages` (`packages.routes.ts`): Package details and scan history lookup.
- `/qr` (`qr.routes.ts`): Cryptographic `PICKUP`/`HANDOVER` token issuance (`/package/:packageId/issue`) and timing-safe `/verify` checking nonce, expiry, replay (`ALREADY_SCANNED`), and partner authorization.
- `/buildings` & `/building-admin` (`buildings.routes.ts`): Verified building list, dashboard snapshot, floor/flat management, delivery time slots, privacy-safe floor deliveries summary, and profile updates.
- `/residents` (`residents.routes.ts`): Resident membership submission and Building Admin approve/reject/suspend actions.
- `/announcements` (`announcements.routes.ts`): Society announcement CRUD for Building Admins and feed for verified residents.
- `/coupons` (`coupons.routes.ts`): Coupon validation/listing and Super Admin promo creation/toggle.
- `/notifications` (`notifications.routes.ts`): FCM device token registration, user notification feed, and read-state updates.
- `/reviews` (`reviews.routes.ts`): Verified-`DELIVERED`-purchase shop/product reviews and admin moderation.
- `/support` (`support.routes.ts`): Customer support ticket creation, threaded replies, and Super Admin status escalation/resolution.
- `/admin` (`admin.routes.ts`): Global dashboard stats, customer block/reactivate, vendor & rider KYC review, platform order lookup, group campaign monitor, and settlement batches.
- `/analytics` (`analytics.routes.ts`): Revenue, GMV, group-buy share, and top-performing shop breakdowns.
- `/uploads` (`uploads.routes.ts`): Multer upload handling forwarded to Cloudinary (authenticated resource URLs for private KYC docs).

## 6. Authentication & RBAC Structure

- `authenticate` (`src/middleware/authMiddleware.ts`) extracts Bearer JWTs, verifies Supabase or local JWT signatures, loads the MongoDB `User` + `UserRoleAssignment`, blocks suspended/blocked accounts, and attaches `AuthenticatedPrincipal`.
- `requireRoles(...)` restricts route handlers by active backend-verified role (`CUSTOMER`, `VENDOR`, `DELIVERY_PARTNER`, `BUILDING_ADMIN`, `SUPER_ADMIN`). Client-submitted role headers or body fields never override database roles on protected resources.
- `requireApprovedPartnerAccount` (`src/middleware/authMiddleware.ts`) blocks `VENDOR` and `DELIVERY_PARTNER` requests across `/vendors/*`, `/delivery/*`, `/inventory/*`, `/products/*` writes, `/shops/me/*`, `/groups/*` campaign actions, and `/qr/*` (returning HTTP `403`) until Super Admin approves their account (`approvalStatus === 'APPROVED'`). `socketGateway.ts` likewise withholds operational `shop:*` and `delivery:*` rooms until approved.
- Sensitive endpoints (`admin`, `vendors`, `buildings`, `delivery`, `qr`) verify resource ownership (`vendorId`, `shopId`, `buildingId`, `partnerId`) before mutations.

## 7. Core Business Logic & Workflows

- **Group Buying Calculations (`groups.service.ts`)**: Eligible quantities sum strictly across active participants on the same `campaignId` + `shopId` + `productId`. Server-side lookup in `GroupDiscountTier` determines the active unit price, updates `GroupCampaign.currentQuantity`, reserves stock safely, and emits Socket.IO progress updates. When campaign deadlines expire (`sweepExpiredCampaigns`), target shortfalls execute the disclosed `shortfallPolicy` (`CANCEL_AND_REFUND` refunds participants and restores reserved stock).
- **Multi-Shop Order & Payment Workflow (`orders.service.ts`, `payments.service.ts`)**: Checkout locks and deducts `Inventory` stock cleanly, creates one parent `Order` plus separate per-vendor `ShopOrder`s, calculates server-side shipping and platform commission, allocates per-shop totals in `PaymentAllocation`, issues `DeliveryPackage` + `QRToken` records, and validates order state transitions via `canTransitionOrderStatus` (`VALID_ORDER_TRANSITIONS` in `src/constants/domainRules.ts`).
- **Delivery Assignment & Cryptographic QR (`delivery.service.ts`, `qr.service.ts`, `src/utils/qrTokens.ts`)**: Single-partner claims prevent concurrent assignment races. QR payloads follow `ABQR1.<nonce>.<hmacSha256>` (`QR_SIGNING_SECRET`) so sensitive customer data is never encoded inside QR codes. Completing a delivery checks `DeliveryPackage` verification status (`pickupVerified` + `handoverVerified` or inline customer handover QR verification).

## 8. Real-Time Events (Socket.IO) & Queues

`src/sockets/socketGateway.ts` authenticates every socket handshake with JWT before joining scoped rooms:
- Automatically joined rooms per connection: `user:<userId>`, `shop:<shopId>`, `delivery:<partnerId>`, `building:<buildingId>`, `admin:operations`.
- Subscribed rooms (ACL-verified): `subscribe:group` (`group:<campaignId>`), `subscribe:order` (`order:<orderId>`, restricted to owning customer, shop vendor, assigned partner, or Super Admin).
- Server emitted events: `order:created`, `order:status_updated`, `delivery:assigned`, `delivery:location_updated`, `package:qr_verified`, `group:quantity_updated`, `group:participant_joined`, `group:tier_unlocked`, `group:completed`, `building:resident_reviewed`, `notification:new`.

`src/jobs/queueManager.ts` manages `notifications-dispatch` and `group-campaign-deadlines` using BullMQ + `ioredis` when `REDIS_URL` is set, or an interval-based in-process fallback when unset.

## 9. File-by-File Inventory (Every File in `Server/`)

Every source, test, and configuration file inside `Server/` (`88` files total) serves a specific role:

### Root Configuration & Documentation
- `.env.example`: Environment variable template documenting database, JWT, QR secret, Supabase, Redis, Razorpay, Cloudinary, Firebase, Google Maps, Resend email, and commission placeholders.
- `.gitignore`: Excludes `node_modules/`, `dist/`, `coverage/`, `uploads/`, `.env*` secrets, log artifacts, and OS temporary files.
- `README.md`: Backend repository title and entry placeholder.
- `agent.md`: Complete backend architecture, database schema, endpoint, security, integration, testing, and per-file technical reference.
- `eslint.config.mjs`: Flat ESLint v9 ruleset for TypeScript (`@typescript-eslint/no-explicit-any: error`, unused variable guards) across `src/` and `tests/`.
- `jest.config.cjs`: Jest configuration binding `ts-jest`, `@/*` path mapping, `tests/setup.ts`, and sequential DB test execution.
- `package-lock.json`: Locked dependency resolution tree for deterministic installs.
- `package.json`: Manifest declaring production dependencies, dev tooling (`tsc-alias`, `tsx`, `jest`), and npm scripts (`dev`, `build`, `start`, `typecheck`, `sync:indexes`, `seed`, `test`, `lint`).
- `tsconfig.json`: Strict TypeScript compiler configuration mapping `@/* -> src/*` into `dist/` CommonJS output.

### Application Bootstrap & Config (`src/`)
- `src/app.ts`: Express factory configuring Helmet, CORS, compression, raw-body JSON parser, Pino HTTP logger, rate limiters, `/health`, Swagger docs, and all 26 `/api/v1/*` routers.
- `src/server.ts`: Entrypoint connecting MongoDB, seeding in development, starting Socket.IO gateway and queue workers, reporting `EADDRINUSE`/`EACCES` bind errors with resource cleanup, logging localhost/LAN IPv4 endpoints, and closing keep-alive connections on shutdown.
- `src/config/database.ts`: Mongoose connection manager (`family: 4`, `6s`/`8s` timeouts) detecting replica set support, translating Atlas TLS/whitelist/auth errors cleanly, and falling back to `DATABASE_FALLBACK_URL` in development when primary DB is unreachable.
- `src/config/env.ts`: Zod-validated runtime configuration schema exporting typed `env` and external service `integrationFlags`.
- `src/config/logger.ts`: Pino logger with sensitive field redaction and clean human-readable console formatting in development mode.
- `src/config/swagger.ts`: OpenAPI 3 specification metadata rendered at `/api-docs` and `/api/v1/docs.json`.
- `src/config/syncIndexes.ts`: CLI utility synchronizing Mongoose indexes across all collections.

### Domain Rules, Jobs, Middleware, Services, Sockets, Types, Utils
- `src/constants/domainRules.ts`: Canonical role enums, role-slug mappings, status unions, and `VALID_ORDER_TRANSITIONS` / `canTransitionOrderStatus` state machine helpers.
- `src/jobs/queueManager.ts`: Dual-mode BullMQ + Redis worker manager and in-process campaign deadline / notification fallback scheduler.
- `src/middleware/authMiddleware.ts`: Bearer JWT + Supabase principal resolution, account-status blocking, and `requireRoles` / socket auth guards.
- `src/middleware/errorMiddleware.ts`: Unmatched route `404` handler (`notFoundMiddleware`) and normalized JSON error serializer (`errorMiddleware`).
- `src/middleware/rateLimitMiddleware.ts`: Configurable Express rate limiters for auth attempts and general API traffic.
- `src/middleware/validateMiddleware.ts`: Reusable Zod request body, query, and path param validation middleware.
- `src/services/auditService.ts`: Writes immutable `AuditLog` entries for sensitive admin, moderation, refund, and KYC actions.
- `src/services/imageUploadService.ts`: Shared image resolver (`resolveOptionalUploadedImageUrl`) uploading base64 shop, building, and profile avatar photos to Cloudinary when configured or preserving local data URIs in dev/test mode.
- `src/services/userProfileService.ts`: Shared Zod validation schema (`profileDetailsUpdateSchema`) and unified profile/role-entity update service (`updateAccountProfileDetails`) enforcing unique phone/email checks, profile avatar upload/removal, and role metadata sync for both self-service `/users/me` and Super Admin user edits.
- `src/sockets/socketGateway.ts`: Authenticated Socket.IO server managing role/resource rooms and real-time event emission (`emitSocketEvent`).
- `src/types/api.ts`: Request/principal TypeScript interfaces (`AuthenticatedPrincipal`, `AuthenticatedRequest`, paginated metadata types).
- `src/utils/apiResponse.ts`: Standard `{ success, message, data, meta, timestamp }` response builders (`sendSuccess`, `sendCreated`).
- `src/utils/asyncHandler.ts`: Async Express handler wrapper forwarding promise rejections to `errorMiddleware`.
- `src/utils/errors.ts`: Typed `AppError` subclasses (`BadRequestError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`).
- `src/utils/money.ts`: Integer-paise conversion, rounding, and tier savings calculation utilities.
- `src/utils/phone.ts`: Indian phone number normalization and UI masking helpers.
- `src/utils/qrTokens.ts`: CSPRNG nonce + HMAC-SHA256 package QR token generator (`ABQR1.<nonce>.<sig>`), verifier, and SVG/data-URL generator.

### External Service Adapters (`src/integrations/`)
- `src/integrations/cloudinary/cloudinaryAdapter.ts`: Cloudinary signed uploader handling public assets vs. authenticated private KYC documents.
- `src/integrations/digilocker/digilockerAdapter.ts`: MeriPehchaan / DigiLocker OAuth2 PKCE + eAadhaar XML verification adapter (`initiateDigiLockerVerification`, `completeDigiLockerOAuthCallback`, non-production `completeDigiLockerSandboxVerification`, `getDigiLockerSessionStatus`) storing masked Aadhaar (`XXXX-XXXX-####`) and issuing signed eKYC tokens.
- `src/integrations/maps/googleMapsAdapter.ts`: Google Maps forward/reverse geocoding (`reverseGeocodeCoordinates` returning structured street, area, city, state, PIN code) and Indian PIN code lookup (`lookupIndianPinCode` via India Post API, Google Maps, and fallback directory), plus distance computation.
- `src/integrations/messaging/notificationChannelsAdapter.ts`: Multi-channel notification dispatcher bridging Firebase FCM push, Resend transactional email (`dispatchEmailNotification`), and optional Meta WhatsApp Business Cloud API order alerts (`dispatchWhatsAppMessage`).
- `src/integrations/razorpay/razorpayAdapter.ts`: Razorpay order creation, HMAC signature verification, webhook verification, refunds, and sandbox authorization helper.
- `src/integrations/supabase/supabaseAuthAdapter.ts`: Supabase Auth verification adapter using `@supabase/supabase-js` `getUser` and HS256 JWT fallback without ESM loader issues.

### MongoDB Models & Development Seed (`src/models/`, `src/seeds/`)
- `src/models/building.models.ts`: Building (`societyFullName`, `state`, `totalFloors`, `totalFlats`, `imageUrl`, and manual `approvalStatus`), floor, flat, resident membership, gate slot, and society announcement Mongoose schemas.
- `src/models/catalog.models.ts`: Shop (`addressLine`, `area`, `city`, `state`, `pinCode`, `mapLink`, `coverUrl`), hours, KYC documents, category, product, pack option, images, inventory ledger, wishlist, and recently-viewed schemas.
- `src/models/commerce.models.ts`: Cart, cart items, group campaign, discount tiers, participants, parent order, shop order, items, status history, payment, allocations, webhook log, refund, settlement, and coupons.
- `src/models/deliveryQr.models.ts`: Delivery assignment, route stops, sealed package, cryptographic QR token, scan audit history, status timeline, and payout ledger schemas.
- `src/models/identity.models.ts`: User, role assignment, profile, customer, address, vendor, delivery partner, partner docs, building admin (`designation`), super admin, and audit log schemas.
- `src/models/index.ts`: Barrel module re-exporting all 58 Mongoose models.
- `src/models/operations.models.ts`: Notification, device token, verified review, support ticket, ticket reply, service area, and platform setting schemas.
- `src/seeds/seedDatabase.ts`: Idempotent development data seeder populating buildings, shops, categories, SKUs, group deals, orders, packages, signed QR tokens, residents, slots, and 5 test accounts (`ApnaBazaar@2026`).

### API Feature Modules (`src/modules/`)
- `src/modules/admin/admin.routes.ts`: Super Admin REST routes for user management (`/users/:userId`, `/users/:userId/status`, `/users/:userId/password`), legacy customer status, KYC decisions, buildings, refunds, and analytics overview.
- `src/modules/admin/admin.service.ts`: Platform aggregation queries returning role-differentiated non-admin `users` (`Customer`, `Vendor`, `Delivery Partner`, `Building Admin`), delivery partners with vehicle metadata, enriched vendor KYC applications (`ownerPhone`, `ownerEmail`, `emailVerified`, structured location, `mapLink`, `coverUrl`, and document notes), enriched global order breakdowns (customer contact, delivery address, shop-wise splits, itemized line items, sealed packages/QR verification states, rider assignment, financial ledger, and status audit timeline), profile editing via `userProfileService`, admin password reset (with audit logging & Supabase sync), account lock/unlock logic, and KYC review transactions with audit logs.
- `src/modules/analytics/analytics.routes.ts`: Revenue, GMV chart, group-buy adoption ratio, and top shop analytics routes.
- `src/modules/announcements/announcements.routes.ts`: Society notice creation, update, deletion, and resident broadcast listing routes.
- `src/modules/auth/auth.routes.ts`: Auth HTTP endpoints (`/register`, `/register/otp/request`, `/register/otp/verify`, `/digilocker/*`, `/login`, `/otp/*`, `/me`, `/logout`).
- `src/modules/auth/auth.service.ts`: Password hashing, email signup OTP verification (`requestSignupEmailOtp`, `verifySignupEmailOtp` via Resend) issuing signed `SIGNUP_VERIFIED` tokens, DigiLocker Aadhaar eKYC linking (`DeliveryPartnerDocument`) and delivery partner vehicle/zone onboarding (`vehicleType`, `vehicleNumber`, `zone`), Building Admin society + optional scale/photo onboarding (`PENDING` Super Admin review), first/last name & optional/labeled address onboarding, email/phone identifier lookup, server role resolution, `approvalStatus` hydration on sessions, and JWT session issuance.
- `src/modules/buildings/buildings.routes.ts`: Building profile, dashboard, floors, flats, delivery slots, and floor overview HTTP endpoints.
- `src/modules/buildings/buildings.service.ts`: Building administration service enforcing flat capacity limits, returning uploaded building photo, declared floor/flat counts, and approval status, and privacy-safe floor delivery aggregation.
- `src/modules/cart/cart.routes.ts`: Cart retrieval, item mutation, coupon validation, and shop grouping routes.
- `src/modules/cart/cart.service.ts`: Authoritative server-side cart calculation applying live product offers, group prices, delivery charges, and coupon limits.
- `src/modules/categories/categories.routes.ts`: Grocery category listing and admin category management routes.
- `src/modules/coupons/coupons.routes.ts`: Promo code validation and Super Admin coupon management routes.
- `src/modules/coupons/coupons.service.ts`: Coupon eligibility, expiry, minimum-spend, and single-user redemption checks.
- `src/modules/customers/customers.routes.ts`: Customer personalized catalog, address book, geocoding/PIN lookup (`/maps/reverse-geocode`, `/maps/pincode`), wishlist, and serviceability check endpoints.
- `src/modules/customers/customers.service.ts`: Maps customer catalog, shops, active group deals, and order history to mobile app contracts.
- `src/modules/delivery/delivery.routes.ts`: Delivery workspace, duty toggle, location update, assignment claim/accept/reject, completion, and payout routes.
- `src/modules/delivery/delivery.service.ts`: Atomic single-rider claim locks, distance calculation, QR completion enforcement, and rider earning ledger updates.
- `src/modules/groups/groups.routes.ts`: Group deal discovery, creation, participation, discount tiers, invite QR, closure, and cancellation routes.
- `src/modules/groups/groups.service.ts`: Server-side tier unlocking, stock reservation, Socket.IO progress updates, and shortfall deadline handling.
- `src/modules/inventory/inventory.routes.ts`: Stock level adjustment, movement history, and low-stock monitoring endpoints.
- `src/modules/notifications/notifications.routes.ts`: Push device registration, inbox listing, and mark-read routes.
- `src/modules/notifications/notifications.service.ts`: Persists notifications, enqueues background dispatches, tracks failure/delivery states, and pushes Socket.IO alerts.
- `src/modules/orders/orders.routes.ts`: Multi-shop checkout, customer order history, order tracking, cancellation, reorder, and invoice routes.
- `src/modules/orders/orders.service.ts`: Stock lock deduction, parent `Order` + isolated `ShopOrder` splitting, payment allocation, package QR creation, and state history logging.
- `src/modules/packages/packages.routes.ts`: Sealed package lookup and QR verification timeline routes.
- `src/modules/payments/payments.routes.ts`: Razorpay order init, payment signature verification, webhook ingestion, and dev sandbox authorization endpoints.
- `src/modules/payments/payments.service.ts`: Server-side HMAC verification, idempotent webhook event deduplication, and refund/settlement reconciliation.
- `src/modules/products/products.routes.ts`: Product search/filter/sort, popular/recommendations, SKU create/update/archive, and image routes.
- `src/modules/products/products.service.ts`: Shop-specific pricing/stock catalog service enforcing vendor KYC approval before publishing items.
- `src/modules/qr/qr.routes.ts`: Package QR issuance and verification endpoints (`POST /package/:packageId/issue`, `POST /verify`).
- `src/modules/qr/qr.service.ts`: Timing-safe HMAC + expiry + single-scan enforcement recording every scan event to `QRScanHistory`.
- `src/modules/refunds/refunds.routes.ts`: Refund request submission and admin approval/rejection routes.
- `src/modules/residents/residents.routes.ts`: Society residency requests and Building Admin approval/rejection/suspension routes.
- `src/modules/reviews/reviews.routes.ts`: Completed-purchase rating/review submission and moderation routes.
- `src/modules/shops/shops.routes.ts`: Nearby shop search, serviceability check, operating hours, and merchant KYC submission routes.
- `src/modules/support/support.routes.ts`: Customer complaint ticketing, batch-hydrated customer/order/reply thread retrieval (`GET /support/tickets`), replies (auto-advancing `OPEN` tickets to `IN_PROGRESS` on Super Admin reply), and admin resolution status routes.
- `src/modules/uploads/uploads.routes.ts`: Authenticated file upload endpoint storing images/KYC docs via `cloudinaryAdapter`.
- `src/modules/users/users.routes.ts`: Shared self-service user profile endpoints (`GET / PATCH /users/me` returning hydrated sessions across all 5 roles) and notification preference updates.
- `src/modules/vendors/vendors.routes.ts`: Vendor dashboard, shop toggle, order transition/reject, payout ledger, and withdrawal routes.
- `src/modules/vendors/vendors.service.ts`: Vendor-scoped query isolation ensuring merchants only inspect and fulfill their own `ShopOrder`s.

### Automated Tests (`tests/`)
- `tests/setup.ts`: Isolated `apnabazaar_test` MongoDB connection setup, pre-test collection clearing, and teardown hook.
- `tests/auth-rbac.test.ts`: Tests customer registration, duplicate phone rejection, role-checked login, account blocking, and Super Admin reactivation.
- `tests/commerce-groupbuying.test.ts`: Tests KYC approval gate for vendor products, group tier math, deadline shortfall release, multi-shop checkout splitting, Razorpay HMAC verification, webhook deduplication, and refunds.
- `tests/delivery-qr-buildings.test.ts`: Tests atomic assignment claim, cryptographic pickup/handover QR enforcement, replay rejection, resident moderation, privacy-safe floor deliveries, and verified-purchase reviews.

## 10. Features Implemented & Their Uses

- **Unified Role-Verified Auth & RBAC**: Protects every endpoint behind verified JWT/Supabase tokens and server-enforced roles so no client can escalate privileges.
- **Approved-Vendor Product & Inventory Engine**: Isolates SKU pricing/stock per merchant shop, logs stock movements, and blocks unapproved shops from selling.
- **Server-Calculated Group Buying & Deadline Sweeper**: Aggregates group quantities per eligible product+shop campaign, recalculates bulk discounts, reserves inventory, pushes live Socket.IO updates, and handles deadline shortfalls safely.
- **Multi-Shop Cart & Isolated ShopOrder Checkout**: Splits one customer checkout and payment across multiple kirana fulfillment pipelines, per-shop allocations, and sealed packages without exposing peer vendor data.
- **Razorpay Payments, Webhooks & Refunds**: Verifies signatures server-side, deduplicates webhook events, tracks settlements, and processes full/partial refunds with audit trails.
- **Cryptographic QR Delivery Verification & Rider Locks**: Prevents double-claiming assignments and enforces HMAC-verified pickup and handover scans before delivery completion.
- **Building Society Coordination**: Manages floors, flats, resident membership approvals, and delivery time windows while hiding private customer order items from building admins.

## 11. Frontend Integration Status (All Five Apps Connected)

When `Client` runs with `EXPO_PUBLIC_USE_MOCK_DATA=false`:
- **Auth (`(auth)`)**: Unified role login & registration screens (`RolePortalScreen`, `RegisterScreen`) hit `/auth/login` and `/auth/register`.
- **Customer App**: Storefront catalog, multi-shop cart/checkout (`/orders/checkout` + `/payments/verify`), live group deal joins/launches + Socket.IO room updates, reorders, addresses, and notifications hydrate from REST + WebSockets.
- **Vendor App**: Storefront open toggle, shop-isolated orders, inventory edits/restocking, product additions, active group deals, and earnings hydrate from `/vendors/dashboard` and `/vendors/*` / `/products/*`.
- **Delivery Partner App**: Duty toggle, assignment accept/reject, pickup signed QR verification (`ABQR1....` via camera or token input), handover QR verification + trip completion, and payout requests talk to `/delivery/*` and `/qr/*`.
- **Super Admin App**: Overview KPIs, vendor KYC decisions, customer suspend/reactivate, global orders, analytics, refunds decision modal, delivery partners, groups, buildings, coupons, and support tickets wire to `/admin/*` and `/refunds/*`.
- **Building Admin App**: Dashboard metrics, floor/flat creation, resident approvals, slot toggles, privacy-safe floor deliveries, announcements CRUD, and profile edits wire to `/buildings/me/*`, `/residents/*`, and `/announcements/*`.

## 12. Testing & Verification Status

- `npm run typecheck` (`tsc --noEmit`): 0 errors.
- `npx eslint` across all modified/added `.ts` files (`src/constants/domainRules.ts`, `src/sockets/socketGateway.ts`, `src/modules/customers/customers.service.ts`, `src/modules/delivery/delivery.service.ts`, `src/modules/orders/orders.service.ts`, `src/modules/vendors/vendors.service.ts`, `src/modules/vendors/vendors.routes.ts`, `src/modules/payments/payments.service.ts`, `src/modules/payments/payments.routes.ts`, `tests/delivery-qr-buildings.test.ts`): 0 errors.
- `npm run build` (`tsc && tsc-alias`): compiled `dist/` with resolved CommonJS paths.
- `npm run seed` (`tsx src/seeds/seedDatabase.ts`) & `credentials.md` Atlas sync: synced all 5 portal accounts (`9845012345`, `9845122334`, `9880477610`, `8041200100`, `9845511102`) + coupons (`GROUP10`, `FIRSTBAZAAR`) in Atlas `apnabazaar`.
- `npm test` (`jest --runInBand` against `apnabazaar_test`): 3/3 test suites passed, 14/14 tests passed (including full 5-portal E2E flow, live Razorpay checkout session capture, vendor pickup guard, reject/cancel restock, building verification, and Super Admin coupons CRUD).
- Compiled `node dist/server.js` HTTP probe verified `200` on `/health`, `/api-docs/`, and role logins/dashboards for Customer, Vendor, Delivery Partner, Super Admin, and Building Admin, plus `403` on wrong-role login.

## 13. Deployment & Environment Variables

Run locally:
1. Copy `.env.example` to `.env` and configure MongoDB (`DATABASE_URL` and optional `DATABASE_FALLBACK_URL`), strong random secrets (`JWT_SECRET`, `QR_SIGNING_SECRET`), and any external provider keys (`SUPABASE_*`, `RAZORPAY_*`, `CLOUDINARY_*`, `FIREBASE_*`, `GOOGLE_MAPS_API_KEY`, `REDIS_URL`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, and optional `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID`). Note production (`NODE_ENV=production`) throws on startup if `JWT_SECRET` or `QR_SIGNING_SECRET` still holds dev/placeholder strings.
2. Run `npm ci`, `npm run build`, `npm run sync:indexes`, `npm run seed` (dev only), and `npm start`.

## 14. Known Pending Items & Operational Notes

- External provider credentials (`Supabase`, live `Razorpay` gateway, `Cloudinary`, `Firebase FCM`, `Google Maps`, `Redis`) use local fallback/sandbox behavior until production keys are added to `.env`.
- Local development MongoDB runs standalone without replica-set transaction locks; multi-document ACID transactions activate automatically on MongoDB Atlas or replica sets.

## 15. Recent Cross-Portal Workflow & Live Razorpay Updates (2026-12-17)

- **`src/constants/domainRules.ts`**: Added shared `CustomerFacingOrderStatus` type and `mapOrderStatusToCustomerLabel()` helper so `Pending Payment` and stage statuses map identically across customer and order endpoints.
- **`src/sockets/socketGateway.ts`**: Approved online delivery partners join the `delivery:pool` socket room on connection to receive real-time `delivery:new_assignment` alerts when vendors mark orders ready for pickup.
- **`src/modules/payments/payments.routes.ts` & `payments.service.ts`**: Added `POST /api/v1/payments/checkout-session`, `GET /api/v1/payments/checkout-page/:orderId?token=...` (CSP-enabled official Razorpay `checkout.js` page), `POST /api/v1/payments/checkout-page/verify`, and `GET /api/v1/payments/orders/:orderId/status` for end-to-end live Razorpay test checkout capture across mobile and web.
- **`src/modules/customers/customers.service.ts` & `orders.service.ts`**: Preserved unpaid `PENDING_PAYMENT` state instead of masking it as `'Confirmed'`, attached `packages` and `paymentStatus` metadata, broadcasted `delivery:new_assignment` to `delivery:pool` + `admin:operations` + `building:` with rider notifications, and fixed `InventoryMovementModel` (`inventoryId`, `balanceAfter`) tracking on customer cancellation restocks.
- **`src/modules/vendors/vendors.routes.ts` & `vendors.service.ts`**: Filtered unpaid `PENDING_PAYMENT` orders out of vendor fulfillment dashboards, enforced `canTransitionOrderStatus` and verified pickup QR requirement before `'done'`, aggregated sibling parent statuses, emitted customer/admin/building socket updates, fixed `InventoryMovementModel` (`inventoryId`, `balanceAfter`) on vendor rejection restocks, and added `GET /api/v1/vendors/orders/:orderId/pickup-qr`.
- **`src/modules/delivery/delivery.service.ts`**: Populated `pickupShopPhone` from referenced `Shop.vendorId.userId.phone` and made `startOutForDelivery` idempotent when already `OUT_FOR_DELIVERY`.
- **`tests/delivery-qr-buildings.test.ts`**: Added full 5-portal E2E test verifying `PENDING_PAYMENT` isolation, Razorpay session capture, vendor status/pickup-QR gate, delivery online/accept/pickup-QR/out-for-delivery/handover-QR/complete flow, rejection restock, building verification, and coupons CRUD.
