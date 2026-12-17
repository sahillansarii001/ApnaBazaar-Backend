# 04 Master Global Data Flow & Cross-Panel Communication Map

## 1. Global Data Flow Overview

ApnaBazar connects 5 distinct operational role panels through a centralized Express.js REST API gateway, MongoDB database, and Socket.IO real-time event engine. Actions taken in one panel propagate immediately across the backend to update other panels in real time.

```mermaid
flowchart TD
    subgraph SuperAdminPanel["Super Admin Panel"]
        SA_ApproveVendor["Approve Vendor Application"]
        SA_ApproveRider["Approve Delivery Partner eKYC"]
        SA_BlockUser["Block / Reactivate Customer"]
        SA_Analytics["Monitor GMV & Platform Reports"]
    end

    subgraph VendorPanel["Vendor Panel"]
        V_AddProduct["Add / Edit SKU Catalog"]
        V_ToggleShop["Toggle Shop Open / Closed"]
        V_PackOrder["Prepare Order -> Ready for Pickup"]
        V_PickupQR["Generate Package Pickup QR"]
    end

    subgraph CustomerPanel["Customer Panel"]
        C_Browse["Browse Catalog & Local Kiranas"]
        C_Cart["Build Multi-Shop Shared Cart"]
        C_Checkout["Execute Checkout"]
        C_Group["Join / Launch Group Deals"]
        C_HandoverQR["Display Handover QR"]
    end

    subgraph DeliveryPanel["Delivery Partner Panel"]
        DP_Duty["Toggle Duty Online / Offline"]
        DP_Claim["Atomic Claim Assignment"]
        DP_Pickup["Scan Package Pickup QR"]
        DP_Deliver["Scan Customer Handover QR & Complete"]
    end

    subgraph BuildingAdminPanel["Building Admin Panel"]
        BA_Flats["Manage Floor & Flat Hierarchy"]
        BA_Resident["Approve / Reject Resident Requests"]
        BA_Gates["Toggle Delivery Slots & Announcements"]
        BA_Oversight["Track Gate Deliveries"]
    end

    subgraph BackendSystem["Backend Server & Database"]
        API["Express.js API Controllers"]
        DB[(MongoDB Database)]
        Socket["Socket.IO Real-Time Gateway"]
    end

    SA_ApproveVendor --> API
    SA_ApproveRider --> API
    SA_BlockUser --> API

    V_AddProduct --> API
    V_ToggleShop --> API
    V_PackOrder --> API
    V_PickupQR --> API

    C_Cart --> API
    C_Checkout --> API
    C_Group --> API

    DP_Duty --> API
    DP_Claim --> API
    DP_Pickup --> API
    DP_Deliver --> API

    BA_Flats --> API
    BA_Resident --> API
    BA_Gates --> API

    API --> DB
    API --> Socket

    Socket -->|order:created / order:status_updated| CustomerPanel
    Socket -->|order:created / shop_order:updated| VendorPanel
    Socket -->|delivery:assigned / delivery:new_assignment| DeliveryPanel
    Socket -->|building:resident_reviewed / building:announcement| BuildingAdminPanel
    Socket -->|admin:metrics_updated| SuperAdminPanel
```

---

## 2. End-to-End Workflow Data Flow Traces

### Workflow A: Merchant Onboarding to Product Catalog Listing
```text
1. VENDOR
   Fills Step 1 (Shop Details, Address, Maps Link, Photo) -> Step 2 (OTP) -> Step 3 (Password)
   POST /api/v1/auth/register -> POST /api/v1/auth/otp/verify -> POST /api/v1/auth/set-password
   MongoDB: `User` created (roles=['VENDOR']), `Vendor` created (status='PENDING'), `Shop` created.
   Result: Vendor is routed to `/(auth)/pending-approval` holding screen.

2. SUPER ADMIN
   Opens `/(super-admin)/vendor-verification` -> Views submitted shop details & photos.
   Taps "Approve Vendor" -> PATCH /api/v1/admin/vendors/applications/:id ({ decision: 'approved' })
   MongoDB: `Vendor.verificationStatus` updated to 'APPROVED', `Shop.isOpen` set to true.
   Socket: Emits `vendor:approved` to vendor user room.

3. VENDOR
   Taps "Check Approval Status" on holding screen.
   GET /api/v1/auth/me -> `approvalStatus: 'APPROVED'` returned.
   Vendor is unlocked and redirected to `/(vendor)` dashboard.
   Vendor adds new product -> POST /api/v1/products ({ name: 'India Gate Basmati Rice', basePrice: 120, stock: 50 })
   MongoDB: `Product` document created under vendor's `shopId`.

4. CUSTOMER
   Opens `/(customer)` -> `CustomerHomeScreen` queries GET /api/v1/products & GET /api/v1/shops.
   Newly approved shop and product appear in customer feed instantly.
```

---

