# 02 Database Architecture & Data Models

## 1. Database Overview

- **Engine**: MongoDB v7.0+
- **ODM**: Mongoose v8.3.0
- **Database Name**: `apnabazaar`
- **Connection URI**: `mongodb://127.0.0.1:27017/apnabazaar`
- **Transactions**: Supported via Mongoose session transactions (`runAtomicSession()`).

---

## 2. Collection & Model Reference

The database models are organized in `ApnaBazaar-Backend/src/models/`:

### A. Identity Models (`src/models/identity.models.ts`)
1. **`User` (`users` collection)**:
   - `_id`: ObjectId
   - `identifier`: String (Unique email or mobile number, indexed)
   - `passwordHash`: String
   - `roles`: Array of String (`['CUSTOMER', 'VENDOR', 'DELIVERY_PARTNER', 'BUILDING_ADMIN', 'SUPER_ADMIN']`)
   - `activeRole`: String
   - `fullName`: String
   - `phone`: String
   - `email`: String
   - `isEmailVerified`: Boolean
   - `isPhoneVerified`: Boolean
   - `createdAt`, `updatedAt`: Date
2. **`UserProfile` (`user_profiles` collection)**:
   - `_id`: ObjectId
   - `userId`: ObjectId -> `User`
   - `avatarUrl`: String
   - `alternatePhone`: String
   - `defaultAddressId`: ObjectId -> `CustomerAddress`
3. **`CustomerAddress` (`customer_addresses` collection)**:
   - `_id`: ObjectId
   - `userId`: ObjectId -> `User`
   - `tag`: String (`'Home' | 'Work' | 'Hotel' | 'Other'`)
   - `buildingName`: String
   - `flatDetail`: String
   - `area`: String
   - `city`: String
   - `state`: String
   - `pinCode`: String
   - `lat`, `lng`: Number
   - `isDefault`: Boolean

### B. Catalog Models (`src/models/catalog.models.ts`)
1. **`Category` (`categories` collection)**:
   - `_id`: ObjectId
   - `name`: String (`'Fruits'`, `'Veggies'`, `'Dairy'`, `'Rice'`, `'Atta'`, `'Oil & Ghee'`, etc.)
   - `icon`: String
   - `slug`: String (Unique)
   - `displayOrder`: Number
2. **`Product` (`products` collection)**:
   - `_id`: ObjectId
   - `shopId`: ObjectId -> `Shop`
   - `categoryId`: ObjectId -> `Category`
   - `name`: String
   - `description`: String
   - `unitLabel`: String (e.g. `'1 kg'`, `'500 ml'`)
   - `basePrice`: Number
   - `discountedPrice`: Number
   - `stockQuantity`: Number
   - `isEligibleForGroupDeals`: Boolean
   - `imageUrl`: String
   - `approvalStatus`: String (`'APPROVED' | 'PENDING' | 'REJECTED'`)
3. **`Shop` (`shops` collection)**:
   - `_id`: ObjectId
   - `vendorId`: ObjectId -> `Vendor`
   - `name`: String
   - `ownerName`: String
   - `phone`: String
   - `addressLine`: String
   - `area`: String
   - `city`: String
   - `pinCode`: String
   - `googleMapsUrl`: String
   - `imageUrl`: String
   - `rating`: Number
   - `isOpen`: Boolean
   - `activeGroupDealsCount`: Number

### C. Commerce Models (`src/models/commerce.models.ts`)
1. **`Cart` (`carts` collection)**:
   - `_id`: ObjectId
   - `customerId`: ObjectId -> `User`
   - `items`: Array of `{ productId: ObjectId, shopId: ObjectId, quantity: Number, unitPrice: Number }`
