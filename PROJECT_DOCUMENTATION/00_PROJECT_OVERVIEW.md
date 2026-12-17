# ApnaBazar – Comprehensive Project Overview & System Blueprint

> **System Version**: 1.0.0 Production Architecture  
> **Backend Base**: Node.js / Express / TypeScript / MongoDB Mongoose (`/api/v1`)  
> **Frontend Base**: Expo SDK 58 / React Native / React 19 / Zustand / Expo Router  
> **Real-Time Engine**: Socket.IO Gateway (`ws://`)  
> **Deployment Target**: Android App / iOS App / Web App (`http://localhost:8081` & `http://localhost:5000`)  

---

## 1. Executive Summary & Vision

**ApnaBazar** ("Har Zaroorat Ka Ek Bazaar") is a next-generation hyper-local e-commerce and neighbourhood group-buying platform designed specifically for residential societies, local Kirana merchants, and hyper-local delivery partners.

Unlike traditional single-store or monolithic e-commerce applications, ApnaBazar implements a **Multi-Role Hyper-Local Marketplace Architecture** operating across 5 distinct operational role panels:
1. **Customer Panel**: Hyper-local grocery browsing, multi-shop shared cart, neighbourhood group deals, live order tracking, and profile management.
2. **Vendor Panel**: Kirana shop management, SKU catalog management, inventory control, order preparation, pickup QR generation, and settlement ledgers.
3. **Delivery Partner Panel**: Duty status management (Online/Offline), single-active-delivery atomic claim system, QR-verified shop pickup, customer handover QR verification, and wallet earnings.
4. **Building Admin Panel**: Residential society onboarding, floor/flat registry management, resident membership verification, privacy-safe gate delivery oversight, and society announcements.
5. **Super Admin Panel**: Full platform control, merchant & rider eKYC verification gates, GMV analytics, global order timeline, customer account blocks, and support ticket resolution.

---

## 2. Core Value Proposition & System Innovations

### A. Neighbourhood Group Buying Engine
- **Bulk Discount Tiers**: Customers and Kirana vendors launch time-limited campaign deals for specific products (e.g. Basmati Rice, Atta, Cooking Oil) targeting residential buildings.
- **Stock Protection**: Stock is reserved atomically in MongoDB upon group join. If the target quantity is unlocked before expiration, individual discounted orders and invoices are generated automatically. If target is missed, reserved stock is released and participants are refunded without silent charges.

### B. Multi-Shop Shared Cart & Atomic Order Splitting
- **Unified Checkout**: Shoppers add items from multiple nearby Kirana shops into a single cart. The system calculates subtotals, savings, coupons, and building delivery fees into one final bill.
- **Atomic Shop Order Creation**: Behind the scenes, the backend splits the single customer order into separate `ShopOrder` records. Each vendor only sees and fulfills items ordered from their own store.

### C. Cryptographic QR Verification Pipeline
- **Shop Pickup Verification**: Vendors generate or print signed `ABQR1` package QR stickers. Assigned delivery partners scan the QR code using the app camera (or verify the package code) before packages can be marked `Picked Up`.
- **Customer Handover Verification**: At the customer's doorstep, the rider scans the customer's `HANDOVER` QR token (or inputs the order number). Replay attacks, wrong riders, or invalid nonces are rejected, preventing false delivery claims.

### D. Strict Availability & Single-Active-Delivery Enforcement
- **Duty Lock**: Delivery partners cannot switch duty status to **Offline** while an active delivery (`ACCEPTED`, `PICKED_UP`, `OUT_FOR_DELIVERY`) is assigned to them.
- **Single Active Order Capacity**: Delivery partners are strictly limited to **1 active delivery** at a time. Atomic MongoDB transactions (`findOneAndUpdate`) guarantee no two partners can claim the same order simultaneously.

---

## 3. Technology Stack & Framework Matrix

| Layer | Technology | Version | Key Libraries & Purpose |
|---|---|---|---|
| **Frontend Framework** | Expo / React Native | Expo SDK 58, React 19 | Cross-platform mobile (Android/iOS) and Web UI |
| **Routing** | Expo Router | File-based Routing | Nested stack, tab, and modal navigation (`src/app`) |
| **State Management** | Zustand | v4.5.2 | Web-safe `localStorage` session persistence (`persist` middleware) |
| **Form Validation** | React Hook Form & Zod | v7.51.0 / v3.22.4 | Type-safe form validation for registration and editing |
| **Backend Framework** | Node.js / Express | Node v20+, Express v4.19 | REST API Gateway (`/api/v1`) with TypeScript |
| **Database** | MongoDB & Mongoose | Mongoose v8.3.0 | Document database with replica set transactions (`runAtomicSession`) |
| **Real-Time Engine** | Socket.IO | v4.7.5 | WebSockets for group progress, order tracking & duty broadcasts |
| **File Storage** | Cloudinary | Multer + Cloudinary | Storefront photos, building photos, and document uploads |
| **eKYC & Identity** | DigiLocker Adapter | Integration API | Aadhaar eKYC verification for delivery partners |
| **Payment Gateway** | Razorpay Adapter | Razorpay Webhooks | UPI, Card, Net Banking, and COD payment capture |
| **Testing** | Jest / Supertest | Jest v29 | Automated REST API, RBAC guard, and unit testing |

