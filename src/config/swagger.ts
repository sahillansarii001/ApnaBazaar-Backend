export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Apna बाजार Marketplace API',
    version: '1.0.0',
    description:
      'Central REST & Socket.IO backend serving Customer, Vendor, Delivery Partner, Building Admin, and Super Admin applications.',
  },
  servers: [{ url: '/api/v1', description: 'Version 1 API' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/auth/register/otp/request': {
      post: {
        tags: ['Auth'],
        summary: 'Generate and dispatch separate 6-digit OTPs for phone and email registration verification',
      },
    },
    '/auth/register/otp/verify': {
      post: {
        tags: ['Auth'],
        summary: 'Verify both phone and email OTPs and return a signed registration verification token',
      },
    },
    '/auth/digilocker/initiate': {
      post: {
        tags: ['Auth'],
        summary: 'Initiate DigiLocker OAuth2 PKCE or dev sandbox Aadhaar eKYC verification session',
      },
    },
    '/auth/digilocker/sandbox-verify': {
      post: {
        tags: ['Auth'],
        summary: 'Verify Aadhaar via non-production DigiLocker sandbox OTP and issue signed masked token',
      },
    },
    '/auth/digilocker/status/{sessionId}': {
      get: {
        tags: ['Auth'],
        summary: 'Poll DigiLocker verification session status and claim verified Aadhaar token',
      },
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register Customer, Vendor, Delivery Partner, or Building Admin account',
      },
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate via mobile/email + password or Supabase JWT with strict role verification',
      },
    },
    '/auth/otp/request': { post: { tags: ['Auth'], summary: 'Request OTP for login or password recovery' } },
    '/auth/otp/verify': { post: { tags: ['Auth'], summary: 'Verify OTP and sign in or reset password' } },
    '/auth/me': { get: { tags: ['Auth'], summary: 'Hydrate current authenticated session' } },
    '/users/me': {
      get: { tags: ['Users'], summary: 'Get authenticated user & profile' },
      patch: { tags: ['Users'], summary: 'Update profile metadata' },
    },
    '/customers/catalog': { get: { tags: ['Customers'], summary: 'Fetch hydrated customer marketplace catalog' } },
    '/customers/maps/reverse-geocode': {
      get: {
        tags: ['Customers'],
        summary: 'Reverse-geocode GPS coordinates into structured street, area, city, state, and PIN code',
      },
    },
    '/customers/maps/pincode': {
      get: {
        tags: ['Customers'],
        summary: 'Resolve Indian 6-digit PIN code into area suggestions, city, and state',
      },
    },
    '/customers/addresses': {
      get: { tags: ['Customers'], summary: 'List customer delivery addresses' },
      post: { tags: ['Customers'], summary: 'Create delivery address with geocoding' },
    },
    '/shops': { get: { tags: ['Shops'], summary: 'Discover nearby approved kirana shops' } },
    '/products': {
      get: { tags: ['Products'], summary: 'Browse/search/filter marketplace products' },
      post: { tags: ['Products'], summary: 'Create product listing (Approved Vendor only)' },
    },
    '/inventory/{productId}/adjust': {
      patch: { tags: ['Inventory'], summary: 'Adjust product stock count with movement audit log' },
    },
    '/cart': {
      get: { tags: ['Cart'], summary: 'Get multi-shop grouped cart and server-calculated totals' },
      delete: { tags: ['Cart'], summary: 'Clear customer cart' },
    },
    '/cart/items': { post: { tags: ['Cart'], summary: 'Add item to cart' } },
    '/groups': {
      get: { tags: ['Group Buying'], summary: 'List active group discount campaigns' },
      post: { tags: ['Group Buying'], summary: 'Create new group buying campaign with stock reservation' },
    },
    '/groups/{dealId}/join': {
      post: { tags: ['Group Buying'], summary: 'Join group deal & compute unlocked tier dynamically' },
    },
    '/groups/{dealId}/complete': {
      post: { tags: ['Group Buying'], summary: 'Finalize campaign and generate individual participant orders' },
    },
    '/orders/checkout': {
      post: { tags: ['Orders'], summary: 'Create parent Order + isolated ShopOrders + packages' },
    },
    '/orders/{orderId}/invoice': {
      get: { tags: ['Orders'], summary: 'Generate itemized customer invoice' },
    },
    '/payments/verify': {
      post: { tags: ['Payments'], summary: 'Verify Razorpay HMAC payment signature on server' },
    },
    '/payments/webhook': {
      post: { tags: ['Payments'], summary: 'Idempotent Razorpay webhook receiver with signature verification' },
    },
    '/refunds': {
      get: { tags: ['Refunds'], summary: 'List refund requests' },
      post: { tags: ['Refunds'], summary: 'Customer submits refund request' },
    },
    '/vendors/dashboard': {
      get: { tags: ['Vendors'], summary: 'Fetch vendor KPIs, isolated shop orders, inventory, deals & settlements' },
    },
    '/vendors/orders/{orderId}/status': {
      patch: { tags: ['Vendors'], summary: 'Advance shop fulfilment order stage' },
    },
    '/delivery/workspace': {
      get: { tags: ['Delivery'], summary: 'Fetch partner shift status, assignments & payouts' },
    },
    '/delivery/assignments/{assignmentId}/accept': {
      post: { tags: ['Delivery'], summary: 'Claim delivery task with single-partner lock' },
    },
    '/qr/verify': {
      post: { tags: ['QR'], summary: 'Cryptographically verify PICKUP or HANDOVER package QR token' },
    },
    '/buildings/me/dashboard': {
      get: { tags: ['Buildings'], summary: 'Fetch building floors, flats, slots & privacy-safe coordination summary' },
    },
    '/residents/{membershipId}/review': {
      patch: { tags: ['Residents'], summary: 'Approve or reject resident building membership' },
    },
    '/announcements': {
      get: { tags: ['Announcements'], summary: 'List society announcements' },
      post: { tags: ['Announcements'], summary: 'Publish society announcement to verified residents' },
    },
    '/coupons/validate': {
      post: { tags: ['Coupons'], summary: 'Validate coupon eligibility & compute discount' },
    },
    '/reviews': {
      post: { tags: ['Reviews'], summary: 'Submit verified-purchase shop/product review' },
    },
    '/support/tickets': {
      get: { tags: ['Support'], summary: 'List support complaints' },
      post: { tags: ['Support'], summary: 'Create customer support ticket' },
    },
    '/admin/overview': {
      get: { tags: ['Admin'], summary: 'Fetch platform overview, KYC queue, orders, refunds & analytics' },
    },
    '/analytics/overview': {
      get: { tags: ['Analytics'], summary: 'Fetch GMV, group-buy share & top performing shops' },
    },
    '/uploads/kyc-document': {
      post: { tags: ['Uploads'], summary: 'Upload private verification document' },
    },
  },
};
