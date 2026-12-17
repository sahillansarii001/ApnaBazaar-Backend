# 01 System Architecture & Technical Topology

## 1. High-Level System Architecture

ApnaBazar operates on a decoupled client-server architecture:
- **Client Tier**: Expo SDK 58 / React Native cross-platform application (Web, Android, iOS) running on `http://localhost:8081`.
- **Backend API Gateway Tier**: Express.js REST API server running on `http://127.0.0.1:5000/api/v1`.
- **Database Tier**: MongoDB document database running locally or via replica set (`mongodb://127.0.0.1:27017/apnabazaar`).
- **Real-Time Communication Tier**: WebSockets powered by Socket.IO (`http://127.0.0.1:5000`).

```mermaid
graph TB
    subgraph Client_Layer["Frontend Client (Expo SDK 58 / React Native)"]
        CustomerUI["Customer Panel (/(customer))"]
        VendorUI["Vendor Panel (/(vendor))"]
        DeliveryUI["Delivery Partner Panel (/(delivery))"]
        BuildingAdminUI["Building Admin Panel (/(building-admin))"]
        SuperAdminUI["Super Admin Panel (/(super-admin))"]
        ZustandStore["Zustand State Engine (Session & Data Stores)"]
        ApiClient["Fetch API Client (apiClient.ts)"]
        SocketClient["Socket.IO Client (socketClient.ts)"]
    end

    subgraph Server_Layer["Backend Server (Express.js / Node.js)"]
        Router["Express Router (/api/v1)"]
        AuthMiddleware["JWT Auth & RBAC Middleware"]
        Controllers["Module Controllers & Services (21 Modules)"]
        SocketGateway["Socket.IO Server Gateway"]
    end

    subgraph Database_Layer["Database & Integrations"]
        MongoDB[(MongoDB Database)]
        Cloudinary["Cloudinary API"]
        DigiLocker["DigiLocker eKYC"]
        Razorpay["Razorpay Gateway"]
    end

    CustomerUI --> ZustandStore
    VendorUI --> ZustandStore
    DeliveryUI --> ZustandStore
    BuildingAdminUI --> ZustandStore
    SuperAdminUI --> ZustandStore

    ZustandStore --> ApiClient
    ZustandStore --> SocketClient

    ApiClient -->|HTTP REST JSON| Router
    SocketClient -->|WebSocket Events| SocketGateway

    Router --> AuthMiddleware
    AuthMiddleware --> Controllers
    Controllers --> MongoDB
    Controllers --> SocketGateway

    Controllers --> Cloudinary
    Controllers --> DigiLocker
    Controllers --> Razorpay
```

---

## 2. Frontend Client Architecture

### A. Navigation & File-Based Routing (`src/app`)
Powered by `expo-router`, navigation is structured into role-specific nested layout stacks:
- `app/(auth)/`: Authentication routes (`role-portal.tsx`, `register.tsx`, `pending-approval.tsx`).
- `app/(customer)/`: Customer tab stack (`index.tsx`, `categories.tsx`, `group-deals/`, `orders.tsx`, `profile.tsx`, `cart.tsx`).
- `app/(vendor)/`: Vendor tab stack (`index.tsx`, `products.tsx`, `orders.tsx`, `group-deals.tsx`, `earnings.tsx`).
- `app/(delivery)/`: Delivery partner tab stack (`index.tsx`, `requests.tsx`, `active-map.tsx`, `shop-pickup.tsx`, `customer-delivery.tsx`, `earnings.tsx`, `profile.tsx`).
- `app/(building-admin)/`: Building admin tab stack (`index.tsx`, `residents.tsx`, `floors-flats.tsx`, `deliveries.tsx`, `announcements.tsx`, `profile.tsx`).
- `app/(super-admin)/`: Super admin tab stack (`index.tsx`, `vendor-verification.tsx`, `orders.tsx`, `customers.tsx`, `analytics.tsx`, `more.tsx`).

