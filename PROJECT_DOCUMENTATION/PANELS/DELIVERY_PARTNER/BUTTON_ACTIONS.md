# Delivery Partner Panel – Interactive Element & Button Action Table

| Page | Element / Button | Trigger Action | Frontend Handler | API Endpoint | Backend Operation | Database Effect | Next Action / Response |
|---|---|---|---|---|---|---|---|
| `Home` | `Go Online / Go Offline` | Toggle duty availability | `toggleOnline()` | `PATCH /delivery/duty-status` | `deliveryService.setDutyStatus` | `DeliveryPartner.isOnline` toggled | Shift status card updates |
| `Requests` | `Accept Delivery` | Claim delivery assignment | `acceptAssignment(id)` | `POST /delivery/assignments/:id/accept` | `deliveryService.acceptAssignment` | `DeliveryAssignment.partnerId` set, status='ACCEPTED' | Routes to `/(delivery)/active-map` |
| `Requests` | `Reject` | Return task to pool | `rejectAssignment(id)` | `POST /delivery/assignments/:id/reject` | `deliveryService.rejectAssignment` | Unsets `partnerId` on assignment | Task removed from request list |
| `Shop Pickup` | `Verify` | Verify package QR/code | `handleVerifyScannedQrToken(token)` | `POST /qr/verify` | `qrService.verifyScannedQrToken` | Sets `DeliveryPackage.pickupVerified = true` | Package checklist item checked |
| `Shop Pickup` | `Mark Picked Up` | Progress to delivery | `router.push('/(delivery)/customer-delivery')` | `POST /delivery/assignments/:id/out-for-delivery` | `deliveryService.startOutForDelivery` | `DeliveryAssignment.status = 'OUT_FOR_DELIVERY'` | Routes to customer delivery screen |
| `Customer Delivery` | `Mark as Delivered` | Complete customer handover | `handleCompleteDelivery()` | `POST /delivery/assignments/:id/complete` | `deliveryService.completeDelivery` | Sets `status = 'DELIVERED'`, credits `availableBalance` | Active delivery cleared, routes to `/(delivery)` |
| `Earnings` | `Withdraw` | Withdraw wallet earnings | `withdrawPayout()` | `POST /delivery/payouts/withdraw` | `deliveryService.requestPartnerPayout` | Sets `availableBalance = 0`, creates `DeliveryPayout` | Available balance resets, payout recorded |
