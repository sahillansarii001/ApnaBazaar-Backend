# Testing Reference – Functional Test Suite

## Test Cases Matrix

| Test ID | Module | Scenario | Expected Result | Status |
|---|---|---|---|---|
| `TC-AUTH-01` | Auth | Register new Customer account | User registered, OTP verified, password set, session token issued. | PASS |
| `TC-AUTH-02` | Auth | Register new Vendor account | User registered, held on `/(auth)/pending-approval` until Super Admin approval. | PASS |
| `TC-AUTH-03` | Auth | Login with incorrect password | Returns `401 Unauthorized` with error message `"Invalid identifier or password"`. | PASS |
| `TC-CART-01` | Customer | Add items from 2 different Kirana shops | Cart stores items by shop, calculates subtotals, savings, and delivery fee. | PASS |
| `TC-GROUP-01` | Group Deals | Join active group deal | Stock reserved on DB, progress bar updates, tier price lowers in real time. | PASS |
| `TC-DEL-01` | Delivery | Rider accepts order while offline | Backend rejects with `400 Bad Request` ("You are currently offline"). | PASS |
| `TC-DEL-02` | Delivery | Rider accepts 2nd order while active | Backend rejects with `409 Conflict` ("Active delivery capacity limit reached"). | PASS |
| `TC-DEL-03` | Delivery | Rider tries going offline during active delivery | Backend rejects with `400 Bad Request` ("Cannot go offline during active delivery"). | PASS |
| `TC-QR-01` | QR | Rider verifies package QR code at shop | `pickupVerified` set to true, order status updates to `OUT_FOR_DELIVERY`. | PASS |
| `TC-QR-02` | QR | Rider verifies customer handover QR | `handoverVerified` set to true, order marked `DELIVERED`, payout credited. | PASS |
