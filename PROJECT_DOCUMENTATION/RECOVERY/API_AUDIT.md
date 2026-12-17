# Phase 0 Recovery Audit – Backend REST API Audit

## 1. API Architecture Overview
- **Framework**: Express.js (v4.19)
- **Base Route**: `/api/v1`
- **Port**: 4000
- **Total Feature Modules**: 21
- **Auth Guard**: `authenticate` middleware enforcing Bearer JWT signatures (`env.JWT_SECRET`).
- **Role Guard**: `requireRoles(...roles)` checking `req.principal.activeRole`.
- **Partner Verification Guard**: `requireApprovedPartnerAccount` checking `approvalStatus === 'APPROVED'`.

---

## 2. API Endpoint Audit Matrix

| Module | HTTP Method & Route | Auth Guard | Role Guard | Controller Service | Response Envelope Status |
|---|---|---|---|---|---|
| `auth` | `POST /auth/login` | None | Public | `authService.loginWithCredentials` | **VERIFIED**: Returns JWT token & session |
| `auth` | `POST /auth/register` | None | Public | `authService.registerUserStep1` | **VERIFIED**: Step 1 user creation |
| `auth` | `POST /auth/otp/verify` | None | Public | `authService.verifyRegistrationOtp` | **VERIFIED**: Step 2 OTP verification |
| `auth` | `POST /auth/set-password` | None | Public | `authService.setPasswordStep3` | **VERIFIED**: Step 3 Password hash & token |
| `auth` | `GET /auth/me` | Bearer | Any | `authService.getCurrentSession` | **VERIFIED**: Session rehydration |
| `users` | `PATCH /users/me/profile` | Bearer | Any | `userProfileService.updateAccountProfileDetails` | **VERIFIED**: Profile edit submission |
| `shops` | `GET /shops` | None | Public | `shopsService.listPublicShops` | **VERIFIED**: Open Kirana shops feed |
| `shops` | `PATCH /shops/me/status` | Bearer | Vendor | `shopsService.updateStatus` | **VERIFIED**: Shop Open/Closed toggle |
| `products` | `POST /products` | Bearer | Vendor | `productsService.createProduct` | **VERIFIED**: SKU catalog addition |
| `cart` | `POST /cart/items` | Bearer | Customer | `cartService.addItem` | **VERIFIED**: Multi-shop cart steppers |
| `orders` | `POST /orders/checkout` | Bearer | Customer | `ordersService.createMultiShopCheckout` | **VERIFIED**: Atomic order splitting |
| `orders` | `GET /orders/me` | Bearer | Customer | `ordersService.listCustomerOrders` | **VERIFIED**: Date-filtered order history |
| `vendors` | `PATCH /vendors/orders/:id/status` | Bearer | Vendor | `vendorsService.updateVendorOrderStatus` | **VERIFIED**: Fulfillment pipeline |
| `vendors` | `POST /vendors/orders/:id/reject` | Bearer | Vendor | `vendorsService.rejectVendorOrder` | **VERIFIED**: Rejection code & reason |
| `vendors` | `PUT /vendors/bank-details` | Bearer | Vendor | `vendorsService.updateBankDetails` | **VERIFIED**: Bank account verification |
| `groups` | `POST /groups` | Bearer | Building Admin / Vendor / Customer | `groupsService.createCampaign` | **VERIFIED**: Group deal creation |
| `groups` | `POST /groups/:id/join` | Bearer | Customer | `groupsService.joinOrUpdateContribution` | **VERIFIED**: Resident contribution |
| `groups` | `POST /groups/:id/place-order` | Bearer | Building Admin | `groupsService.placeConsolidatedGroupOrder` | **VERIFIED**: Consolidated group order |
| `delivery` | `PATCH /delivery/duty-status` | Bearer | Delivery | `deliveryService.setDutyStatus` | **VERIFIED**: Online/Offline duty lock |
| `delivery` | `POST /delivery/assignments/:id/accept` | Bearer | Delivery | `deliveryService.acceptAssignment` | **VERIFIED**: Atomic single-order claim |
| `qr` | `POST /qr/verify` | Bearer | Delivery / Admin | `qrService.verifyScannedQrToken` | **VERIFIED**: QR & package code scan |
| `delivery` | `POST /delivery/assignments/:id/complete` | Bearer | Delivery | `deliveryService.completeDelivery` | **VERIFIED**: Doorstep handover & payout |
| `buildings` | `POST /buildings/me/floors/:floorId/flats` | Bearer | Building Admin | `buildingsService.addFlat` | **VERIFIED**: Flat & occupant details |
| `buildings` | `PATCH /buildings/me/slots/:id/toggle` | Bearer | Building Admin | `buildingsService.toggleDeliverySlot` | **VERIFIED**: Gate slot conflict check |
| `admin` | `PATCH /admin/vendors/applications/bulk` | Bearer | Super Admin | `adminService.bulkReviewVendorApplications` | **VERIFIED**: Bulk vendor review |
| `admin` | `POST /admin/payouts/bulk-process` | Bearer | Super Admin | `adminService.bulkProcessPayouts` | **VERIFIED**: Bulk payout processing |
| `chat` | `GET/POST /chat/orders/:orderId/messages` | Bearer | Authorized Roles | `chatService.sendOrderMessage` | **VERIFIED**: Real-time order chat |

---

## 3. Global Error Handling & Resiliency
- Express global `errorMiddleware` transforms errors into typed `{ success: false, message, errorCode, timestamp }` JSON envelopes.
- Route timeouts and missing parameters return clean 400/404 responses without server crashes.
