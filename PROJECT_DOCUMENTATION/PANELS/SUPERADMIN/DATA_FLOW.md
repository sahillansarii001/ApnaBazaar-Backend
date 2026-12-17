# Super Admin Panel – Data Flow Architecture

```text
SUPER ADMIN ACTION: Approve Vendor Application
       │
       ▼
Frontend: SuperAdminHomeScreen / SuperAdminVendorVerificationScreen
       │ Calls setVendorDecision(vendorId, 'approved')
       ▼
API Call: PATCH /api/v1/admin/vendors/applications/:vendorId ({ decision: 'approved' })
       │ Headers: Authorization Bearer <token>
       ▼
Backend Controller: adminRouter -> adminService.reviewVendorApplication
       │ Verifies Super Admin authorization
       ▼
Database Operation:
       │ MongoDB: Updates `Vendor.verificationStatus` = 'APPROVED'
       │ MongoDB: Updates `Shop.isOpen` = true
       ▼
Real-Time Gateway:
       │ Emits socket event `vendor:approved` to room `user:<vendorUserId>`
       ▼
Affected Panels:
       ├─ Vendor Panel: Unlocks merchant workspace from pending-approval holding screen.
       └─ Customer Panel: Lists newly approved Kirana shop in nearby shop carousel.
```