### Workflow B: Customer Multi-Shop Checkout to Delivery Handover
```text
1. CUSTOMER
   Adds items from Shop A & Shop B into Multi-Shop Cart.
   Taps "Proceed to Checkout" -> Selects Delivery Address & Payment Method.
   POST /api/v1/orders/checkout ({ deliveryAddress, paymentMethod: 'UPI' })
   
   Backend Execution:
   - Verifies customer auth & address.
   - Calculates item totals, group discounts, coupons, & delivery fee.
   - Saves parent `Order` (#AB-8492) in MongoDB.
   - Splits order into `ShopOrder` A and `ShopOrder` B.
   - Creates `DeliveryAssignment` (status: 'PENDING_ACCEPTANCE').
   - Creates `DeliveryPackage` records (`PKG-8492-01`, `PKG-8492-02`).
   - Clears customer `Cart`.
   - Socket Broadcast: Emits `order:created` to Shops A & B, emits `delivery:new_assignment` to online riders in zone.

2. VENDORS (Shop A & Shop B)
   Receive `order:created` socket event -> `VendorOrdersScreen` updates.
   Vendor A taps "Accept & Start Preparing" -> PATCH /api/v1/orders/vendor/orders/:id/status ({ status: 'PREPARING' })
   Vendor A packs items & taps "Ready for Pickup" -> Status set to 'READY_FOR_PICKUP'.
   Vendor A generates package pickup QR -> POST /api/v1/qr/package/:id/issue ({ purpose: 'PICKUP' })
   MongoDB: Signed `ABQR1` token created in `QRTokenModel`.

3. DELIVERY PARTNER
   Online rider receives `delivery:new_assignment` socket event -> `DeliveryHomeScreen` shows request card.
   Rider taps "Accept Delivery" -> POST /api/v1/delivery/assignments/:id/accept
   Backend: Executes atomic `findOneAndUpdate({ _id: assignmentId, status: 'PENDING_ACCEPTANCE' })`.
   MongoDB: `DeliveryAssignment.partnerId` assigned to rider, status set to 'ACCEPTED'.
   Socket: Emits `delivery:assigned` to order room.

4. SHOP PICKUP (Rider at Vendor Shop)
   Rider arrives at Shop A -> Scans package QR sticker (or enters PKG-8492-01 code).
   POST /api/v1/qr/verify ({ token: 'ABQR1...', purpose: 'PICKUP' })
   Backend: Verifies QR signature, updates `DeliveryPackage.pickupVerified = true`.
   Once all packages are verified -> `DeliveryAssignment.status` set to 'PICKED_UP' / 'OUT_FOR_DELIVERY'.
   Socket: Emits `order:status_updated` ('OUT_FOR_DELIVERY') to customer.

5. CUSTOMER HANDOVER & COMPLETION
   Rider arrives at customer doorstep (`Flat 402, Green Park Residency`).
   Customer shows Handover QR (or order number `#AB-8492`).
   Rider scans QR or taps "Mark as Delivered" -> POST /api/v1/delivery/assignments/:id/complete ({ handoverQrToken: '#AB-8492' })
   Backend:
   - Verifies handover token.
   - Sets `DeliveryPackage.handoverVerified = true`.
   - Sets `DeliveryAssignment.status = 'DELIVERED'`.
   - Sets `Order.overallStatus = 'DELIVERED'`.
   - Credits rider wallet `availableBalance` (+$64).
   - Releases vendor pending settlement into `Shop.availableBalance`.
   - Releases rider active delivery lock (`activeCount` returns to 0).
   Socket: Emits `order:status_updated` ('DELIVERED') to Customer, Vendor, Admin, and Rider screens.
```

---

### Workflow C: Group Buying Campaign Life Cycle
```text
1. LAUNCH CAMPAIGN
   Customer or Vendor taps "+ Create Group" -> Selects product (e.g. Basmati Rice 5kg), target quantity (20 units), timeframe (24 hrs).
   POST /api/v1/groups ({ productId, targetQuantity: 20, initialQuantity: 2, buildingName: 'Green Heights' })
   MongoDB: `GroupDealCampaign` created (status: 'ACTIVE'), initial `GroupDealParticipant` recorded.

2. NEIGHBOURS JOIN & LIVE PROGRESS
   Neighbours in Green Heights open `/(customer)/group-deals`.
   Neighbour B joins with 5 units -> POST /api/v1/groups/:id/join ({ quantity: 5 })
   MongoDB: `currentCommittedQuantity` updated (2 + 5 = 7 units).
   Socket: Emits `group:quantity_updated` to room `group:<campaignId>`. All participant progress bars update in real time.

3. TARGET UNLOCKED OR EXPIRATION
   - If target (20 units) is reached before expiration:
     Status set to 'COMPLETED'. Individual discounted orders generated for every participant automatically.
   - If target is missed at expiration:
     Backend job `/groups/sweep-expired` updates status to 'EXPIRED'. Reserved stock released, participants notified, zero silent charges.
```

---

## 3. Cross-Panel Event & Notification Matrix

| Source Event | Primary Trigger | Backend Action | Affected Panels & Real-Time Payload |
|---|---|---|---|
| `order:created` | Customer Checkout | Order split & DB saved | **Vendor**: Incoming order card appears<br>**Delivery**: New request notification<br>**Admin**: Live GMV update |
| `order:status_updated` | Vendor / Rider Action | Order status updated | **Customer**: Timeline status updates<br>**Admin**: Order progress updates |
| `delivery:assigned` | Rider Accepts Claim | Atomic assignment lock | **Customer**: Rider name & vehicle shown<br>**Other Riders**: Order removed from pool |
| `package:qr_verified` | Rider Scans Package QR | Package verified log | **Customer**: Package pickup confirmed<br>**Vendor**: Handover receipt logged |
| `building:resident_reviewed` | Admin Approves Resident | Membership updated | **Customer**: Profile status set to 'Resident'<br>**Building Admin**: Resident counter incremented |
| `group:quantity_updated` | Customer Joins Deal | Quantity incremented | **Customer**: Live progress bar & tier price update |
