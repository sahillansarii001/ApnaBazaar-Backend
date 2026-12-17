# Building Admin Panel – Interactive Element & Button Action Table

| Page | Element / Button | Trigger Action | Frontend Handler | API Endpoint | Backend Operation | Database Effect | Next Action / Response |
|---|---|---|---|---|---|---|---|
| `Floors & Flats` | `+ Add Floor` | Open Add Floor modal | `setFloorModalOpen(true)` | None | Local UI state | None | Opens Add Floor sheet |
| `Floors & Flats` | `Save Floor` | Create new floor | `addFloor(floorName)` | `POST /buildings/me/floors` | `buildingsService.addFloor` | Creates `BuildingFloor` in DB | Floor list updates |
| `Floors & Flats` | `+ Add Flat` | Open Add Flat modal | `handleOpenAddFlat(floor)` | None | Local UI state | None | Opens Add Flat sheet with occupant inputs |
| `Floors & Flats` | `Add Flat` | Save flat & occupant | `addFlat(floorId, flatNo, name, type, phone)` | `POST /buildings/me/floors/:floorId/flats` | `buildingsService.addFlat` | Creates `Flat` in DB with occupant details | Flat appears under floor |
| `Residents` | `Approve Resident` | Approve residency claim | `approveResident(residentId)` | `PATCH /residents/:id/review` | `buildingsService.reviewResidentMembership` | `ResidentMembership.status = 'APPROVED'`, `Flat.occupancyStatus = 'VERIFIED'` | Resident badge changes to 'Verified' |
| `Residents` | `Reject` | Reject residency claim | `rejectResident(residentId)` | `PATCH /residents/:id/review` | `buildingsService.reviewResidentMembership` | `ResidentMembership.status = 'REJECTED'` | Resident badge changes to 'Rejected' |
| `Notices` | `+ Announcement` | Open notice form | `setIsFormOpen(true)` | None | Local UI state | None | Opens announcement modal |
| `Notices` | `Publish Notice` | Create society notice | `createAnnouncement(cat, title, body)` | `POST /announcements` | `buildingsService.publishAnnouncement` | Creates `Announcement` in DB | Notice appears in society feed |
