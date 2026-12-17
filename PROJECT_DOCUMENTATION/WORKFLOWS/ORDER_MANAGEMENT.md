# Workflow Documentation – Order Management & Complete Order Lifecycle

## 1. Overview & Business Rules
The order lifecycle in ApnaBazar represents a multi-role, real-time progression from customer checkout to doorstep handover.
- **Stateless Authorization**: All status transitions are validated on the backend API server. Invalid or skipped transitions are rejected with `400 Bad Request`.
- **Atomic Order Splitting**: One customer checkout splits parent `Order` (#AB-8492) into shop-specific `ShopOrder` records (e.g. #AB-8492-S1, #AB-8492-S2).
- **QR Pickup & Handover Verification**: Physical package pickup at Kirana stores requires scanning vendor-generated `ABQR1` QR stickers. Customer delivery completion requires scanning customer handover QR tokens.

---

## 2. Complete Order Status Transition Flow

```text
CUSTOMER CHECKOUT
       │
       ▼
PENDING_PAYMENT / CONFIRMED
       │
       ├─► Vendor Receives Order Request (new_order_received)
       │
       ├──► VENDOR REJECTS -> VENDOR_REJECTED / CANCELLED (vendor_order_rejected) -> Refund Processed
       │
       └──► VENDOR ACCEPTS -> VENDOR_ACCEPTED / ACCEPTED (vendor_order_accepted)
               │ (Generates signed ABQR1 QR verification token)
               ▼
           PREPARING (order_preparing)
               │
               ▼
           PACKED (order_packed)
               │
               ▼
           READY_FOR_PICKUP (order_ready_for_pickup)
               │ (Order pool broadcast to online riders)
               ▼
           ASSIGNED_FOR_DELIVERY (delivery_partner_assigned)
               │ (Rider claims single active assignment lock)
               ▼
           DELIVERY PARTNER SCANS VENDOR QR -> PICKED_UP (qr_verification_success & order_picked_up)
               │
               ▼
           OUT_FOR_DELIVERY (order_out_for_delivery)
               │
               ▼
           RIDER SCANS CUSTOMER QR / HANDOVER -> DELIVERED (order_delivered)
               │
               ▼
           [COMPLETED & PAYOUT CREDITED]
           - Customer payment status set to CAPTURED
           - Rider wallet credited (+$64)
           - Vendor pending settlement released to available balance
           - Rider active delivery lock released
```

---

## 3. Customer Visual Order Tracking Timeline

The customer panel (`/(customer)/orders`) renders a real-time order tracking timeline reflecting exact database timestamps:

```text
✓ Order Placed                           (Placed At: 10:15 AM)
       │
       ▼
✓ Vendor Received Order                  (Confirmed: 10:16 AM)
       │
       ▼
✓ Vendor Accepted Order                  (Accepted: 10:18 AM)
       │
       ▼
✓ Order Preparation Started              (Preparing: 10:20 AM)
       │
       ▼
✓ Order Packed                           (Packed: 10:28 AM)
       │
       ▼
✓ Ready for Pickup                       (Ready: 10:30 AM)
       │
       ▼
✓ Delivery Partner Assigned              (Assigned: 10:32 AM)
       │
       ▼
✓ QR Verified & Order Picked Up          (Picked Up: 10:38 AM)
       │
       ▼
● Out for Delivery                       (En Route: 10:40 AM)
       │
       ▼
○ Delivered                              (Pending Handover)
```

---

## 4. Vendor Acceptance & Packing Pipeline
1. **Incoming Notification**: Vendor panel receives `new_order_received` socket notification with Order ID, customer details, ordered items, quantity, subtotal, and delivery address.
2. **Accept Order Action**:
   - `PATCH /api/v1/vendors/orders/:id/status` (`status: 'preparing'`) -> Updates status to `VENDOR_ACCEPTED` / `ACCEPTED`.
   - Issues signed `ABQR1` QR verification token saved securely under `QRTokenModel`.
   - Emits `vendor_order_accepted` socket event.
3. **Reject Order Action**:
   - `POST /api/v1/vendors/orders/:id/reject` ({ reason: "Item out of stock" }).
   - Updates status to `VENDOR_REJECTED` / `CANCELLED`.
   - Reverses stock deductions and triggers refund workflow.
4. **Order Packing Progression**:
   - Merchant updates status: `VENDOR_ACCEPTED` -> `PREPARING` -> `PACKED` -> `READY_FOR_PICKUP`.
   - Each transition emits Socket.IO events (`order_preparing`, `order_packed`, `order_ready_for_pickup`) to update the customer timeline in real time.
