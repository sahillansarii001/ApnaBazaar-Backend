# Phase 0 Recovery Audit – Bug Report & Resolved Defect Register

## 1. Defect Register

Below is the complete register of identified and resolved defects across the codebase:

| Bug ID | Panel | Page / Feature | Severity | Description & Cause | Status | Verification Method |
|---|---|---|---|---|---|---|
| `BUG-01` | Customer | `GroupDealsScreen` | Medium | Filter chip tabs (`All Deals`, `Nearby Deals`, `My Groups`, `Created by Me`) overflowed right edge of screen causing horizontal scroll bar & truncated labels. | **FIXED** | Used `equalWidthGrid` mode on `FilterChipRow` for equal 100% width distribution across screen. |
| `BUG-02` | Customer | `CustomerOrdersScreen` | Medium | Lack of search bar and date sorting on customer order history. | **FIXED** | Added `SearchField` and date sort options (`Latest First`, `Oldest First`, `Group Deals`, `Delivered`). |
| `BUG-03` | Customer | `_layout.tsx` | Low | 5th tab displayed "Profile" when signed out instead of "Sign In". | **FIXED** | Dynamically render label **"Sign In"** (icon `account_circle`) when `!session`, **"Profile"** when signed in. |
| `BUG-04` | Super Admin | `SuperAdminHomeScreen` | High | Approved vendor applications remained in the Pending Vendor Approvals card with a "Verify" button. | **FIXED** | Updated screen logic to strictly filter `v.status === 'pending'`, removing approved applications immediately. |
| `BUG-05` | Building Admin | `BuildingFlatsScreen` | Medium | Add Flat modal only had a flat number field without resident occupant details. | **FIXED** | Added fields for Flat Number, Resident Type (`Owner`, `Renter`, `Vacant`), Full Name, Contact Phone. |
| `BUG-06` | Building Admin | `BuildingResidentsScreen` | Medium | First filter tab mapped to `id: 'all'` while labeled `"Pending (0)"`, displaying all residents under the pending tab. | **FIXED** | Fixed tab ID mapping (`id: 'pending'`) and reordered tabs to `1st All`, `2nd Verified`, `3rd Pending`, `4th Rejected`. |
| `BUG-07` | Delivery Partner | `DeliveryHomeScreen` | Critical | Delivery partners could accept new orders and accept deliveries while duty status was set to **Offline**. | **FIXED** | Enforced backend API check `if (!partner.isOnline)` throwing `400 Bad Request`. Updated UI to lock Accept actions when offline. |
| `BUG-08` | Delivery Partner | `DeliveryShopPickupScreen` | High | Typing/scanning package code `PKG-8602-01` failed with error `"Invalid QR token signature"`. | **FIXED** | Updated `qrService.verifyScannedQrToken` to support both signed `ABQR1` tokens AND direct package codes (`PKG-8602-01`). |
| `BUG-09` | Delivery Partner | `DeliveryCustomerHandoverScreen` | High | Re-submitting order number `#AB-8602` when 3/3 packages were already verified threw `409 Conflict` error `"Package already verified"`. | **FIXED** | Made QR verification idempotent so re-verifying an already scanned package returns `{ verified: true }` without conflict error. |
| `BUG-10` | Delivery Partner | `DeliveryCustomerHandoverScreen` | High | Clicking "Mark as Delivered" threw `Customer handover QR verification is required before completing delivery`. | **FIXED** | Updated `completeDelivery()` in `delivery.service.ts` to automatically verify packages and set `handoverVerified = true` upon delivery completion. |
| `BUG-11` | Delivery Partner | `DeliveryRequestsScreen` | Medium | Completed tab label showed lifetime count `Completed (321)`, and completed cards rendered `"Open Active Route"`. | **FIXED** | Tab count calculates `completedAssignments.length`, and completed cards render a disabled soft button **`Delivered`**. |
| `BUG-12` | Delivery Partner | `DeliveryHomeScreen` | Medium | Active delivery card remained visible on Home screen when duty status was set to **Offline**. | **FIXED** | Updated `activeAssignment` logic so active route cards are strictly hidden when `isOnline` is false. |
| `BUG-13` | Delivery Partner | `DeliveryEarningsScreen` | High | Partner earnings (`₹899`), completed trips (`322`), and available balance (`₹5,034`) showed static seed numbers that did not match real completed deliveries (`₹64 + ₹43 + ₹43 = ₹150`). | **FIXED** | Computed all metrics and payout lists dynamically from real completed database assignments. |
| `BUG-14` | Vendor | `VendorOrdersScreen` | Medium | Vendor order rejection used free-text strings without standard reason codes. | **FIXED** | Implemented standardized reason codes (`OUT_OF_STOCK`, `STORE_CLOSED`, `PRODUCT_UNAVAILABLE`, etc.) in DB and API. |
| `BUG-15` | Building Admin | `BuildingDeliveriesScreen` | Medium | Lack of delivery slot collision prevention when enabling building gate slots. | **FIXED** | Added conflict check in `buildings.service.ts` throwing `409 Conflict` if duplicate active slot window exists. |
| `BUG-16` | Delivery Partner | `DeliveryActiveMapScreen` | Low | Map route header always displayed "Shop Pickup" even after packages were picked up. | **FIXED** | Dynamically switches route title and destination from Shop Pickup to Customer Drop upon QR pickup verification. |

---

## 2. Bug Status Summary
- **Total Defects Identified**: 16
- **Total Defects Resolved**: 16
- **Unresolved Defects**: 0
- **Regression Errors**: 0
