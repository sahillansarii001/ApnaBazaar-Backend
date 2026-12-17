# Workflow Documentation – Delivery Operations & QR Verification Pipeline

## 1. Strict Delivery Business Rules

### Rule 1: Online / Offline Duty Availability Management
- When a delivery partner switches status to **ONLINE** (`PATCH /api/v1/delivery/duty-status`), `isOnline` and `isAvailable` are set to `true` in MongoDB.
- Only online partners with `verificationStatus === 'APPROVED'` are eligible to receive incoming delivery requests.
- When **OFFLINE**, partners do not receive delivery request notifications.

### Rule 2: Single Active Order Capacity Lock (Max 1 Order)
- A delivery partner can handle **ONLY ONE active order at a time**.
- Enforced backend validation:
  - `acceptAssignment()` counts active assignments (`ACCEPTED`, `PICKED_UP`, `OUT_FOR_DELIVERY`). If `activeCount >= 1`, backend throws `409 Conflict` (`"You already have an active delivery. Please complete your current order first."`).
  - Atomic claim: `findOneAndUpdate({ _id: assignmentId, status: 'PENDING_ACCEPTANCE' })` prevents two riders from claiming the same order.

### Rule 3: Duty Lock During Active Delivery
- A delivery partner **CANNOT switch to OFFLINE while an order is active**.
- Backend validation: `setDutyStatus(false)` queries `DeliveryAssignmentModel.exists({ partnerId, status: { $in: ['ACCEPTED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] } })`. If active delivery exists, backend rejects request with `400 Bad Request`:
  `"You cannot go offline while you have an active delivery. Please complete your current order first."`

---

## 2. Dual QR Verification Pipeline

```text
1. RIDER ARRIVES AT VENDOR SHOP
   Rider opens assigned order -> Taps "Scan Vendor QR"
   Scans signed ABQR1 QR sticker or inputs package code (e.g. PKG-8492-01)
   POST /api/v1/qr/verify ({ token: 'ABQR1...', purpose: 'PICKUP' })
   
   Backend Verification Steps:
   - Verifies rider auth & assignment ownership
   - Verifies QR token hash & expiration
   - Checks single-use token constraint
   - Sets DeliveryPackage.pickupVerified = true
   - Atomically updates order status to PICKED_UP & OUT_FOR_DELIVERY
   - Emits qr_verification_success & order_picked_up socket events

2. RIDER ARRIVES AT CUSTOMER FLAT
   Rider arrives at doorstep -> Customer displays Handover QR (or order number #AB-8492)
   Rider scans QR or taps "Mark as Delivered"
   POST /api/v1/delivery/assignments/:id/complete ({ handoverQrToken: '#AB-8492' })
   
   Backend Verification Steps:
   - Verifies customer handover token / order number
   - Sets DeliveryPackage.handoverVerified = true
   - Updates Order.overallStatus = 'DELIVERED' & paymentStatus = 'CAPTURED'
   - Credits rider wallet availableBalance (+$64)
   - Releases vendor pending settlement to available balance
   - Releases rider active delivery lock (activeCount = 0)
   - Emits order_delivered socket event
```
