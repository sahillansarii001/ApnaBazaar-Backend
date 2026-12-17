# Workflow Documentation – Registration & Login Architecture

## 1. Overview
ApnaBazar uses a single unified authentication system supporting 5 distinct user roles (`CUSTOMER`, `VENDOR`, `DELIVERY_PARTNER`, `BUILDING_ADMIN`, `SUPER_ADMIN`).

---

## 2. 3-Step Registration Flow
```text
Step 1: Role & Profile Information Input
       │ (Customer / Vendor / Delivery / Building Admin specific forms)
       ▼
POST /api/v1/auth/register
       │ Creates User & Role-Specific Profile Records in MongoDB (isEmailVerified=false)
       ▼
Step 2: Email OTP 6-Digit Verification
       │ User enters 6-digit OTP code sent to email
       ▼
POST /api/v1/auth/otp/verify
       │ Verifies OTP hash & sets isEmailVerified=true
       ▼
Step 3: Password Creation
       │ User creates and confirms password
       ▼
POST /api/v1/auth/set-password
       │ Hashes password via bcrypt & issues Bearer JWT token
       ▼
Role Destination Routing:
       ├─ CUSTOMER / BUILDING_ADMIN -> Routed directly to workspace dashboard
       └─ VENDOR / DELIVERY_PARTNER -> Held on /(auth)/pending-approval screen
```

---

## 3. Login & Role Portal Flow
- **Endpoint**: `POST /api/v1/auth/login`
- **Request Body**: `{ identifier: "email or 10-digit phone", password: "..." }`
- **Response**: `{ token: "Bearer eyJ...", session: UserSession }`
- **Routing**: `resolvePostAuthRoute(session)` inspects role and `approvalStatus`. Unapproved merchants/riders are routed to `/(auth)/pending-approval`; authorized users open `ROLE_ENTRY_ROUTES[role]`.
- **Session Persistence**: Token and session object persist in `localStorage` via Zustand `useSessionStore` `persist` middleware.
