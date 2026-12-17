# Workflow Documentation – Payment Processing & Financial Ledgers

## 1. Supported Payment Methods
- **UPI**: Instant UPI intent payment via Razorpay / simulated gateway.
- **Credit / Debit Card**: Online card capture.
- **Net Banking**: Bank transfer intent.
- **Cash on Delivery (COD)**: Doorstep cash collection upon handover QR verification.

---

## 2. Financial Ledger & Settlement Engine
```text
Customer Pays Total Order Bill (e.g. ₹870)
       │
       ├─► Platform Commission (4%): ₹34.80 credited to Super Admin ledger
       ├─► Delivery Payout: ₹43.00 credited to Delivery Partner wallet
       └─► Net Shop Settlement: ₹792.20 placed in Vendor pendingSettlement
       
Delivery Partner completes doorstep handover scan
       │
       ▼
Vendor pendingSettlement moves to availableBalance (Ready for bank payout)
Delivery Partner availableBalance available for immediate withdrawal (POST /api/v1/delivery/payouts/withdraw)
```
