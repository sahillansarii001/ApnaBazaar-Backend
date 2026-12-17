# Phase 0 Recovery Audit – Feature-to-Feature Dependency Map

## 1. Feature Dependency Matrix

| Feature | Depends On | Data / Entity Exchanged | Failure Consequence if Dependency Fails |
|---|---|---|---|
| **User Sign-In / Role Access** | `User` & `UserProfile` | JWT Token & User Session | Sign-in fails; user remains on `/role-portal`. |
| **Partner Application Holding** | `Vendor.approvalStatus` / `DeliveryPartner.verificationStatus` | Super Admin Approval State | Partner held on `/(auth)/pending-approval` holding screen. |
| **Customer Cart Checkout** | `CartItem`, `Product`, `Shop`, `CustomerAddress` | `Order` & split `ShopOrder` documents | Checkout blocked; cart items retained. |
| **Vendor Order Fulfillment** | `ShopOrder` & `OrderItem` | `ShopOrder.status` (`PREPARING` -> `READY_FOR_PICKUP`) | Order cannot progress to rider pickup. |
| **Package Pickup QR Generation** | `ShopOrder.status === 'READY_FOR_PICKUP'` | Signed `ABQR1` token under `QRTokenModel` | Pickup QR sticker cannot be printed/scanned. |
| **Single Active Delivery Claim** | Rider `isOnline: true` & `activeCount < 1` | `DeliveryAssignment.partnerId` assigned | Claim rejected with `409 Conflict` or `400 Bad Request`. |
| **Doorstep Handover Verification** | `DeliveryPackage.pickupVerified === true` | `DeliveryPackage.handoverVerified = true` | Handover blocked until shop pickup passes. |
| **Delivery Completion** | `handoverVerified === true` | Order status = `DELIVERED`, wallet payout credited (+$64) | Active lock retained; payout withheld. |
| **Vendor Balance Settlement** | Order status = `DELIVERED` | `pendingSettlement` -> `availableBalance` | Balance remains in pending settlement. |
| **Vendor Bank Withdrawal** | `Vendor.bankVerificationStatus === 'VERIFIED'` | `VendorSettlement` payout request | Withdrawal rejected ("Bank verification required"). |
| **Building Admin Group Consolidation** | `GroupCampaign` & `GroupParticipant` records | Consolidated `Order` & `ShopOrder` created | Group order placement blocked. |

---

## 2. Dynamic Data Cascade

```mermaid
graph TD
    Checkout["Customer Checkout"] -->|Creates| ParentOrder["Parent Order (#AB-8492)"]
    ParentOrder -->|Splits| ShopOrders["Shop Orders A & B"]
    ParentOrder -->|Provisions| Assignment["Delivery Assignment"]
    Assignment -->|Creates| Packages["Delivery Packages (PKG-8492-01)"]
    
    ShopOrders -->|Vendor Accepts & Packs| PickupQR["Signed ABQR1 Pickup QR"]
    PickupQR -->|Rider Scans QR| PickupVerified["Pickup Verified & Status = OUT_FOR_DELIVERY"]
    PickupVerified -->|Rider Scans Customer QR| HandoverVerified["Handover Verified & Status = DELIVERED"]
    
    HandoverVerified -->|Triggers| RiderWallet["Credit Rider Wallet (+₹64)"]
    HandoverVerified -->|Triggers| VendorBalance["Release Vendor Balance"]
    HandoverVerified -->|Triggers| LockRelease["Release Rider Active Order Lock"]
```
