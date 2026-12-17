# Phase 0 Recovery Audit – Existing System Architecture

## 1. System Topology & Data Exchange Patterns

```text
[EXPO / REACT NATIVE FRONTEND] (Port 8081)
  │
  ├──► HTTP REST JSON Calls (/api/v1) ──► [EXPRESS.JS BACKEND] (Port 4000)
  │    (Protected by JWT Bearer Auth)          │
  │                                            ├──► [MONGODB DATABASE] (127.0.0.1:27017/apnabazaar)
  │                                            │    (Schemas: Identity, Catalog, Commerce, Operations, Building, DeliveryQr)
  │                                            │
  └──► WebSockets (ws://127.0.0.1:4000) ◄──────┴──► [SOCKET.IO GATEWAY]
       (Room Broadcasting & Real-time Sync)         (Emits: group, order, delivery, building events)
```

---

## 2. Layer-by-Layer Technical Inventory

### A. Frontend Layer (`ApnaBazaar-Frontend/src`)
- **Navigation Engine**: `expo-router` using file-based routing (`app/`).
- **Role Layout Stacks**:
  - `(auth)`: Login (`role-portal.tsx`), Registration (`register.tsx`), Approval Holding Screen (`pending-approval.tsx`).
  - `(customer)`: Customer storefront, Multi-Shop Cart, Group Deals, Order History, Profile.
  - `(vendor)`: Shop duty toggle, SKU Catalog, Order fulfillment, Group Deal publishing, Earnings ledger.
  - `(delivery)`: Duty status, Request queue, Pickup QR scanner, Handover QR scanner, Navigation map, Wallet withdrawals.
  - `(building-admin)`: Society profile, Floor/flat hierarchy, Resident onboarding approvals, Gate slot toggles, Group deal creation & consolidation.
  - `(super-admin)`: Global GMV analytics, Vendor verification queue, Rider eKYC queue, Customer account controls, Bulk actions.
- **State Stores (`src/store`)**:
  - `useSessionStore`: Persistent authentication token, user session, delivery address, pending auth redirect actions.
  - `useCustomerStore`: Catalog, categories, multi-shop cart, group deal feeds.
  - `useVendorStore`: Shop status, products/SKUs, vendor orders, settlement balance.
  - `useDeliveryStore`: Rider duty status (`isOnline`), assigned delivery requests, active route, wallet payouts.
  - `useBuildingAdminStore`: Building profile, floors/flats, resident verification requests, announcements.
  - `useSuperAdminStore`: Platform GMV stats, vendor applications, customer account statuses, support tickets.

### B. Backend Layer (`ApnaBazaar-Backend/src`)
- **Server Gateway**: `src/server.ts` & `src/app.ts`.
- **Middleware Chain**: `cors`, `helmet`, `compression`, `express.json()`, `rateLimitMiddleware`, `authMiddleware` (`authenticate`, `requireRoles`, `requireApprovedPartnerAccount`), `validateMiddleware(zod)`, `notFoundMiddleware`, `errorMiddleware`.
- **Domain Modules (21 Modules)**:
  - `auth`, `users`, `admin`, `vendors`, `shops`, `products`, `categories`, `inventory`, `cart`, `groups`, `orders`, `payments`, `refunds`, `delivery`, `packages`, `qr`, `buildings`, `residents`, `announcements`, `coupons`, `notifications`, `reviews`, `support`, `uploads`, `analytics`, `chat`.
- **Real-Time WebSocket Gateway**: `src/sockets/socketGateway.ts` broadcasting events to JWT-authenticated socket rooms (`user:<id>`, `shop:<id>`, `delivery:<id>`, `building:<id>`, `order:<id>`, `group:<id>`).

### C. Database Layer (`src/config/database.ts` & `src/models/`)
- **Primary Connection**: Loopback IPv4 `mongodb://127.0.0.1:27017/apnabazaar`.
- **Transaction Engine**: `runAtomicSession()` executes multi-document session transactions on MongoDB replica sets/Atlas and falls back to standalone queries gracefully on local dev environments.
- **Mongoose Schemas**:
  - `identity.models.ts`: `User`, `UserProfile`, `Customer`, `Vendor`, `DeliveryPartner`, `BuildingAdmin`, `Address`.
  - `catalog.models.ts`: `Shop`, `Category`, `Product`, `ProductPackOption`, `ShopVerificationDoc`.
  - `commerce.models.ts`: `Cart`, `CartItem`, `GroupCampaign`, `GroupDiscountTier`, `GroupParticipant`, `Order`, `ShopOrder`, `OrderItem`, `Payment`, `PaymentAllocation`, `VendorSettlement`, `Refund`, `Coupon`.
  - `deliveryQr.models.ts`: `DeliveryAssignment`, `DeliveryStop`, `DeliveryPackage`, `QRToken`, `QRScanHistory`, `DeliveryPayout`.
  - `building.models.ts`: `Building`, `BuildingFloor`, `Flat`, `ResidentMembership`, `BuildingDeliverySlot`, `Announcement`.
  - `operations.models.ts`: `Notification`, `NotificationDevice`, `Review`, `SupportTicket`, `OrderMessage`, `PlatformSetting`.

---

## 3. Architecture Safeguards & Integrity Checklist
- **No Dummy Data**: All workspace snapshots and store state hydrations compute from real MongoDB database documents.
- **Stateless Verification**: API endpoints validate authorization signatures server-side.
- **Single Active Delivery Lock**: Delivery partners are restricted to 1 active assignment (`activeCount < 1`).
- **Offline Duty Lock**: Riders cannot switch duty to **Offline** while holding an active assignment.
