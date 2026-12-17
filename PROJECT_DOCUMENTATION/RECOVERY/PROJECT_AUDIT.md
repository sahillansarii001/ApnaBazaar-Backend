# Phase 0 Recovery Audit – Project Discovery & Initial Findings

> **Audit Date**: December 17, 2026  
> **Environment Mode**: Development / Local (`NODE_ENV=development`)  
> **Backend Service**: Express.js REST API (`http://127.0.0.1:4000/api/v1`) & Socket.IO Gateway (`http://127.0.0.1:4000`)  
> **Frontend Application**: Expo SDK 58 / React Native Web & Mobile App (`http://localhost:8081`)  
> **Git Checkpoint**: `ApnaBazaar-Backend` (Branch `main`, Commit `6a394e5`) / `ApnaBazaar-Frontend` (Branch `main`, Commit `619f65a`)  

---

## 1. Safety Audit & System Checkpoint
- **Working Tree**: Both `ApnaBazaar-Backend` and `ApnaBazaar-Frontend` Git working trees are clean on branch `main`.
- **Database Safety**: Production databases and collections will remain untouched. Local test databases (`mongodb://127.0.0.1:27017/apnabazaar`) are used.
- **Environment Safety**: Secret keys (`JWT_SECRET`, `QR_SIGNING_SECRET`, `RAZORPAY_KEY_SECRET`) are loaded safely via `env.ts` without raw exposure in logs or frontend client bundles.

---

## 2. Platform Discovery Summary

The application is structured into two main workspaces:

```text
ApnaBazar/
├── ApnaBazaar-Backend/         # Express REST API, Mongoose Models, Socket Gateway
├── ApnaBazaar-Frontend/        # Expo SDK 58 / React Native 5 Role Workspace App
└── PROJECT_DOCUMENTATION/      # Centralized Technical Blueprint & Recovery System
```

### Discovered Role Panels (5 Operational Roles):
1. **Super Admin (`/(super-admin)`)**: Platform GMV analytics, vendor application queue (`Approve`/`Reject`/`Docs Requested`), rider eKYC queue, customer account controls (`Block`/`Reactivate`), global order pipeline, support tickets, and bulk actions (`/admin/vendors/applications/bulk`, `/admin/payouts/bulk-process`).
2. **Building Admin (`/(building-admin)`)**: Residential society profile, floor/flat hierarchy with occupant details (Owner, Tenant, Vacant, Phone), resident onboarding verification (`All`, `Verified`, `Pending`, `Rejected`), gate delivery slots with conflict detection, building announcements, and Group Deal creation & consolidation (`POST /api/v1/groups/:id/place-order`).
3. **Vendor (`/(vendor)`)**: Shop duty toggle (`Open`/`Closed`), SKU catalog management (base/discounted price, stock, photos), order fulfillment pipeline (`CONFIRMED` -> `PREPARING` -> `PACKED` -> `READY_FOR_PICKUP`), signed `ABQR1` package pickup QR generation, standardized vendor rejection codes (`OUT_OF_STOCK`, `STORE_CLOSED`, etc.), and settlement ledgers.
4. **Delivery Partner (`/(delivery)`)**: Duty status (`Online`/`Offline`), offline duty lock during active delivery (`ACCEPTED`, `PICKED_UP`, `OUT_FOR_DELIVERY`), single-active-delivery capacity lock (Max 1 active order per rider), atomic claim (`findOneAndUpdate`), camera & manual package pickup QR verification (`ABQR1` signed tokens & `PKG-` codes), customer doorstep handover QR verification (`ABQR1` & order `#AB-8492`), dynamic route map navigation (`/(delivery)/active-map`), and wallet payouts.
5. **Customer (`/(customer)`)**: Guest storefront browsing, global search, multi-shop shared cart, checkout with UPI/Card/COD, automatic order splitting into `ShopOrder`s, neighbourhood group buying launch and contribution, date-filtered order history (`Latest First`, `Oldest First`, `Group Deals`, `Delivered`), delivery address management with GPS/PIN autofill, and dynamic 5th navigation tab (`Sign In` vs `Profile`).

---

## 3. Discovered Technical Stack & Key Dependencies

| Architectural Layer | Implementation | Location / File | Verification Notes |
|---|---|---|---|
| **Frontend Framework** | Expo SDK 58, React Native, React 19 | `ApnaBazaar-Frontend/package.json` | Expo Router file-based navigation |
| **State Management** | Zustand (v4.5.2) | `src/store/*.ts` | Web-safe `localStorage` persistence via `persist` middleware |
| **API Client** | Native Fetch with `AbortController` | `src/services/apiClient.ts` | 15s request timeout & user-friendly error banners |
| **Real-Time Client** | Socket.IO Client (v4.7.5) | `src/services/socketClient.ts` | Room subscriptions & auto-reconnect loops |
| **Backend Framework** | Node.js v20+, Express.js (v4.19) | `ApnaBazaar-Backend/src/app.ts` | Modular REST API gateway (`/api/v1`) |
| **Database ODM** | Mongoose (v8.3.0) | `src/config/database.ts` | Loopback IPv4 (`127.0.0.1:27017`), transactions via `runAtomicSession` |
| **Real-Time Gateway** | Socket.IO Gateway | `src/sockets/socketGateway.ts` | Bi-directional room broadcasting |
| **Testing** | Jest (v29) | `tests/*.test.ts` | Integration test suites for Auth/RBAC, Commerce, and Delivery QR |

---

## 4. Phase 0 Audit Conclusion & Next Steps
- The application architecture is cleanly modularized into 21 backend modules and 5 frontend role tab stacks.
- All core Mongoose models, Express API routes, Zustand stores, and socket gateways are established and compiling with **0 errors**.
- **Delivered Deliverables**: 10 comprehensive recovery audit documents placed in `PROJECT_DOCUMENTATION/RECOVERY/`.
- **Status**: Phase 0 Audit complete. Ready for review and user approval before proceeding to Phase 1.
