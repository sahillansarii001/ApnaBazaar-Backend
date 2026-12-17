# Workflow Documentation – Real-Time WebSockets & Push Notifications

## 1. Real-Time Engine (Socket.IO)
The backend runs a Socket.IO gateway (`src/sockets/socketGateway.ts`) broadcasting real-time events:
- `group:quantity_updated`: Broadcasts group buying progress & price drops.
- `order:created`: Notifies Kirana shops of new incoming orders.
- `order:status_updated`: Notifies customers and admins of order progression (`Preparing`, `Out for Delivery`, `Delivered`).
- `delivery:new_assignment`: Alerts online riders in the zone of nearby orders.
- `building:resident_reviewed`: Notifies resident of society membership approval.

---

## 2. Push Notifications
Powered by `notificationsService` (`src/modules/notifications/notifications.service.ts`):
- Saves notifications under `NotificationModel`.
- Sends FCM/Web push alerts for critical order updates, resident approvals, and delivery drops.
