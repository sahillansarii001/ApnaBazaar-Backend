# Testing Reference – End-to-End (E2E) Test Flow Specification

## Complete E2E Order Lifecycle Test Execution Trace

```text
[STEP 1: Super Admin Approves Vendor & Rider]
  Action: Super Admin opens /(super-admin)/vendor-verification & approves Vendor.
  Action: Super Admin approves Delivery Partner eKYC.
  Result: Merchant & Rider accounts unlocked.

[STEP 2: Vendor Sets Up Shop & Products]
  Action: Vendor logs in -> Shop status set to OPEN -> Adds "Basmati Rice" (50 units in stock).
  Result: Product catalog populated.

[STEP 3: Customer Places Multi-Shop Order]
  Action: Customer adds Basmati Rice + Milk to cart -> Enters delivery address -> Selects UPI -> Taps "Pay & Place Order".
  Result: Parent Order #AB-8492 & split ShopOrders created; DeliveryAssignment created.

[STEP 4: Vendor Prepares Order]
  Action: Vendor sees order #AB-8492 -> Taps "Accept & Prepare" -> Taps "Ready for Pickup".
  Result: Package QR sticker generated.

[STEP 5: Delivery Partner Claims & Delivers]
  Action: Online Rider accepts delivery -> Navigates to shop -> Scans package pickup QR -> Marks Out for Delivery.
  Action: Rider navigates to customer flat -> Scans customer handover QR -> Taps "Mark as Delivered".
  Result: Order marked DELIVERED, rider wallet credited (+₹64), vendor balance released, active lock cleared.
```
