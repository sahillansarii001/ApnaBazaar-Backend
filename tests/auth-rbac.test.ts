import { api, auth, loginAs } from './helpers/http';
import { getFixtures, TEST_EMAIL, TEST_PASSWORD, TEST_PHONE } from './helpers/fixtures';

describe('Health, routing and error envelopes', () => {
  it('GET /health reports a connected database', async () => {
    const res = await api().get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.database).toBe('connected');
    expect(res.body.environment).toBe('test');
  });

  it('returns 404 envelope for unknown routes', async () => {
    const res = await api().get('/api/v1/definitely-not-a-route');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.errorCode).toBe('ROUTE_NOT_FOUND');
  });

  it('serves the OpenAPI document', async () => {
    const res = await api().get('/api/v1/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBeDefined();
  });

  it('rejects requests without a Bearer token', async () => {
    const res = await api().get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('rejects forged Bearer tokens', async () => {
    const res = await api().get('/api/v1/auth/me').set(auth('not.a.real.token'));
    expect(res.status).toBe(401);
  });
});

describe('Authentication for all five role portals', () => {
  it('logs in each seeded role and returns a usable session', async () => {
    const cases: Array<{
      phone: string;
      email: string;
      role: 'customer' | 'vendor' | 'delivery' | 'super-admin' | 'building-admin';
      slug: string;
    }> = [
      { phone: TEST_PHONE.customer, email: TEST_EMAIL.customer, role: 'customer', slug: 'customer' },
      { phone: TEST_PHONE.vendor, email: TEST_EMAIL.vendor, role: 'vendor', slug: 'vendor' },
      { phone: TEST_PHONE.delivery, email: TEST_EMAIL.delivery, role: 'delivery', slug: 'delivery' },
      {
        phone: TEST_PHONE.superAdmin,
        email: TEST_EMAIL.superAdmin,
        role: 'super-admin',
        slug: 'super-admin',
      },
      {
        phone: TEST_PHONE.buildingAdmin,
        email: TEST_EMAIL.buildingAdmin,
        role: 'building-admin',
        slug: 'building-admin',
      },
    ];

    for (const c of cases) {
      const byPhone = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: c.phone, password: TEST_PASSWORD, role: c.role });
      expect(byPhone.status).toBe(200);
      expect(byPhone.body.data.role).toBe(c.slug);
      expect(byPhone.body.data.token).toBeTruthy();

      const byEmail = await api()
        .post('/api/v1/auth/login')
        .send({ identifier: c.email, password: TEST_PASSWORD, role: c.role });
      expect(byEmail.status).toBe(200);

      const me = await api().get('/api/v1/auth/me').set(auth(byPhone.body.data.token));
      expect(me.status).toBe(200);
      expect(me.body.data.role).toBe(c.slug);
    }
  });

  it('blocks logging into the wrong role portal with 403', async () => {
    const res = await api().post('/api/v1/auth/login').send({
      identifier: TEST_PHONE.customer,
      password: TEST_PASSWORD,
      role: 'vendor',
    });
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it('rejects wrong password and unknown accounts with 401', async () => {
    const wrongPass = await api().post('/api/v1/auth/login').send({
      identifier: TEST_PHONE.customer,
      password: 'WrongPass@123',
      role: 'customer',
    });
    expect(wrongPass.status).toBe(401);

    const unknown = await api().post('/api/v1/auth/login').send({
      identifier: '9000000000',
      password: TEST_PASSWORD,
      role: 'customer',
    });
    expect(unknown.status).toBe(401);
  });

  it('blocks suspended/blocked accounts from logging in', async () => {
    const res = await api().post('/api/v1/auth/login').send({
      identifier: TEST_PHONE.blockedCustomer,
      password: TEST_PASSWORD,
      role: 'customer',
    });
    expect(res.status).toBe(403);
    expect(res.body.message.toLowerCase()).toContain('blocked');
  });

  it('validates login payloads', async () => {
    const res = await api()
      .post('/api/v1/auth/login')
      .send({ identifier: TEST_PHONE.customer });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('supports logout', async () => {
    const token = await loginAs(TEST_PHONE.customer, 'customer');
    const res = await api().post('/api/v1/auth/logout').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.data.signedOut).toBe(true);
  });
});

describe('Role-based access control (RBAC)', () => {
  it('prevents each role from entering another portal', async () => {
    const customer = await loginAs(TEST_PHONE.customer, 'customer');
    const vendor = await loginAs(TEST_PHONE.vendor, 'vendor');
    const delivery = await loginAs(TEST_PHONE.delivery, 'delivery');
    const admin = await loginAs(TEST_PHONE.superAdmin, 'super-admin');
    const buildingAdmin = await loginAs(TEST_PHONE.buildingAdmin, 'building-admin');

    // Customer blocked from vendor / admin / building / delivery routes
    expect((await api().get('/api/v1/vendors/dashboard').set(auth(customer))).status).toBe(403);
    expect((await api().get('/api/v1/admin/overview').set(auth(customer))).status).toBe(403);
    expect((await api().get('/api/v1/delivery/workspace').set(auth(customer))).status).toBe(403);
    expect((await api().get('/api/v1/buildings/me/dashboard').set(auth(customer))).status).toBe(403);

    // Vendor blocked from admin and customer-only cart
    expect((await api().get('/api/v1/admin/overview').set(auth(vendor))).status).toBe(403);
    expect((await api().get('/api/v1/cart').set(auth(vendor))).status).toBe(403);

    // Delivery partner blocked from admin and vendor dashboard
    expect((await api().get('/api/v1/admin/overview').set(auth(delivery))).status).toBe(403);
    expect((await api().get('/api/v1/vendors/dashboard').set(auth(delivery))).status).toBe(403);

    // Super admin cannot use customer-only checkout/list
    expect((await api().get('/api/v1/orders').set(auth(admin))).status).toBe(403);
    expect((await api().post('/api/v1/cart/items').set(auth(admin)).send({})).status).toBe(403);

    // Building admin blocked from admin overview
    expect((await api().get('/api/v1/admin/overview').set(auth(buildingAdmin))).status).toBe(403);
  });

  it('blocks unapproved vendor and delivery partner accounts with 403', async () => {
    const pendingVendor = await loginAs(TEST_PHONE.vendorPending, 'vendor');
    const pendingLogin = await api()
      .post('/api/v1/auth/login')
      .send({ identifier: TEST_PHONE.vendorPending, password: TEST_PASSWORD, role: 'vendor' });
    expect(pendingLogin.status).toBe(200);
    expect(pendingLogin.body.data.approvalStatus).toBe('PENDING');

    const vendorDash = await api()
      .get('/api/v1/vendors/dashboard')
      .set(auth(pendingVendor));
    expect(vendorDash.status).toBe(403);

    const pendingDelivery = await loginAs(TEST_PHONE.deliveryPending, 'delivery');
    const deliveryDash = await api()
      .get('/api/v1/delivery/workspace')
      .set(auth(pendingDelivery));
    expect(deliveryDash.status).toBe(403);
  });
});

describe('Registration onboarding flow', () => {
  it('validates password confirmation mismatch and missing names', async () => {
    const mismatch = await api().post('/api/v1/auth/register').send({
      firstName: 'Test',
      lastName: 'User',
      phone: '9000011111',
      password: 'Password@123',
      confirmPassword: 'Password@999',
      role: 'customer',
    });
    expect(mismatch.status).toBe(400);

    const noName = await api().post('/api/v1/auth/register').send({
      phone: '9000011112',
      password: 'Password@123',
      role: 'customer',
    });
    expect(noName.status).toBe(400);
  });

  it('completes email OTP verification and registers a customer', async () => {
    const phone = '9000012222';
    const email = 'new.shopper@test.local';

    const otpRequest = await api()
      .post('/api/v1/auth/register/otp/request')
      .send({ phone, email, firstName: 'New' });
    expect(otpRequest.status).toBe(200);
    expect(otpRequest.body.data.expiresInSeconds).toBe(600);
    const emailOtp = otpRequest.body.data.devOtpHints?.emailOtp;
    expect(emailOtp).toMatch(/^\d{6}$/);

    const duplicate = await api()
      .post('/api/v1/auth/register/otp/request')
      .send({ phone: TEST_PHONE.customer, email: 'other@test.local' });
    expect(duplicate.status).toBe(409);

    const badVerify = await api()
      .post('/api/v1/auth/register/otp/verify')
      .send({ phone, email, emailOtp: '000000' });
    expect(badVerify.status).toBe(401);

    const verify = await api()
      .post('/api/v1/auth/register/otp/verify')
      .send({ phone, email, emailOtp });
    expect(verify.status).toBe(200);
    const registrationVerificationToken = verify.body.data.registrationVerificationToken;
    expect(registrationVerificationToken).toBeTruthy();

    const register = await api().post('/api/v1/auth/register').send({
      firstName: 'New',
      lastName: 'Shopper',
      phone,
      email,
      password: 'Password@123',
      confirmPassword: 'Password@123',
      role: 'customer',
      registrationVerificationToken,
      address: {
        label: 'Home',
        flatNumber: 'Flat 102',
        buildingName: 'Green Heights',
        street: '100 Feet Road',
        area: 'Indiranagar',
        city: 'Bengaluru',
        pinCode: '560038',
      },
    });
    expect(register.status).toBe(201);
    expect(register.body.data.role).toBe('customer');
    expect(register.body.data.token).toBeTruthy();

    const login = await api()
      .post('/api/v1/auth/login')
      .send({ identifier: phone, password: 'Password@123', role: 'customer' });
    expect(login.status).toBe(200);

    const duplicateRegister = await api().post('/api/v1/auth/register').send({
      firstName: 'New',
      lastName: 'Shopper',
      phone,
      password: 'Password@123',
      role: 'customer',
    });
    expect(duplicateRegister.status).toBe(409);
  });

  it('registers a vendor in pending approval state', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      firstName: 'Meena',
      lastName: 'Rao',
      phone: '9000013333',
      email: 'meena.vendor@test.local',
      password: 'Password@123',
      role: 'vendor',
      shopName: 'Meena Stores',
      address: {
        label: 'Shop',
        flatNumber: 'Shop 4',
        buildingName: 'Meena Stores',
        street: '4th Cross, Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        pinCode: '560038',
      },
    });
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe('vendor');
    expect(res.body.data.approvalStatus).toBe('PENDING');
    const token = res.body.data.token;

    const pendingDashboard = await api().get('/api/v1/vendors/dashboard').set(auth(token));
    expect(pendingDashboard.status).toBe(403);
  });

  it('requires a vehicle number for motorized delivery partners', async () => {
    const invalid = await api().post('/api/v1/auth/register').send({
      firstName: 'Ravi',
      lastName: 'Kumar',
      phone: '9000014444',
      password: 'Password@123',
      role: 'delivery',
      vehicleType: 'Two-Wheeler',
    });
    expect(invalid.status).toBe(400);

    const bicycle = await api().post('/api/v1/auth/register').send({
      firstName: 'Ravi',
      lastName: 'Kumar',
      phone: '9000014444',
      password: 'Password@123',
      role: 'delivery',
      vehicleType: 'Bicycle',
      zone: 'Indiranagar',
    });
    expect(bicycle.status).toBe(201);
    expect(bicycle.body.data.approvalStatus).toBe('PENDING');
  });

  it('registers a building admin with a pending building', async () => {
    const res = await api().post('/api/v1/auth/register').send({
      firstName: 'Suresh',
      lastName: 'Menon',
      phone: '9000015555',
      email: 'suresh.building@test.local',
      password: 'Password@123',
      role: 'building-admin',
      designation: 'Society Secretary',
      buildingName: 'Lake View',
      societyFullName: 'Lake View Residency',
      address: {
        label: 'Society',
        street: '100 Feet Road, Indiranagar',
        area: 'Indiranagar',
        city: 'Bengaluru',
        pinCode: '560038',
      },
      totalFloors: 4,
      totalFlats: 16,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.role).toBe('building-admin');
    const token = res.body.data.token;
    const dashboard = await api().get('/api/v1/buildings/me/dashboard').set(auth(token));
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.data.approvalStatus).toBe('PENDING');
  });

  it('seeded fixtures exist for all role accounts', () => {
    const fx = getFixtures();
    expect(fx.users.customer.email).toBe(TEST_EMAIL.customer);
    expect(fx.shops.shop1.approvalStatus).toBe('APPROVED');
  });
});
