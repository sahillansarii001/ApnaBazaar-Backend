# Customer Panel – Data Flow Architecture

```text
CUSTOMER ACTION: Pay & Place Order (Multi-Shop Checkout)
       │
       ▼
Frontend: MultiShopCartScreen -> CheckoutPaymentSheet
       │ Calls submitOrderCheckout(paymentMethod: 'UPI')
       ▼
API Call: POST /api/v1/orders/checkout
       │ Body: { deliveryAddress, paymentMethod: 'UPI', couponCode }
       │ Headers: Authorization Bearer <token>
       ▼
Backend Controller: ordersRouter -> ordersService.createCheckoutOrder
       │ Verifies Customer auth & cart items
       ▼
Database Operations:
       ├─ MongoDB: Creates parent `Order` (#AB-8492)
       ├─ MongoDB: Creates split `ShopOrder` for Shop A & `ShopOrder` for Shop B
       ├─ MongoDB: Creates `DeliveryAssignment` (status: 'PENDING_ACCEPTANCE')
       ├─ MongoDB: Creates `DeliveryPackage` records (`PKG-8492-01`, `PKG-8492-02`)
       └─ MongoDB: Clears customer `Cart` document (`items = []`)
       ▼
Real-Time Gateway & Notifications:
       ├─ Emits socket event `order:created` to Shop A & Shop B vendor rooms
       └─ Emits socket event `delivery:new_assignment` to nearby online delivery partners
       ▼
Affected Panels:
       ├─ Customer Panel: Cart resets, order appears under My Orders timeline with live status.
       ├─ Vendor Panel: Incoming orders appear under Vendor Orders queue.
       └─ Delivery Partner Panel: New delivery request card appears for online riders.
```
