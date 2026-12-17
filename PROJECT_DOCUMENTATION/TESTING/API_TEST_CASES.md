# Testing Reference – Backend API Test Suite

## Jest Automated Test Suite (`tests/auth-rbac.test.ts`)

Automated backend tests verify JWT authentication, role guards, and endpoints:
- `POST /api/v1/auth/login`: Validates credential matching & JWT token generation.
- `GET /api/v1/auth/me`: Verifies active role workspace payload.
- `requireRoles('SUPER_ADMIN')`: Rejects non-admin requests with `403 Forbidden`.
- `requireApprovedPartnerAccount`: Rejects unapproved vendor/delivery requests with `403 Forbidden`.
- `POST /api/v1/orders/checkout`: Validates cart calculations and split order creation.
- `POST /api/v1/delivery/assignments/:id/accept`: Validates atomic claim lock and offline prevention.
- `POST /api/v1/qr/verify`: Validates signed `ABQR1` token verification & duplicate scan rejection.
