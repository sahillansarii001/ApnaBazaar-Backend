# Vendor Panel – Data Flow Architecture

```text
VENDOR ACTION: Mark Order Ready for Pickup
       │
       ▼
Frontend: VendorOrdersScreen
       │ Calls updateOrderStatus(shopOrderId, 'READY_FOR_PICKUP')
       ▼
API Call: PATCH /api/v1/orders/vendor/orders/:shopOrderId/status ({ status: 'READY_FOR_PICKUP' })
       │ Headers: Authorization Bearer <token>
       ▼
Backend Controller: ordersRouter -> ordersService.updateShopOrderStatus
       │ Verifies Vendor authorization & shop ownership
       ▼
Database Operations:
       ├─ MongoDB: Updates `ShopOrder.status` = 'READY_FOR_PICKUP'
       ├─ MongoDB: Updates parent `Order.overallStatus` = 'READY_FOR_PICKUP'
       └─ MongoDB: Issues `QRToken` (purpose: 'PICKUP') under `QRTokenModel`
       ▼
Real-Time Gateway & Notifications:
       ├─ Emits socket event `order:status_updated` ('READY_FOR_PICKUP') to order room
       └─ Emits socket event `delivery:new_assignment` to nearby online delivery partners
       ▼
Affected Panels:
       ├─ Customer Panel: Order progress bar updates to "Ready for Pickup".
       └─ Delivery Partner Panel: Delivery request card appears with pickup stop details.
```
