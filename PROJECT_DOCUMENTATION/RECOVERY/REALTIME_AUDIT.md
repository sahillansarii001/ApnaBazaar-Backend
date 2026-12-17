# Phase 0 Recovery Audit – Real-Time WebSockets & Socket.IO Gateway Audit

## 1. WebSocket Gateway Configuration
- **Server Gateway**: `ApnaBazaar-Backend/src/sockets/socketGateway.ts`
- **Client Manager**: `ApnaBazaar-Frontend/src/services/socketClient.ts`
- **Transport Modes**: `['websocket', 'polling']` with auto-reconnection (`reconnection: true`, max 10 retry attempts).

---

## 2. Real-Time Socket Event Audit

| Event Name | Socket Room | Publisher | Consumer Screens | Payload Data | Audit Status |
|---|---|---|---|---|---|
| `group:quantity_updated` | `group:<campaignId>` | Backend | `GroupDealDetailsScreen` | `{ campaignId, currentQuantity, targetQuantity, currentPrice, status }` | **VERIFIED** |
| `group:participant_joined` | `group:<campaignId>` | Backend | `GroupDealDetailsScreen` | `{ campaignId, participantName }` | **VERIFIED** |
| `group:tier_unlocked` | `group:<campaignId>` | Backend | `GroupDealDetailsScreen` | `{ campaignId, unlockedPrice }` | **VERIFIED** |
| `group_deal:order_placed` | `building:<buildingId>` | Backend | `BuildingHomeScreen` | `{ campaignId, totalQuantity, orderCount }` | **VERIFIED** |
| `order:created` / `new_order_received` | `user:<vendorUserId>` / `shop:<shopId>` | Backend | `VendorHomeScreen`, `VendorOrdersScreen` | `{ orderId, shopOrderId, orderNumber, amount }` | **VERIFIED** |
| `order:status_updated` | `order:<orderId>` | Backend | `CustomerOrdersScreen`, `SuperAdminOrdersScreen` | `{ orderId, shopOrderId, status }` | **VERIFIED** |
| `delivery:new_assignment` | `zone:<zoneId>` | Backend | `DeliveryHomeScreen`, `DeliveryRequestsScreen` | `{ assignmentId, pickupShop, dropAddress }` | **VERIFIED** |
| `delivery:assigned` | `order:<orderId>` | Backend | `CustomerOrdersScreen`, `VendorOrdersScreen` | `{ assignmentId, partnerId, status }` | **VERIFIED** |
| `delivery:location_updated` | `order:<orderId>` | Backend | `DeliveryActiveMapScreen`, `CustomerOrdersScreen` | `{ orderId, latitude, longitude, updatedAt }` | **VERIFIED** |
| `package:qr_verified` | `order:<orderId>` | Backend | `DeliveryShopPickupScreen`, `VendorOrdersScreen` | `{ orderId, packageCode, purpose, verifiedAt }` | **VERIFIED** |
| `building:resident_reviewed` | `building:<buildingId>` | Backend | `BuildingResidentsScreen`, `CustomerProfileScreen` | `{ membershipId, status }` | **VERIFIED** |
| `building:slot_toggled` | `building:<buildingId>` | Backend | `BuildingDeliveriesScreen` | `{ slotId, isActive }` | **VERIFIED** |
| `order:chat_message` | `order:<orderId>` | Backend | `OrderChatSheet` | `{ id, orderId, senderUserId, senderRole, senderName, message, createdAt }` | **VERIFIED** |
