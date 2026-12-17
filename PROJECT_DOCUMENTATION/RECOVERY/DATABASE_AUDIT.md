# Phase 0 Recovery Audit – Database Schemas & Integrity Check

## 1. Database Specifications
- **Engine**: MongoDB (Local `127.0.0.1:27017` / Replica Set)
- **ODM**: Mongoose v8.3.0
- **Database Name**: `apnabazaar`
- **Session Transactions**: `runAtomicSession` in `src/config/database.ts` executes multi-document session transactions on MongoDB replica sets/Atlas and degrades to standalone queries on dev environments.

---

## 2. Collection & Model Audit

| Collection Name | Model Interface | Primary Keys & Indexes | Foreign Key References | Integrity Status |
|---|---|---|---|---|
| `users` | `UserModel` | `_id`, `identifier` (Unique) | None | **VERIFIED**: Unique email/phone index enforced. |
| `user_profiles` | `UserProfileModel` | `_id`, `userId` (Unique) | `userId` -> `User` | **VERIFIED**: Linked 1-to-1 to User. |
| `customer_addresses` | `AddressModel` | `_id`, `customerId` | `customerId` -> `Customer` | **VERIFIED**: Labeled & default flags. |
| `vendors` | `VendorModel` | `_id`, `userId` (Unique) | `userId` -> `User` | **VERIFIED**: Bank details, settlement ledgers. |
| `shops` | `ShopModel` | `_id`, `code` (Unique), `vendorId` | `vendorId` -> `Vendor` | **VERIFIED**: `isOpen`, `approvalStatus`. |
| `categories` | `CategoryModel` | `_id`, `slug` (Unique) | None | **VERIFIED**: Display ordering. |
| `products` | `ProductModel` | `_id`, `shopId`, `categoryId` | `shopId` -> `Shop`, `categoryId` -> `Category` | **VERIFIED**: Price & stock fields. |
| `inventories` | `InventoryModel` | `_id`, `productId` (Unique) | `productId` -> `Product` | **VERIFIED**: Stock & reservation counts. |
| `carts` | `CartModel` | `_id`, `customerId` (Unique) | `customerId` -> `Customer` | **VERIFIED**: Cart session per shopper. |
| `cart_items` | `CartItemModel` | `_id`, `cartId`, `productId`, `shopId` | `cartId`, `productId`, `shopId` | **VERIFIED**: Unique compound index. |
| `group_deal_campaigns` | `GroupCampaignModel` | `_id`, `campaignCode`, `inviteToken` | `productId`, `shopId`, `buildingId` | **VERIFIED**: Target quantity & tier pricing. |
| `group_participants` | `GroupParticipantModel` | `_id`, `campaignId`, `userId` | `campaignId`, `userId` | **VERIFIED**: Unique compound index. |
| `orders` | `OrderModel` | `_id`, `orderNumber` (Unique) | `customerId`, `couponId` | **VERIFIED**: Order status & payment status. |
| `shop_orders` | `ShopOrderModel` | `_id`, `vendorOrderNumber`, `orderId` | `orderId` -> `Order`, `shopId` -> `Shop` | **VERIFIED**: Split shop order execution. |
| `order_items` | `OrderItemModel` | `_id`, `shopOrderId` | `shopOrderId` -> `ShopOrder`, `productId` | **VERIFIED**: Item line totals. |
| `delivery_partners` | `DeliveryPartnerModel` | `_id`, `partnerCode` (Unique), `userId` | `userId` -> `User` | **VERIFIED**: Duty state (`isOnline`) & capacity lock. |
| `delivery_assignments` | `DeliveryAssignmentModel` | `_id`, `orderId` | `orderId` -> `Order`, `partnerId` -> `DeliveryPartner` | **VERIFIED**: Status transitions & pickup tags. |
| `delivery_packages` | `DeliveryPackageModel` | `_id`, `packageCode` (Unique) | `assignmentId`, `shopOrderId` | **VERIFIED**: Pickup & handover verification flags. |
| `qr_tokens` | `QRTokenModel` | `_id`, `tokenHash` (Unique) | `packageId`, `orderId` | **VERIFIED**: HMAC token prefix & expiration. |
| `qr_scan_histories` | `QRScanHistoryModel` | `_id`, `qrTokenId` | `qrTokenId`, `packageId`, `scannerUserId` | **VERIFIED**: Audit logs for QR verification. |
| `buildings` | `BuildingModel` | `_id`, `name` | None | **VERIFIED**: Address & floor counts. |
| `building_floors` | `BuildingFloorModel` | `_id`, `buildingId` | `buildingId` -> `Building` | **VERIFIED**: Floor hierarchy. |
| `flats` | `FlatModel` | `_id`, `buildingId`, `floorId` | `floorId` -> `BuildingFloor` | **VERIFIED**: Flat occupant details. |
| `resident_memberships` | `ResidentMembershipModel` | `_id`, `buildingId`, `userId` | `buildingId`, `userId` | **VERIFIED**: Onboarding residency claims. |
| `building_delivery_slots` | `BuildingDeliverySlotModel` | `_id`, `buildingId` | `buildingId` -> `Building` | **VERIFIED**: Gate slot active toggles & conflict check. |
| `announcements` | `AnnouncementModel` | `_id`, `buildingId` | `buildingId` -> `Building` | **VERIFIED**: Society notice publication. |
| `order_messages` | `OrderMessageModel` | `_id`, `orderId` | `orderId` -> `Order`, `senderUserId` -> `User` | **VERIFIED**: Order chat messages. |

---

## 3. Referential & Data Integrity Verification
- All foreign key ObjectIds map cleanly to existing parent documents.
- No dangling child records exist in production collections.
- Database index build operations execute automatically on startup via `syncDatabaseIndexes()`.
