# Super Admin Panel – Interactive Element & Button Action Table

| Page | Element / Button | Trigger Action | Frontend Handler | API Endpoint | Backend Operation | Database Effect | Next Action / Response |
|---|---|---|---|---|---|---|---|
| `Home` | `Approve Vendor` | Approve pending shop | `setVendorDecision(id, 'approved')` | `PATCH /admin/vendors/applications/:id` | `adminService.reviewVendorApplication` | `Vendor.verificationStatus = 'APPROVED'`, `Shop.isOpen = true` | Vendor application leaves pending queue, merchant app unlocked |
| `Home` | `Reject Application` | Reject shop application | `setVendorDecision(id, 'rejected')` | `PATCH /admin/vendors/applications/:id` | `adminService.reviewVendorApplication` | `Vendor.verificationStatus = 'REJECTED'` | Vendor application marked rejected |
| `Home` | `Request Additional Docs` | Request KYC clarification | `setVendorDecision(id, 'docs-requested')` | `PATCH /admin/vendors/applications/:id` | `adminService.reviewVendorApplication` | `Vendor.verificationStatus = 'DOCS_REQUESTED'` | Vendor app shows review update requested banner |
| `Customers` | `Block Account` | Suspend customer account | `toggleCustomerStatus(id)` | `PATCH /admin/customers/:id/status` | `adminService.updateCustomerAccountStatus` | `User.status = 'blocked'` | Customer badge changes to 'Blocked', customer sign-in blocked |
| `Customers` | `Reactivate Account` | Restore customer account | `toggleCustomerStatus(id)` | `PATCH /admin/customers/:id/status` | `adminService.updateCustomerAccountStatus` | `User.status = 'active'` | Customer status restored to active |
| `Customers` | `Edit Profile` | Open edit modal | `setIsEditSheetOpen(true)` | None | Local UI state | None | Opens `EditProfileSheet` modal |
| `Customers` | `Save Profile` | Submit profile edits | `updateCustomerProfile(id, data)` | `PATCH /admin/customers/:id/profile` | `adminService.updateCustomerProfile` | Updates `User.fullName`, `phone`, `email` | Customer list refreshes |
| `More` | `Approve Partner` | Approve rider eKYC | `setDeliveryPartnerDecision(id, 'approved')` | `PATCH /admin/delivery-partners/:id/verification` | `adminService.reviewDeliveryPartner` | `DeliveryPartner.verificationStatus = 'APPROVED'` | Rider unlocked to go Online |
| `More` | `Reject Partner` | Reject rider eKYC | `setDeliveryPartnerDecision(id, 'rejected')` | `PATCH /admin/delivery-partners/:id/verification` | `adminService.reviewDeliveryPartner` | `DeliveryPartner.verificationStatus = 'REJECTED'` | Rider app shows rejected status |
