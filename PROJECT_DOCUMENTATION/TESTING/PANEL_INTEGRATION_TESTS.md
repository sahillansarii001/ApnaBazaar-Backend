# Testing Reference – Panel Integration Tests

## Panel Synchronization Matrix

```text
1. VENDOR & CUSTOMER INTEGRATION
   - Vendor toggles Shop Closed -> Customer catalog instantly hides shop products.
   - Vendor adds new SKU -> Product appears under Customer category feed.

2. CUSTOMER & VENDOR INTEGRATION
   - Customer completes checkout -> Split Shop Orders appear on Vendor orders board.
   - Vendor marks order "Ready for Pickup" -> Order progress updates on Customer tracking view.

3. VENDOR, DELIVERY & CUSTOMER INTEGRATION
   - Vendor generates package pickup QR -> Assigned rider scans QR -> Customer receives "Picked Up" alert.
   - Rider scans customer handover QR -> Customer view updates to "Delivered", rider wallet credited, vendor settlement released.

4. SUPER ADMIN & ALL PANELS INTEGRATION
   - Super Admin approves pending vendor -> Merchant application unlocked immediately.
   - Super Admin blocks customer account -> Customer session revoked & login blocked.
```
