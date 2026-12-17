# 05 Authentication, Authorization & Role Security Blueprint

## 1. Authentication Architecture

ApnaBazar implements a stateless **JSON Web Token (JWT)** authentication model with client-side Zustand store persistence (`useSessionStore`).

### A. Token Generation & Lifespan
- **Token Type**: Bearer JWT
- **Secret Key**: `env.JWT_SECRET` (configured in `ApnaBazaar-Backend/src/config/env.ts`)
- **Expiration**: 7 Days (604,800 seconds)
- **Token Payload Structure**:
```json
{
  "userId": "664abc1234567890abcdef12",
  "identifier": "sahil@example.com",
  "roles": ["CUSTOMER"],
  "activeRole": "CUSTOMER",
  "customerId": "664abc1234567890abcdef13",
  "vendorId": null,
  "deliveryPartnerId": null,
  "buildingId": "664abc1234567890abcdef14",
  "iat": 1700000000,
  "exp": 1700604800
}
```

---

## 2. Role Hierarchy & Access Matrix

ApnaBazar supports 5 strict user roles:

| Role Code | User Class | Workspace Entry Route | Primary Permissions |
|---|---|---|---|
| `CUSTOMER` | Registered Shopper | `/(customer)` | Browse catalog, multi-shop cart, checkout, join group deals, manage profile & addresses |
| `VENDOR` | Kirana Shop Owner | `/(vendor)` | Manage shop status (Open/Closed), SKU catalog, vendor orders, group deal publishing, earnings |
| `DELIVERY_PARTNER` | Delivery Rider | `/(delivery)` | Duty status (Online/Offline), atomic order acceptance, QR pickup scan, customer handover QR scan, payout withdrawal |
| `BUILDING_ADMIN` | Society Committee Member | `/(building-admin)` | Building profile, floor/flat registry, resident verification, gate slot toggles, society announcements |
| `SUPER_ADMIN` | Platform Operator | `/(super-admin)` | Vendor applications verification, delivery partner eKYC approval, customer account blocks, global GMV analytics, support ticket resolution |

---

## 3. 3-Step Registration Workflow

All new accounts follow a 3-step verification flow:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant App as Frontend (RegisterScreen)
    participant API as Backend REST API (/auth)
    participant DB as MongoDB Database

    User->>App: Step 1: Select Role & Enter Personal/Business Details
    App->>API: POST /api/v1/auth/register
    API->>DB: Save User & Profile Records (isEmailVerified=false)
    API-->>App: { userId, requiresOtp: true, maskedEmail }
    
    User->>App: Step 2: Enter 6-Digit Email OTP
    App->>API: POST /api/v1/auth/otp/verify { userId, otpCode }
    API->>DB: Set isEmailVerified = true
    API-->>App: { success: true, verified: true }
    
    User->>App: Step 3: Enter & Confirm Password
    App->>API: POST /api/v1/auth/set-password { userId, password }
    API->>DB: Hash password with bcrypt & Save User
    API-->>App: { token, session: UserSession }
    
    alt Role is CUSTOMER or BUILDING_ADMIN
        App->>User: Route to Workspace (/(customer) or /(building-admin))
    else Role is VENDOR or DELIVERY_PARTNER
        App->>User: Route to Holding Screen (/(auth)/pending-approval)
    end
```

---

## 4. Super Admin Approval Gate Holding Screen

For `VENDOR` and `DELIVERY_PARTNER` accounts, registration or sign-in before Super Admin approval holds the user on `/(auth)/pending-approval` ([`PendingApprovalScreen.tsx`](file:///C:/Users/Ahmed%20khan/Documents/NIT/CODING/ApnaBazar/ApnaBazaar-Frontend/src/features/auth/PendingApprovalScreen.tsx)).

- **Route Guard**: `resolvePostAuthRoute(session)` checks `isPartnerApprovalPending(session)`.
- **Holding Screen Display**:
  - Displays submitted Applicant Name, Shop/Address, Phone, Email, and status badge (`Pending Super Admin Approval`, `Review Update Needed`, or `Application Rejected`).
  - **"Check Approval Status"** button: Triggers `refreshSession()` (`GET /api/v1/auth/me`). Once Super Admin approves the account in backend, the partner is automatically unlocked and routed to `/(vendor)` or `/(delivery)`.
  - **"Log Out"** button: Signs out session cleanly.

---

## 5. Security & Middleware Implementation

### A. JWT Authentication Middleware (`src/middleware/authMiddleware.ts`)
```ts
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Authentication token required');
  }
  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as AuthPrincipal;
    req.principal = payload;
    next();
  } catch {
    throw new UnauthorizedError('Invalid or expired authentication token');
  }
}
```

### B. Role-Based Access Control (RBAC) Middleware
```ts
export function requireRoles(...allowedRoles: RoleType[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const principal = getPrincipal(req);
    if (!allowedRoles.includes(principal.activeRole)) {
      throw new ForbiddenError(`Access restricted to roles: ${allowedRoles.join(', ')}`);
    }
    next();
  };
}
```

### C. Partner Verification Gate Middleware
```ts
export function requireApprovedPartnerAccount(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const principal = getPrincipal(req);
  if (principal.activeRole === 'VENDOR' || principal.activeRole === 'DELIVERY_PARTNER') {
    if (principal.approvalStatus !== 'APPROVED') {
      throw new ForbiddenError('Super Admin approval required before accessing partner workspace');
    }
  }
  next();
}
```
