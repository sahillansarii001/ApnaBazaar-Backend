# Vendor Panel – Feature Reference

## 1. Storefront & Duty Management
- **Feature**: Toggle shop duty `Open` or `Closed`.
- **Effect**: When `Closed`, shop products are hidden from customer search and new order placements are blocked.

## 2. Product Catalog & SKU Inventory
- **Feature**: Add, edit, or delete product SKUs.
- **Fields**: Category, Name, Description, Unit Label (`1 kg`, `500 ml`), Base Price, Discounted Price, Stock Quantity, Group Deal Eligibility, Product Photo.

## 3. Shop Order Fulfillment Pipeline
- **Pipeline**: `CONFIRMED` -> `PREPARING` -> `READY_FOR_PICKUP`.
- **Package Pickup QR**: Generates cryptographic `ABQR1` signed QR tokens or prints pickup labels for assigned riders.

## 4. Group Buying Campaign Publishing
- **Feature**: Publish discounted bulk deals for nearby residential societies with target thresholds and timeframes.

## 5. Sales Settlements & Financial Ledgers
- **Feature**: Track settled vs pending balance. Upon rider delivery completion, pending settlements move into `availableBalance`.