2. **`Order` (`orders` collection)**:
   - `_id`: ObjectId
   - `orderNumber`: String (Unique, e.g. `#AB-8492`)
   - `customerId`: ObjectId -> `User`
   - `buildingId`: ObjectId -> `Building`
   - `deliveryAddress`: Object
   - `totalAmount`: Number
   - `itemDiscountTotal`: Number
   - `groupSavingsTotal`: Number
   - `deliveryFee`: Number
   - `paymentMethod`: String (`'UPI' | 'CARD' | 'COD' | 'NET_BANKING'`)
   - `paymentStatus`: String (`'PENDING' | 'CAPTURED' | 'FAILED' | 'REFUNDED'`)
   - `overallStatus`: String (`'CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED'`)
   - `createdAt`: Date
3. **`ShopOrder` (`shop_orders` collection)**:
   - `_id`: ObjectId
   - `orderId`: ObjectId -> `Order`
   - `shopId`: ObjectId -> `Shop`
   - `vendorId`: ObjectId -> `Vendor`
   - `items`: Array of `{ productId: ObjectId, name: String, quantity: Number, price: Number }`
   - `netShopAmount`: Number
   - `status`: String (`'CONFIRMED' | 'PREPARING' | 'READY_FOR_PICKUP' | 'ASSIGNED_FOR_DELIVERY' | 'OUT_FOR_DELIVERY' | 'DELIVERED'`)
4. **`GroupDealCampaign` (`group_deal_campaigns` collection)**:
   - `_id`: ObjectId
   - `productId`: ObjectId -> `Product`
   - `shopId`: ObjectId -> `Shop`
   - `buildingId`: ObjectId -> `Building`
   - `creatorUserId`: ObjectId -> `User`
   - `title`: String
   - `unitLabel`: String
   - `regularPrice`: Number
   - `targetQuantity`: Number
   - `currentCommittedQuantity`: Number
   - `tiers`: Array of `{ minQuantity: Number, pricePerUnit: Number }`
   - `currentTierPrice`: Number
   - `status`: String (`'ACTIVE' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED'`)
   - `expiresAt`: Date
5. **`GroupDealParticipant` (`group_deal_participants` collection)**:
   - `_id`: ObjectId
   - `campaignId`: ObjectId -> `GroupDealCampaign`
   - `userId`: ObjectId -> `User`
   - `quantity`: Number
   - `committedAt`: Date

### D. Operations & Delivery QR Models (`src/models/deliveryQr.models.ts` & `operations.models.ts`)
1. **`DeliveryPartner` (`delivery_partners` collection)**:
   - `_id`: ObjectId
   - `userId`: ObjectId -> `User`
   - `partnerCode`: String (Unique)
   - `zone`: String
   - `isOnline`: Boolean
   - `isAvailable`: Boolean
   - `verificationStatus`: String (`'PENDING' | 'APPROVED' | 'REJECTED'`)
   - `maxActiveCapacity`: Number (Default: 1)
   - `todayDeliveries`: Number
   - `todayEarnings`: Number
   - `completedTrips`: Number
   - `availableBalance`: Number
2. **`DeliveryAssignment` (`delivery_assignments` collection)**:
   - `_id`: ObjectId
   - `orderId`: ObjectId -> `Order`
   - `orderNumber`: String
   - `partnerId`: ObjectId -> `DeliveryPartner` (Optional until claimed)
   - `buildingId`: ObjectId -> `Building`
   - `dropTitle`: String
   - `dropAddressLine`: String
   - `dropCustomerName`: String
   - `dropCustomerPhone`: String
   - `packageSummary`: String
   - `payoutAmount`: Number
   - `totalDistanceKm`: Number
   - `status`: String (`'PENDING_ACCEPTANCE' | 'ACCEPTED' | 'PICKED_UP' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED'`)
3. **`DeliveryPackage` (`delivery_packages` collection)**:
   - `_id`: ObjectId
   - `assignmentId`: ObjectId -> `DeliveryAssignment`
   - `orderId`: ObjectId -> `Order`
   - `shopId`: ObjectId -> `Shop`
   - `packageCode`: String (Unique, e.g. `PKG-8492-01`)
   - `pickupVerified`: Boolean
   - `handoverVerified`: Boolean
