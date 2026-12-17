# Delivery Partner Panel – Feature Reference

## 1. Duty Availability Management
- **Feature**: Toggle duty status `Online` or `Offline`.
- **Duty Lock**: Cannot go offline while an active delivery (`ACCEPTED`, `PICKED_UP`, `OUT_FOR_DELIVERY`) is assigned. Backend rejects with `400 Bad Request`.

## 2. Atomic Order Claiming & Single Active Order Lock
- **Capacity Constraint**: Strictly limited to 1 active delivery at a time (`activeCount < 1`).
- **Atomic MongoDB Claim**: `findOneAndUpdate` with condition `{ status: 'PENDING_ACCEPTANCE' }` prevents race conditions between riders.

## 3. Shop Pickup QR Verification
- **Feature**: Scans signed `ABQR1` QR sticker or inputs package code (`PKG-8492-01`) using camera or manual input.
- **Effect**: Verifies `pickupVerified = true` under `DeliveryPackageModel`. Once all packages pass, order status updates to `PICKED_UP` / `OUT_FOR_DELIVERY`.

## 4. Customer Doorstep Handover QR Verification
- **Feature**: Scans customer `HANDOVER` QR token (or inputs order number `#AB-8492`).
- **Effect**: Verifies `handoverVerified = true`, completes delivery, credits rider wallet `availableBalance`, and releases active delivery lock.

## 5. Wallet Payouts & Earnings Ledger
- **Feature**: View delivery payout ledgers (`+₹64`, `+₹43`) and execute bank payout withdrawals (`POST /api/v1/delivery/payouts/withdraw`).
