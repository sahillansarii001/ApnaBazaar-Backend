# Integration Reference – Real-Time Socket.IO Event Gateway

## 1. Socket.IO Gateway Setup
- **Server File**: `src/sockets/socketGateway.ts`
- **Client File**: `src/services/socketClient.ts`
- **WebSocket URL**: `ws://127.0.0.1:5000`
- **Handshake Auth**: `auth: { token: "Bearer JWT" }`

---

## 2. Complete Socket.IO Event Dictionary

| Socket Event Name | Publisher | Event Payload | Target Room / Subscribers | Description |
|---|---|---|---|---|
| `new_order_received` | Backend | `{ orderId, shopOrderId, orderNumber, amount }` | `user:<vendorUserId>` | Alerts Kirana vendor of a new incoming customer order |
| `vendor_order_accepted` | Backend | `{ orderId, shopOrderId, status: 'VENDOR_ACCEPTED' }` | `order:<orderId>` | Notifies customer and admin that vendor accepted order & generated QR |
| `vendor_order_rejected` | Backend | `{ orderId, shopOrderId, status: 'VENDOR_REJECTED', reason }` | `order:<orderId>` | Notifies customer and admin that vendor rejected order |
| `order_preparing` | Backend | `{ orderId, status: 'PREPARING' }` | `order:<orderId>` | Updates customer order timeline to "Order Preparation Started" |
| `order_packed` | Backend | `{ orderId, status: 'PACKED' }` | `order:<orderId>` | Updates customer order timeline to "Order Packed" |
| `order_ready_for_pickup` | Backend | `{ orderId, status: 'READY_FOR_PICKUP' }` | `order:<orderId>` | Updates customer timeline & alerts online riders in zone |
| `delivery_partner_assigned` | Backend | `{ assignmentId, partnerId, status: 'ACCEPTED' }` | `order:<orderId>` | Notifies customer, vendor & admin of assigned delivery rider |
| `delivery_partner_arrived` | Backend | `{ assignmentId, partnerId, location }` | `order:<orderId>` | Alerts vendor and customer that rider has arrived at shop/gate |
| `qr_verification_success` | Backend | `{ orderId, packageCode, purpose: 'PICKUP' }` | `order:<orderId>` | Confirms package QR scan verification success |
| `order_picked_up` | Backend | `{ orderId, status: 'PICKED_UP' }` | `order:<orderId>` | Updates customer timeline to "QR Verified & Picked Up" |
| `order_out_for_delivery` | Backend | `{ orderId, status: 'OUT_FOR_DELIVERY' }` | `order:<orderId>` | Updates customer timeline to "Out for Delivery" |
| `order_delivered` | Backend | `{ orderId, status: 'DELIVERED', deliveredAt }` | `order:<orderId>` | Updates customer, vendor, rider, and admin screens to "Delivered" |
| `order_cancelled` | Backend | `{ orderId, status: 'CANCELLED', reason }` | `order:<orderId>` | Notifies all panels of order cancellation |
| `group:quantity_updated` | Backend | `{ campaignId, currentQuantity, currentTierPrice }` | `group:<campaignId>` | Live progress bar update for active group buying campaign |
| `delivery:duty_updated` | Backend | `{ partnerId, isOnline }` | `admin:super_admin` | Updates Super Admin live rider online count |
