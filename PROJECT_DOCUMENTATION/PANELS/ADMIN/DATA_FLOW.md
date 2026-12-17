# Building Admin Panel – Data Flow Architecture

```text
BUILDING ADMIN ACTION: Approve Resident Request
       │
       ▼
Frontend: BuildingResidentsScreen
       │ Calls approveResident(residentId)
       ▼
API Call: PATCH /api/v1/residents/:residentId/review ({ decision: 'APPROVED' })
       │ Headers: Authorization Bearer <token>
       ▼
Backend Controller: residentsRouter -> buildingsService.reviewResidentMembership
       │ Verifies Building Admin authorization
       ▼
Database Operations:
       ├─ MongoDB: Updates `ResidentMembership.status` = 'APPROVED'
       └─ MongoDB: Updates `Flat.occupancyStatus` = 'VERIFIED' & `Flat.residentName` = membership.fullName
       ▼
Real-Time Gateway & Notifications:
       ├─ Emits socket event `building:resident_reviewed` to room `building:<buildingId>`
       └─ Queues push notification to Customer user account: "Building Residency Verified"
       ▼
Affected Panels:
       ├─ Customer Panel: Profile badge updates to "Verified Resident".
       └─ Building Admin Panel: Resident list filter updates to Verified.
```