### B. State Management Architecture (Zustand Stores)
The frontend uses modular Zustand stores in `src/store/`:
1. `useSessionStore`: Manages user authentication, session JWT token, user profile, role workspace, delivery address, and pending auth redirect actions. Configured with Zustand `persist` middleware backed by web-safe `localStorage`.
2. `useCustomerStore`: Manages customer product catalog, categories, multi-shop cart, active group deals, orders, and promo banners.
3. `useVendorStore`: Manages Kirana shop state, products/SKUs, incoming vendor orders, stock levels, group deals, and settlement metrics.
4. `useDeliveryStore`: Manages rider duty state (`isOnline`), assigned delivery requests, active route steps, QR verification progress, and payout ledgers.
5. `useBuildingAdminStore`: Manages building profile, floor/flat hierarchy, resident verification requests, gate coordination slots, and society announcements.
6. `useSuperAdminStore`: Manages platform GMV metrics, vendor verification applications, delivery partner verifications, customer list, global orders, and support tickets.

### C. Authorization Guard (`useRoleWorkspaceGuard`)
Every role dashboard imports `useRoleWorkspaceGuard(requiredRole, hydrateFunction, socketEvents)`.
- If `session.role !== requiredRole`, it redirects the user to their authorized entry route (`ROLE_ENTRY_ROUTES[session.role]`) or `/(auth)/role-portal`.
- Automatically connects real-time WebSockets and hydrates domain store data on mount.

---

## 3. Backend Server Architecture

### A. Middleware Pipeline (`src/middleware`)
Every HTTP request passes through a structured middleware chain:
1. `corsMiddleware`: Enables cross-origin requests from web browsers and Expo devices.
2. `express.json()`: Parses incoming JSON request payloads up to 10MB.
3. `rateLimitMiddleware`: Restricts abuse on sensitive endpoints (e.g. login, OTP verification).
4. `authMiddleware`:
   - `authenticate`: Extracts Bearer JWT token from `Authorization` header, verifies signature via `jwt.verify`, and populates `req.principal`.
   - `requireRoles(...roles)`: Verifies `req.principal.activeRole` matches authorized roles (e.g., `VENDOR`, `DELIVERY_PARTNER`, `SUPER_ADMIN`).
   - `requireApprovedPartnerAccount`: Enforces that vendors and delivery partners must have `approvalStatus === 'APPROVED'` before accessing operational endpoints.
5. `validateMiddleware`: Validates request bodies against Zod schemas (`validateBody(schema)`), returning clean 400 validation error responses if invalid.
6. `errorMiddleware`: Global error handler converting typed `AppError`, Mongo duplicate keys (`code 11000`), and validation errors into normalized JSON error envelopes.

### B. Socket.IO Gateway (`src/sockets/socketGateway.ts`)
Handles bi-directional real-time communication:
- **Authentication**: Verifies JWT auth token on connection handshake.
- **Room Subscriptions**:
  - `subscribe:group` -> `group:<campaignId>`
  - `subscribe:order` -> `order:<orderId>`
  - `building:<buildingId>`
  - `delivery:<partnerId>`
- **Emitted Events**:
  - `group:quantity_updated`, `group:tier_unlocked`, `group:completed`
  - `order:status_updated`, `order:created`
  - `delivery:assigned`, `delivery:location_updated`
  - `building:resident_reviewed`, `building:announcement_published`

---

## 4. Environment & Resilience Strategy

- **Live Mode Toggle**: `appEnv.useMockData` in `src/constants/env.ts` defaults strictly to `false` unless explicitly forced with `EXPO_PUBLIC_USE_MOCK_DATA=true`.
- **API Request Timeout**: `requestJson` in `src/services/apiClient.ts` uses an explicit 15-second `AbortController` timeout to prevent hanging UI states during network drops.
- **Database Loopback**: `connectDatabase()` in `database.ts` handles IPv4 loopback (`127.0.0.1:27017`), supports replica set transactions (`runAtomicSession`), and logs actionable connection setup steps.
