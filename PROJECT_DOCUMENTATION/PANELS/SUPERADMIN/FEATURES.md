# Super Admin Panel – Feature Reference

## 1. Merchant Onboarding & Verification Gate
- **Feature**: Review submitted Kirana shop details, address, Google Maps link, and uploaded storefront photo.
- **Decision Actions**: `Approve Vendor`, `Reject Application`, `Request Additional Documents`.
- **Effect**: Approving updates `Vendor.verificationStatus = 'APPROVED'`, unlocks the merchant's application, and sets `Shop.isOpen = true`.

## 2. Customer Account Management
- **Feature**: View platform customer accounts, search by name/phone/email, filter by status (`All`, `Active`, `Blocked`, `New Today`).
- **Actions**:
  - `Block Account` / `Reactivate Account` (`PATCH /api/v1/admin/customers/:id/status`).
  - `Edit Profile` (`EditProfileSheet`: Name, Phone, Email, Zone).

## 3. Delivery Partner eKYC Verification
- **Feature**: Review rider DigiLocker Aadhaar eKYC, driving license, vehicle RC documents, zone assignment, and wallet balance.
- **Actions**: `Approve Partner`, `Reject Partner`.

## 4. Platform GMV & Financial Analytics
- **Feature**: View overall revenue breakdown, commission calculations, top-performing Kirana shops, and individual vs. group volume.

## 5. Global Order Pipeline Oversight
- **Feature**: Track all marketplace orders across shops, filter by status (`Confirmed`, `Preparing`, `Out for Delivery`, `Delivered`, `Cancelled`), view split shop orders.

## 6. Support Ticket & Refund Resolution
- **Feature**: Review user support tickets, inspect priority, and resolve customer/vendor issues.
