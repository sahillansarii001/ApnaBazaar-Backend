# Phase 0 Recovery Audit – Master Recovery Plan & Roadmap

## 1. Overview & Strategy
This document outlines the controlled phase-by-phase execution plan for verifying, stabilizing, and validating the ApnaBazar application ecosystem.

---

## 2. Controlled Execution Phase Plan

### Phase 0 – Project Discovery and Safety (Completed)
- **Status**: **PASS**
- **Deliverables**: 10 comprehensive recovery audit documents created in `PROJECT_DOCUMENTATION/RECOVERY/`. Both Git working trees (`ApnaBazaar-Backend` and `ApnaBazaar-Frontend`) verified clean on branch `main`.

### Phase 1 – Fix Application Foundation
- **Target**: Ensure zero build/typecheck errors, database loopback connectivity, CORS configuration, health endpoints, and global error handling.
- **Verification Method**: `npm run typecheck` in backend & `npx tsc --noEmit` in frontend; `GET /health` endpoint verification.

### Phase 2 – Authentication and Role Permissions
- **Target**: Verify JWT authentication, session rehydration, role isolation (`CUSTOMER`, `VENDOR`, `DELIVERY_PARTNER`, `BUILDING_ADMIN`, `SUPER_ADMIN`), approval gates (`/(auth)/pending-approval`), and direct URL access guards.
- **Verification Method**: Test accounts per role, RBAC guard integration tests (`tests/auth-rbac.test.ts`).

### Phase 3 – Database and API Consistency
- **Target**: Eliminate mock/hardcoded stats, verify real Mongoose queries, schema relationships, atomic session transactions (`runAtomicSession`), and standard error response envelopes.
- **Verification Method**: Database CRUD operations & Jest integration suites (`tests/commerce-groupbuying.test.ts`).

### Phase 4 – Panel-by-Panel Recovery
- **Target**: Systematic audit and verification of every screen, form, button, filter, modal, and ledger across:
  1. Super Admin Panel (`/(super-admin)`)
  2. Building Admin Panel (`/(building-admin)`)
  3. Vendor Panel (`/(vendor)`)
  4. Delivery Partner Panel (`/(delivery)`)
  5. Customer Panel (`/(customer)`)
- **Verification Method**: Action table validation & cross-panel status propagation.

### Phase 5 – Normal Order Workflow & QR Verification
- **Target**: Complete lifecycle verification: `PLACED` -> `VENDOR_ACCEPTED` -> `PREPARING` -> `PACKED` -> `READY_FOR_PICKUP` -> `PICKED_UP` (Signed `ABQR1` scan) -> `OUT_FOR_DELIVERY` -> `DELIVERED` (Customer handover QR scan).
- **Verification Method**: End-to-end order execution & Jest test suite (`tests/delivery-qr-buildings.test.ts`).

### Phase 6 – Group Deal Workflow
- **Target**: Building Admin group deal creation, resident requirement submission, consolidated quantity calculations, Building Admin `PLACE GROUP ORDER` submission, vendor order fulfillment, and building gate delivery.
- **Verification Method**: Group campaign lifecycle execution & socket event verification (`group:quantity_updated`, `group_deal:order_placed`).

### Phase 7 – Payment and COD Recovery
- **Target**: Razorpay online payment verification (HMAC signature validation), Cash on Delivery (COD) collection by delivery partner (`CASH_COLLECTED`), and Super Admin COD cash remittance reconciliation.
- **Verification Method**: Online payment intent verification & COD reconciliation workflow.

### Phase 8 – Vendor Wallet and Withdrawals
- **Target**: Vendor bank details registration (`PUT /api/v1/vendors/bank-details`), IFSC validation, masked account display (`HDFC ••4821`), available balance reservation, and Super Admin bulk payout approval (`POST /api/v1/admin/payouts/bulk-process`).
- **Verification Method**: Balance category verification & bank payout execution.

### Phase 9 – Real-Time Synchronization
- **Target**: Validate Socket.IO event gateway broadcasting across rooms (`user:<id>`, `shop:<id>`, `delivery:<id>`, `building:<id>`, `order:<id>`, `group:<id>`).
- **Verification Method**: Socket event emission & multi-session real-time updates.

### Phase 10 – UI, UX and Error Handling
- **Target**: Mobile viewport responsiveness, SafeArea insets, touch target sizing, clean empty states, error banners, loading steppers, and zero console errors.
- **Verification Method**: Cross-device responsiveness audit & error state checks.

### Phase 11 – Automated Testing & End-to-End Verification
- **Target**: Execute full automated test suite, verify 8 acceptance scenarios (Scenarios A through H), and confirm zero regression errors.
- **Verification Method**: `npm run typecheck`, `npx tsc --noEmit`, and Jest test execution.

### Phase 12 – Final Recovery Report
- **Target**: Generate final recovery report under `PROJECT_DOCUMENTATION/RECOVERY/FINAL_RECOVERY_REPORT.md`.

---

## 3. Phase 0 Audit Sign-Off
Phase 0 Discovery & Safety Audit is complete and documented. Ready to present findings for user review and approval before starting Phase 1 execution.