---

## 4. Operational Role Panel Architecture Overview

```mermaid
graph TD
    SA[Super Admin Panel] -->|Verifies Merchants & Riders| V[Vendor Panel]
    SA -->|Verifies Delivery Partners| DP[Delivery Partner Panel]
    SA -->|Platform Oversight & Analytics| BA[Building Admin Panel]
    
    C[Customer Panel] -->|Places Multi-Shop Orders| V
    C -->|Joins Neighbourhood Deals| V
    
    V -->|Packs Items & Generates Pickup QR| DP
    DP -->|Scans Pickup & Delivers Package| C
    
    BA -->|Coordinates Gate Delivery Slots| DP
    BA -->|Verifies Flat Residency| C
```

---

## 5. Repository & Project Structure

The project is structured as a dual-repository root project containing both backend and frontend applications:

```text
ApnaBazar/
├── ApnaBazaar-Backend/         # Express.js REST API & Socket Server
│   ├── src/
│   │   ├── config/             # Database, Env, Logger & Swagger OpenAPI setup
│   │   ├── constants/          # Domain rules, statuses & error codes
│   │   ├── integrations/       # Cloudinary, DigiLocker, Google Maps, Razorpay
│   │   ├── middleware/         # Auth (JWT/RBAC), Error, RateLimit, Validation
│   │   ├── models/             # Mongoose DB Schemas (Identity, Catalog, Commerce, etc.)
│   │   ├── modules/            # 21 domain feature modules (Orders, Groups, Delivery, etc.)
│   │   ├── seeds/              # Initial seed script
│   │   ├── sockets/            # Real-time Socket.IO gateway & event emitters
│   │   └── server.ts           # HTTP & Socket server bootstrap
│   └── package.json
│
├── ApnaBazaar-Frontend/        # Expo / React Native App
│   ├── src/
│   │   ├── app/                # Expo Router screen routes
│   │   ├── components/         # Shared UI components (Buttons, Modals, Forms, Navigation)
│   │   ├── constants/          # Environment configuration & role routes
│   │   ├── features/           # Feature screens grouped by role (Customer, Vendor, etc.)
│   │   ├── hooks/              # Custom hooks (e.g. useRoleWorkspaceGuard)
│   │   ├── services/           # API client, WebSockets, and domain REST services
│   │   ├── store/              # Zustand stores (session, customer, vendor, delivery, etc.)
│   │   ├── theme/              # Tokens (palette, radii, spacing, elevation, typography)
│   │   └── types/              # Domain interfaces & API contracts
│   └── package.json
│
└── PROJECT_DOCUMENTATION/      # Centralized Technical Documentation System
```

---

## 6. Document Roadmap

The `PROJECT_DOCUMENTATION/` directory serves as the complete technical source of truth:
- **`01_SYSTEM_ARCHITECTURE.md`**: Client-server topology, middleware, state management, socket gateway.
- **`02_DATABASE_ARCHITECTURE.md`**: Mongoose schemas, relationships, collections, ER diagrams.
- **`03_API_DOCUMENTATION.md`**: Exhaustive REST API reference across all 21 modules.
- **`04_GLOBAL_DATA_FLOW.md`**: Cross-panel data flow maps and step-by-step transaction traces.
- **`05_AUTHENTICATION_AND_ROLES.md`**: Auth pipeline, RBAC enforcement, session persistence, 3-step onboarding.
- **`PANELS/`**: Individual documentation for Super Admin, Building Admin, Vendor, Delivery Partner, and Customer.
- **`WORKFLOWS/`**: Deep dive into registration, products, orders, payments, delivery, inventory, notifications, and refunds.
- **`INTEGRATIONS/`**: Technical specs for frontend-backend connection, database resilience, WebSockets, and 3rd party APIs.
- **`TESTING/`**: Test suite specification, functional test cases, E2E test scenarios.
- **`MASTER_FEATURE_CHECKLIST.md`**: Live implementation verification checklist for all features.
