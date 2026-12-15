import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '@/app';
import { DeliveryPartnerModel, UserModel } from '@/models';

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

    const platformUsers = overview.body.data.users as Array<{
      id: string;
      role: string;
      roleLabel: string;
    }>;
    expect(platformUsers.some((u) => u.role === 'customer' && u.roleLabel === 'Customer')).toBe(
      true
    );
    expect(platformUsers.some((u) => u.role === 'vendor' && u.roleLabel === 'Vendor')).toBe(true);
    expect(
      platformUsers.some((u) => u.role === 'delivery' && u.roleLabel === 'Delivery Partner')
    ).toBe(true);
    expect(
      platformUsers.some((u) => u.role === 'building-admin' && u.roleLabel === 'Building Admin')
    ).toBe(true);
    expect(platformUsers.some((u) => u.role === 'super-admin')).toBe(false);

    const superAdminUser = await UserModel.findOne({ primaryRole: 'SUPER_ADMIN' }).lean();
    expect(superAdminUser).toBeTruthy();

    const blockSuperAdmin = await request(app)
      .patch(`/api/v1/admin/users/${String(superAdminUser!._id)}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'blocked' });
    expect(blockSuperAdmin.status).toBe(403);

    const vendorUser = platformUsers.find((u) => u.role === 'vendor');
    expect(vendorUser).toBeDefined();

    const editVendorRes = await request(app)
      .patch(`/api/v1/admin/users/${vendorUser!.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Mahesh',
        lastName: 'Sharma',
        shopName: 'Sharma Super Grocery',
        zone: 'HAL 2nd Stage',
      });
    expect(editVendorRes.status).toBe(200);
    expect(editVendorRes.body.data.fullName).toBe('Mahesh Sharma');

    const resetVendorPassRes = await request(app)
      .patch(`/api/v1/admin/users/${vendorUser!.id}/password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newPassword: 'VendorNewPass@2026' });
    expect(resetVendorPassRes.status).toBe(200);
    expect(resetVendorPassRes.body.data.passwordUpdated).toBe(true);

    const oldVendorLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: editVendorRes.body.data.phone as string,
      password: 'ApnaBazaar@2026',
    });
    expect(oldVendorLogin.status).toBe(401);

    const newVendorLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: editVendorRes.body.data.phone as string,
      password: 'VendorNewPass@2026',
    });
    expect(newVendorLogin.status).toBe(200);
    expect(newVendorLogin.body.data.role).toBe('vendor');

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

  it('completes customer email-OTP signup verification, password confirmation, and optional vs labeled address storage', async () => {
    const otpRequestRes = await request(app).post('/api/v1/auth/register/otp/request').send({
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      firstName: 'Priya',
    });
    expect(otpRequestRes.status).toBe(200);
    expect(otpRequestRes.body.data.phoneVerificationRequired).toBe(false);
    expect(otpRequestRes.body.data.whatsappDispatched).toBe(false);
    expect(typeof otpRequestRes.body.data.emailDispatched).toBe('boolean');
    const { phoneOtp, emailOtp } = otpRequestRes.body.data.devOtpHints as {
      phoneOtp?: string;
      emailOtp: string;
    };
    expect(phoneOtp).toBeUndefined();
    expect(emailOtp).toHaveLength(6);

    const wrongOtpRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      emailOtp: '000000',
    });
    expect(wrongOtpRes.status).toBe(401);

    const verifiedRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845990011',
      email: 'priya.nair@apnabazaar.local',
      emailOtp,
    });
    expect(verifiedRes.status).toBe(200);
    expect(verifiedRes.body.data.phoneVerified).toBe(false);
    expect(verifiedRes.body.data.emailVerified).toBe(true);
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

  it('completes vendor email-OTP signup with shop name, structured address, map link, and optional shop image', async () => {
    const otpRequestRes = await request(app).post('/api/v1/auth/register/otp/request').send({
      phone: '9845778899',
      email: 'kiran.mart@apnabazaar.local',
      firstName: 'Kiran',
    });
    expect(otpRequestRes.status).toBe(200);
    const { emailOtp } = otpRequestRes.body.data.devOtpHints as {
      emailOtp: string;
    };

    const verifiedRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845778899',
      email: 'kiran.mart@apnabazaar.local',
      emailOtp,
    });
    expect(verifiedRes.status).toBe(200);
    const verificationToken = verifiedRes.body.data.registrationVerificationToken as string;

    const samplePngDataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const vendorRegRes = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Kiran',
      lastName: 'Desai',
      shopName: 'Kiran Fresh Mart',
      phone: '9845778899',
      email: 'kiran.mart@apnabazaar.local',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'vendor',
      registrationVerificationToken: verificationToken,
      address: {
        label: 'Shop',
        flatNumber: 'Shop 7, Ground Floor',
        buildingName: 'Lakshmi Arcade',
        street: '12th Main Road',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560038',
      },
      mapLink: 'https://www.google.com/maps/search/?api=1&query=12.9784,77.6408',
      shopImage: samplePngDataUri,
    });

    expect(vendorRegRes.status).toBe(201);
    expect(vendorRegRes.body.data.role).toBe('vendor');
    expect(vendorRegRes.body.data.approvalStatus).toBe('PENDING');
    expect(vendorRegRes.body.data.fullName).toBe('Kiran Desai');
    expect(vendorRegRes.body.data.buildingName).toContain('Lakshmi Arcade');

    const vendorToken = vendorRegRes.body.data.token as string;
    const blockedVendorDash = await request(app)
      .get('/api/v1/vendors/dashboard')
      .set('Authorization', `Bearer ${vendorToken}`);
    expect(blockedVendorDash.status).toBe(403);

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      phone: '8041200100',
      password: 'ApnaBazaar@2026',
    });
    expect(adminLogin.status).toBe(200);
    const adminOverview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminLogin.body.data.token as string}`);
    expect(adminOverview.status).toBe(200);
    const kiranApp = (adminOverview.body.data.vendorApplications as Array<{
      shopName: string;
      ownerEmail?: string;
      emailVerified?: boolean;
      pinCode?: string;
      mapLink?: string;
      coverUrl?: string;
    }>).find((appEntry) => appEntry.shopName === 'Kiran Fresh Mart');
    expect(kiranApp).toBeDefined();
    expect(kiranApp!.ownerEmail).toBe('kiran.mart@apnabazaar.local');
    expect(kiranApp!.emailVerified).toBe(true);
    expect(kiranApp!.pinCode).toBe('560038');
    expect(kiranApp!.mapLink).toContain('12.9784,77.6408');
    expect(kiranApp!.coverUrl).toBe(samplePngDataUri);
  });

  it('completes delivery partner DigiLocker Aadhaar KYC then email OTP signup', async () => {
    const initiateRes = await request(app).post('/api/v1/auth/digilocker/initiate').send({
      applicantName: 'Rohan Sharma',
    });
    expect(initiateRes.status).toBe(200);
    expect(initiateRes.body.data.mode).toBe('dev-sandbox');
    const sessionId = initiateRes.body.data.sessionId as string;

    const badAadhaarRes = await request(app).post('/api/v1/auth/digilocker/sandbox-verify').send({
      sessionId,
      aadhaarNumber: '012345678901',
      otp: '123456',
    });
    expect(badAadhaarRes.status).toBe(400);

    const verifiedDigiRes = await request(app)
      .post('/api/v1/auth/digilocker/sandbox-verify')
      .send({
        sessionId,
        aadhaarNumber: '234567890123',
        otp: '123456',
      });
    expect(verifiedDigiRes.status).toBe(200);
    expect(verifiedDigiRes.body.data.maskedAadhaar).toBe('XXXX-XXXX-0123');
    const digiToken = verifiedDigiRes.body.data.digiLockerVerificationToken as string;

    const otpReqRes = await request(app).post('/api/v1/auth/register/otp/request').send({
      phone: '9845667788',
      email: 'rohan.rider@apnabazaar.local',
      firstName: 'Rohan',
    });
    expect(otpReqRes.status).toBe(200);
    const { emailOtp } = otpReqRes.body.data.devOtpHints as {
      emailOtp: string;
    };

    const otpVerifyRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845667788',
      email: 'rohan.rider@apnabazaar.local',
      emailOtp,
    });
    expect(otpVerifyRes.status).toBe(200);
    const regOtpToken = otpVerifyRes.body.data.registrationVerificationToken as string;

    // Reject motorized delivery vehicle without registration number
    const missingVehicleReg = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Rohan',
      lastName: 'Sharma',
      phone: '9845667788',
      email: 'rohan.rider@apnabazaar.local',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'delivery',
      vehicleType: 'Two-Wheeler',
      digiLockerVerificationToken: digiToken,
      registrationVerificationToken: regOtpToken,
    });
    expect(missingVehicleReg.status).toBe(400);

    const riderRegRes = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Rohan',
      lastName: 'Sharma',
      phone: '9845667788',
      email: 'rohan.rider@apnabazaar.local',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'delivery',
      vehicleType: 'Electric Scooter',
      vehicleNumber: 'ka-03-ev-5521',
      zone: 'Domlur Hub',
      digiLockerVerificationToken: digiToken,
      registrationVerificationToken: regOtpToken,
    });
    expect(riderRegRes.status).toBe(201);
    expect(riderRegRes.body.data.role).toBe('delivery');
    expect(riderRegRes.body.data.approvalStatus).toBe('PENDING');
    expect(riderRegRes.body.data.fullName).toBe('Rohan Sharma');
    expect(riderRegRes.body.data.vehicleType).toBe('Electric Scooter');
    expect(riderRegRes.body.data.vehicleNumber).toBe('KA-03-EV-5521');
    expect(riderRegRes.body.data.zone).toBe('Domlur Hub');

    const riderToken = riderRegRes.body.data.token as string;
    const blockedRiderWorkspace = await request(app)
      .get('/api/v1/delivery/workspace')
      .set('Authorization', `Bearer ${riderToken}`);
    expect(blockedRiderWorkspace.status).toBe(403);

    const blockedDutyToggle = await request(app)
      .patch('/api/v1/delivery/duty-status')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ isOnline: true });
    expect(blockedDutyToggle.status).toBe(403);

    const adminLoginRes = await request(app).post('/api/v1/auth/login').send({
      phone: '8041200100',
      password: 'ApnaBazaar@2026',
    });
    expect(adminLoginRes.status).toBe(200);
    const adminToken = adminLoginRes.body.data.token as string;

    const riderRecord = await DeliveryPartnerModel.findById(
      (await DeliveryPartnerModel.findOne({ userId: riderRegRes.body.data.id }).lean())?._id
    ).lean();
    expect(riderRecord).toBeTruthy();

    const approveRiderRes = await request(app)
      .patch(`/api/v1/admin/delivery-partners/${String(riderRecord!._id)}/verification`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ decision: 'APPROVED' });
    expect(approveRiderRes.status).toBe(200);

    const refreshedSessionRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${riderToken}`);
    expect(refreshedSessionRes.status).toBe(200);
    expect(refreshedSessionRes.body.data.approvalStatus).toBe('APPROVED');

    const allowedRiderWorkspace = await request(app)
      .get('/api/v1/delivery/workspace')
      .set('Authorization', `Bearer ${riderToken}`);
    expect(allowedRiderWorkspace.status).toBe(200);
  });

  it('completes building admin email-OTP signup with society details, GPS/PIN address, optional scale/photo, and manual approval pending state', async () => {
    const otpReqRes = await request(app).post('/api/v1/auth/register/otp/request').send({
      phone: '9845889900',
      email: 'anita.rao@apnabazaar.local',
      firstName: 'Anita',
    });
    expect(otpReqRes.status).toBe(200);
    const { emailOtp } = otpReqRes.body.data.devOtpHints as {
      emailOtp: string;
    };

    const otpVerifyRes = await request(app).post('/api/v1/auth/register/otp/verify').send({
      phone: '9845889900',
      email: 'anita.rao@apnabazaar.local',
      emailOtp,
    });
    expect(otpVerifyRes.status).toBe(200);
    const regOtpToken = otpVerifyRes.body.data.registrationVerificationToken as string;

    const sampleBuildingPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const adminRegRes = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Anita',
      lastName: 'Rao',
      designation: 'Society Secretary',
      phone: '9845889900',
      email: 'anita.rao@apnabazaar.local',
      password: 'Password123!',
      confirmPassword: 'Password123!',
      role: 'building-admin',
      registrationVerificationToken: regOtpToken,
      buildingName: 'Emerald Towers',
      societyFullName: 'Emerald Towers Owners Welfare Society',
      address: {
        label: 'Society',
        street: '100 Feet Road',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560038',
      },
      totalFloors: 12,
      totalFlats: 96,
      buildingImage: sampleBuildingPng,
    });

    expect(adminRegRes.status).toBe(201);
    expect(adminRegRes.body.data.role).toBe('building-admin');
    expect(adminRegRes.body.data.buildingName).toBe('Emerald Towers Owners Welfare Society');

    const adminToken = adminRegRes.body.data.token as string;
    const dashboardRes = await request(app)
      .get('/api/v1/buildings/me/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashboardRes.status).toBe(200);
    expect(dashboardRes.body.data.approvalStatus).toBe('PENDING');
    expect(dashboardRes.body.data.totalFlatsCount).toBe(96);
    expect(dashboardRes.body.data.declaredFloorsCount).toBe(12);
    expect(dashboardRes.body.data.imageUrl).toBe(sampleBuildingPng);
  });

  it('allows every role (customer, vendor, delivery, building-admin, super-admin) to update their own profile cleanly and blocks duplicate phones', async () => {
    const adminReg = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Kavita',
      lastName: 'Menon',
      designation: 'Treasurer',
      phone: '9845661100',
      email: 'kavita.menon@apnabazaar.local',
      password: 'Password123!',
      role: 'building-admin',
      buildingName: 'Palm Grove',
      societyFullName: 'Palm Grove Association',
    });
    expect(adminReg.status).toBe(201);
    const buildingAdminToken = adminReg.body.data.token as string;

    const customerReg = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Amit',
      lastName: 'Patel',
      phone: '9845661101',
      email: 'amit.patel@apnabazaar.local',
      password: 'Password123!',
      role: 'customer',
      buildingName: 'Palm Grove',
      flatNumber: 'B-201',
    });
    expect(customerReg.status).toBe(201);
    const customerToken = customerReg.body.data.token as string;

    const vendorReg = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Suresh',
      lastName: 'Gupta',
      shopName: 'Gupta Provisions',
      phone: '9845661102',
      email: 'suresh.gupta@apnabazaar.local',
      password: 'Password123!',
      role: 'vendor',
      address: {
        label: 'Shop',
        street: '100 Feet Road',
        area: 'Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        pinCode: '560038',
      },
    });
    expect(vendorReg.status).toBe(201);
    const vendorToken = vendorReg.body.data.token as string;

    const deliveryReg = await request(app).post('/api/v1/auth/register').send({
      firstName: 'Manoj',
      lastName: 'Yadav',
      phone: '9845661103',
      email: 'manoj.yadav@apnabazaar.local',
      password: 'Password123!',
      role: 'delivery',
    });
    expect(deliveryReg.status).toBe(201);
    const deliveryToken = deliveryReg.body.data.token as string;

    const superAdminHash = await bcrypt.hash('Password123!', 10);
    const superAdminUser = await UserModel.create({
      phone: '+91 98456 61109',
      email: 'root.ops@apnabazaar.local',
      passwordHash: superAdminHash,
      primaryRole: 'SUPER_ADMIN',
      accountStatus: 'ACTIVE',
    });
    expect(superAdminUser).toBeTruthy();

    // Conflict check: Customer cannot steal Vendor phone number
    const conflictRes = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ phone: '9845661102' });
    expect(conflictRes.status).toBe(409);

    // 1) Customer self-profile edit including profile picture upload & clear
    const sampleAvatarDataUri =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const updatedCustomer = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        firstName: 'Amitabh',
        lastName: 'Patel',
        phone: '9845662201',
        email: 'amitabh.updated@apnabazaar.local',
        zone: 'Koramangala',
        avatarUrl: sampleAvatarDataUri,
      });
    expect(updatedCustomer.status).toBe(200);
    expect(updatedCustomer.body.data.fullName).toBe('Amitabh Patel');
    expect(updatedCustomer.body.data.phone).toBe('+919845662201');
    expect(updatedCustomer.body.data.email).toBe('amitabh.updated@apnabazaar.local');
    expect(updatedCustomer.body.data.zone).toBe('Koramangala');
    expect(updatedCustomer.body.data.avatarUrl).toBe(sampleAvatarDataUri);

    const clearedAvatarRes = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ avatarUrl: '' });
    expect(clearedAvatarRes.status).toBe(200);
    expect(clearedAvatarRes.body.data.avatarUrl).toBeUndefined();

    // 2) Vendor self-profile edit (name + shop name + area)
    const updatedVendor = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({
        firstName: 'Suresh',
        lastName: 'K. Gupta',
        shopName: 'Gupta Super Bazaar',
        zone: 'HAL 2nd Stage',
      });
    expect(updatedVendor.status).toBe(200);
    expect(updatedVendor.body.data.fullName).toBe('Suresh K. Gupta');
    expect(updatedVendor.body.data.shopName).toBe('Gupta Super Bazaar');
    expect(updatedVendor.body.data.zone).toBe('HAL 2nd Stage');

    // 3) Delivery Partner self-profile edit (vehicle + zone)
    const updatedDelivery = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${deliveryToken}`)
      .send({
        firstName: 'Manoj',
        lastName: 'Kumar',
        zone: 'Domlur',
        vehicleType: 'Electric Scooter',
        vehicleNumber: 'KA-03-EV-8812',
      });
    expect(updatedDelivery.status).toBe(200);
    expect(updatedDelivery.body.data.fullName).toBe('Manoj Kumar');
    expect(updatedDelivery.body.data.zone).toBe('Domlur');
    expect(updatedDelivery.body.data.vehicleType).toBe('Electric Scooter');
    expect(updatedDelivery.body.data.vehicleNumber).toBe('KA-03-EV-8812');

    // 4) Building Admin self-profile edit (designation + email)
    const updatedBuildingAdmin = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${buildingAdminToken}`)
      .send({
        firstName: 'Kavita',
        lastName: 'R. Menon',
        designation: 'President',
        email: 'kavita.president@apnabazaar.local',
      });
    expect(updatedBuildingAdmin.status).toBe(200);
    expect(updatedBuildingAdmin.body.data.fullName).toBe('Kavita R. Menon');
    expect(updatedBuildingAdmin.body.data.designation).toBe('President');
    expect(updatedBuildingAdmin.body.data.email).toBe('kavita.president@apnabazaar.local');

    // Verify /auth/me persists updates cleanly
    const verifyMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${updatedDelivery.body.data.token as string}`);
    expect(verifyMe.status).toBe(200);
    expect(verifyMe.body.data.fullName).toBe('Manoj Kumar');
    expect(verifyMe.body.data.vehicleNumber).toBe('KA-03-EV-8812');

    // 5) Super Admin self-profile edit via login
    const superLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'root.ops@apnabazaar.local',
      password: 'Password123!',
    });
    expect(superLogin.status).toBe(200);
    const updatedSuperAdmin = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', `Bearer ${superLogin.body.data.token as string}`)
      .send({
        firstName: 'Platform',
        lastName: 'Director',
        email: 'director@apnabazaar.local',
      });
    expect(updatedSuperAdmin.status).toBe(200);
    expect(updatedSuperAdmin.body.data.role).toBe('super-admin');
    expect(updatedSuperAdmin.body.data.fullName).toBe('Platform Director');
    expect(updatedSuperAdmin.body.data.email).toBe('director@apnabazaar.local');
  });
});
