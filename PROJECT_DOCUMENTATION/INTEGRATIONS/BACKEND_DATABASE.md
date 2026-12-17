# Integration Reference – Backend-Database Architecture

## 1. MongoDB Connection Setup
- **Implementation**: `src/config/database.ts`
- **URI**: `mongodb://127.0.0.1:27017/apnabazaar`
- **IPv4 Resolution**: Explicit IPv4 loopback (`127.0.0.1`) prevents Node.js v20+ IPv6 resolution hangs.
- **Index Synchronization**: `syncDatabaseIndexes()` automatically builds collection indexes on startup.

---

## 2. Transaction Management (`runAtomicSession`)
- Supports multi-document MongoDB transactions for checkout order creation, group deal resolution, and partner payout credits.
- Automatic rollback on unhandled exceptions.