4. **`QRToken` (`qr_tokens` collection)**:
   - `_id`: ObjectId
   - `packageId`: ObjectId -> `DeliveryPackage`
   - `orderId`: ObjectId -> `Order`
   - `purpose`: String (`'PICKUP' | 'HANDOVER'`)
   - `tokenHash`: String (Indexed)
   - `tokenPrefix`: String
   - `usedAt`: Date
   - `expiresAt`: Date
5. **`QRScanHistory` (`qr_scan_histories` collection)**:
   - `_id`: ObjectId
   - `qrTokenId`: ObjectId -> `QRToken`
   - `packageId`: ObjectId -> `DeliveryPackage`
   - `scannerUserId`: ObjectId -> `User`
   - `purpose`: String (`'PICKUP' | 'HANDOVER'`)
   - `result`: String (`'VERIFIED' | 'INVALID_TOKEN' | 'EXPIRED' | 'ALREADY_SCANNED' | 'UNAUTHORISED'`)
   - `scannedAt`: Date

### E. Building Admin Models (`src/models/building.models.ts`)
1. **`Building` (`buildings` collection)**:
   - `_id`: ObjectId
   - `name`: String
   - `societyFullName`: String
   - `area`: String
   - `city`: String
   - `addressLine`: String
   - `pinCode`: String
   - `totalFloors`: Number
   - `totalFlats`: Number
   - `approvalStatus`: String (`'PENDING' | 'APPROVED' | 'REJECTED'`)
2. **`BuildingFloor` (`building_floors` collection)**:
   - `_id`: ObjectId
   - `buildingId`: ObjectId -> `Building`
   - `name`: String (e.g. `'Ground Floor'`, `'First Floor'`)
   - `floorOrder`: Number
3. **`Flat` (`flats` collection)**:
   - `_id`: ObjectId
   - `buildingId`: ObjectId -> `Building`
   - `floorId`: ObjectId -> `BuildingFloor`
   - `flatNumber`: String (e.g. `'Flat 101'`)
   - `residentName`: String
   - `occupancyStatus`: String (`'VERIFIED' | 'VACANT' | 'PENDING'`)
4. **`ResidentMembership` (`resident_memberships` collection)**:
   - `_id`: ObjectId
   - `buildingId`: ObjectId -> `Building`
   - `userId`: ObjectId -> `User`
   - `fullName`: String
   - `flatInfo`: String
   - `maskedPhone`: String
   - `documentNote`: String
   - `status`: String (`'PENDING' | 'APPROVED' | 'REJECTED'`)
5. **`BuildingDeliverySlot` (`building_delivery_slots` collection)**:
   - `_id`: ObjectId
   - `buildingId`: ObjectId -> `Building`
   - `title`: String (e.g. `'Morning Slot (7 AM - 10 AM)'`)
   - `isActive`: Boolean
6. **`Announcement` (`announcements` collection)**:
   - `_id`: ObjectId
   - `buildingId`: ObjectId -> `Building`
   - `category`: String (`'DELIVERY_SCHEDULE' | 'MAINTENANCE' | 'PLATFORM_UPDATE'`)
   - `title`: String
   - `body`: String
   - `recipientCount`: Number
   - `createdAt`: Date

---

## 3. Entity-Relationship (ER) Diagram

```mermaid
erDiagram
    User ||--o{ CustomerAddress : owns
    User ||--o{ Order : places
    User ||--o| Vendor : owns
    User ||--o| DeliveryPartner : owns
    User ||--o| ResidentMembership : requests
    
    Vendor ||--o| Shop : operates
    Shop ||--o{ Product : lists
    Category ||--o{ Product : categorizes
    
    Shop ||--o{ ShopOrder : receives
    Order ||--o{ ShopOrder : splits_into
    Order ||--o| DeliveryAssignment : dispatches
    
    DeliveryAssignment ||--o{ DeliveryPackage : contains
    DeliveryPackage ||--o{ QRToken : issues
    QRToken ||--o{ QRScanHistory : logs
    
    Building ||--o{ BuildingFloor : contains
    BuildingFloor ||--o{ Flat : contains
    Building ||--o{ ResidentMembership : verifies
    Building ||--o{ Announcement : publishes
```
