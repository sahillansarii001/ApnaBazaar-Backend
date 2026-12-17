# Integration Reference – Frontend-Backend Communication

## 1. API Client Specification
- **Implementation**: `src/services/apiClient.ts`
- **Base URL**: Configured in `src/constants/env.ts` (`appEnv.apiBaseUrl`, defaults to `http://127.0.0.1:5000/api/v1`).
- **Request Function**: `requestJson<T>(path, options)`
- **Authentication**: Automatically injects `Authorization: Bearer <token>` from `useSessionStore`.

---

## 2. Request Timeout & AbortController Resilience
- **Timeout**: 15-second explicit `AbortController` timeout per request.
- **Timeout Error Handling**: Aborted requests raise `ApiRequestError` with code `REQUEST_TIMEOUT`.
- **Unreachable Network Handling**: Failed fetch calls raise `NETWORK_UNREACHABLE` with human-readable error banners urging the user to check internet connectivity and verify the backend API server is running.
