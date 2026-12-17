# Delivery Partner Panel – Data Flow Architecture

```text
DELIVERY PARTNER ACTION: Complete Customer Handover
       │
       ▼
Frontend: DeliveryCustomerHandoverScreen
       │ Calls completeActiveDelivery(assignmentId, handoverQrToken)
       ▼
API Call: POST /api/v1/delivery/assignments/:assignmentId/complete ({ handoverQrToken: '#AB-8492' })
       │ Headers: Authorization Bearer <token>
       ▼
Backend Controller: deliveryRouter -> deliveryService.completeDelivery
       │ Verifies Rider authorization, duty state, & pickup verification
       ▼
Database Operations:
       ├─ MongoDB: Verifies `QRTokenModel` handover token
       ├─ MongoDB: Updates `DeliveryPackage.handoverVerified` = true
       ├─ MongoDB: Updates `DeliveryAssignment.status` = 'DELIVERED'
       ├─ MongoDB: Updates parent `Order.overallStatus` = 'DELIVERED' & `paymentStatus` = 'CAPTURED'
       ├─ MongoDB: Credits rider wallet `DeliveryPartner.availableBalance` (+$64) & `todayDeliveries` (+1)
       ├─ MongoDB: Creates `DeliveryPayoutModel` credit record
       └─ MongoDB: Releases vendor pending settlement into `Shop.availableBalance`
       ▼
Real-Time Gateway & Notifications:
       ├─ Emits socket event `order:status_updated` ('DELIVERED') to order room
       └─ Queues push notification to Customer: "Delivered: #AB-8492"
       ▼
Affected Panels:
       ├─ Customer Panel: Order screen updates to Delivered, rate order prompt shown.
       ├─ Vendor Panel: Order completes, funds moved to available balance.
       ├─ Super Admin Panel: Platform GMV metrics update.
       └─ Delivery Partner Panel: Active delivery lock released, rider remains Online for next request.
```
