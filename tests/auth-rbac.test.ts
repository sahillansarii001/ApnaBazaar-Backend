import request from 'supertest';
import { createApp } from '@/app';

const app = createApp();

describe('Authentication, RBAC & Account Controls', () => {
  it('registers a customer, rejects duplicate phone, and enforces role login checks', async () => {
    const regResponse = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Meera Nair',
      phone: '9880112233',
      password: 'Password123!',
      role: 'customer',
      buildingName: 'Green Heights',
      flatNumber: 'Flat 302',
    });

    expect(regResponse.status).toBe(201);
    expect(regResponse.body.success).toBe(true);
    expect(regResponse.body.data.role).toBe('customer');
    expect(typeof regResponse.body.data.token).toBe('string');

    const duplicateResponse = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Meera Duplicate',
      phone: '9880112233',
      password: 'Password123!',
      role: 'customer',
    });
    expect(duplicateResponse.status).toBe(409);

    // Prevent customer escalating into super-admin or vendor workspace via login role flag
    const forgedRoleLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9880112233',
      password: 'Password123!',
      role: 'super-admin',
    });
    expect(forgedRoleLogin.status).toBe(403);

    const validLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9880112233',
      password: 'Password123!',
      role: 'customer',
    });
    expect(validLogin.status).toBe(200);
    const customerToken = validLogin.body.data.token as string;

    // Customer cannot call vendor, delivery, or admin endpoints
    const [vendorTry, deliveryTry, adminTry] = await Promise.all([
      request(app)
        .get('/api/v1/vendors/dashboard')
        .set('Authorization', `Bearer ${customerToken}`),
      request(app)
        .get('/api/v1/delivery/workspace')
        .set('Authorization', `Bearer ${customerToken}`),
      request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${customerToken}`),
    ]);

    expect(vendorTry.status).toBe(403);
    expect(deliveryTry.status).toBe(403);
    expect(adminTry.status).toBe(403);
  });

  it('blocks suspended/blocked accounts and allows Super Admin to reactivate', async () => {
    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9741255508',
      password: 'ApnaBazaar@2026',
      role: 'customer',
    });
    expect(blockedLogin.status).toBe(403);

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '8041200100',
      password: 'ApnaBazaar@2026',
      role: 'super-admin',
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.token as string;

    const overview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overview.status).toBe(200);

    const blockedCustomer = (
      overview.body.data.customers as Array<{ id: string; fullName: string }>
    ).find((c) => c.fullName.includes('Arjun'));
    expect(blockedCustomer).toBeDefined();

    const reactivate = await request(app)
      .patch(`/api/v1/admin/customers/${blockedCustomer!.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });
    expect(reactivate.status).toBe(200);

    const retryLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '9741255508',
      password: 'ApnaBazaar@2026',
      role: 'customer',
    });
    expect(retryLogin.status).toBe(200);
  });

  it('infers role automatically from email or phone credentials when role is omitted', async () => {
    const vendorByEmail = await request(app).post('/api/v1/auth/login').send({
      identifier: 'sharma.vendor@apnabazaar.local',
      password: 'ApnaBazaar@2026',
    });
    expect(vendorByEmail.status).toBe(200);
    expect(vendorByEmail.body.data.role).toBe('vendor');

    const buildingByPhone = await request(app).post('/api/v1/auth/login').send({
      identifier: '9845511102',
      password: 'ApnaBazaar@2026',
    });
    expect(buildingByPhone.status).toBe(200);
    expect(buildingByPhone.body.data.role).toBe('building-admin');
  });

  it('completes customer dual-OTP signup verification, password confirmation, and optional vs labeled address storage', async () => {
    const otpRequestRes = await request(app).post('/api/v1/auth/register/otp/request').send({
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      firstName: 'Priya',
    });
    expect(otpRequestRes.status).toBe(200);
    expect(typeof otpRequestRes.body.data.whatsappDispatched).toBe('boolean');
    expect(typeof otpRequestRes.body.data.emailDispatched).toBe('boolean');
    const { phoneOtp, emailOtp } = otpRequestRes.body.data.devOtpHints as {
      phoneOtp: string;
      emailOtp: string;
    };
    expect(phoneOtp).toHaveLength(6);
    expect(emailOtp).toHaveLength(6);

    const wrongOtpRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      phoneOtp: '000000',
      emailOtp,
    });
    expect(wrongOtpRes.status).toBe(401);

    const verifiedRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      phoneOtp,
      emailOtp,
    });
    expect(verifiedRes.status).toBe(200);
    const verificationToken = verifiedRes.body.data.registrationVerificationToken as string;

    const mismatchPasswordRes = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Priya',
      lastName: 'Nair',
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      password: 'Password123!',
      confirmPassword: 'Mismatch123!',
      role: 'customer',
      registrationVerificationToken: verificationToken,
    });
    expect(mismatchPasswordRes.status).toBe(400);

    // Optional delivery address skipped during signup
    const createdWithoutAddress = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Priya',
      lastName: 'Nair',
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'customer',
      registrationVerificationToken: verificationToken,
    });
    expect(createdWithoutAddress.status).toBe(201);
    expect(createdWithoutAddress.body.data.hasSavedAddress).toBe(false);

    const customerToken = createdWithoutAddress.body.data.token as string;
    const reverseGeoRes = await request(app).get(
      '/api/v1/customers/maps/reverse-geocode?lat=12.9716&lng=77.6412'
    );
    expect(reverseGeoRes.status).toBe(200);
    expect(reverseGeoRes.body.data.pinCode).toBe('560038');

    const pinLookupRes = await request(app).get(
      '/api/v1/customers/maps/pincode?pinCode=560038'
    );
    expect(pinLookupRes.status).toBe(200);
    expect(pinLookupRes.body.data.found).toBe(true);
    expect(pinLookupRes.body.data.area).toBe('Indiranagar');
    expect(pinLookupRes.body.data.city).toBe('Bengaluru');
    expect(pinLookupRes.body.data.state).toBe('Karnataka');

    const invalidPinRes = await request(app).get(
      '/api/v1/customers/maps/pincode?pinCode=123'
    );
    expect(invalidPinRes.status).toBe(400);

    // Customer adds labeled address later before checkout (e.g. Hotel or custom Other label)
    const addHotelAddress = await request(app)
      .post('/api/v1/customers/addresses')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        label: 'Hotel',
        name: 'Priya Nair',
        phoneNumber: '9845990011',
        flatNumber: 'Room 304',
        buildingName: 'The Chancery Hotel',
        street: reverseGeoRes.body.data.street,
        area: reverseGeoRes.body.data.area,
        city: reverseGeoRes.body.data.city,
        state: reverseGeoRes.body.data.state,
        pinCode: reverseGeoRes.body.data.pinCode,
      });
    expect(addHotelAddress.status).toBe(201);
    expect(addHotelAddress.body.data.label).toBe('Hotel');
    expect(addHotelAddress.body.data.isDefault).toBe(true);
  });
});
