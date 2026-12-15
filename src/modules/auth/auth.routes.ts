import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  completeDigiLockerOAuthCallback,
  completeDigiLockerSandboxVerification,
  getDigiLockerSessionStatus,
  initiateDigiLockerVerification,
} from '@/integrations/digilocker/digilockerAdapter';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { authRateLimiter } from '@/middleware/rateLimitMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { authService } from '@/modules/auth/auth.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const signupAddressSchema = z.object({
  label: z.string().trim().min(1).max(40).default('Home'),
  flatNumber: z.string().trim().max(60).optional().default(''),
  buildingName: z.string().trim().max(160).optional().default(''),
  street: z.string().trim().min(2).max(200),
  area: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().max(80).optional(),
  pinCode: z.string().trim().min(5).max(10),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  deliveryInstructions: z.string().trim().max(240).optional(),
});

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1).max(60).optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: z.string().trim().min(10).max(16),
    email: z.string().trim().email().optional(),
    password: z.string().min(6).max(128).default('ApnaBazaar@2026'),
    confirmPassword: z.string().min(6).max(128).optional(),
    role: z.enum(['customer', 'vendor', 'delivery', 'building-admin']).default('customer'),
    registrationVerificationToken: z.string().min(10).optional(),
    address: signupAddressSchema.optional(),
    shopName: z.string().trim().min(2).max(160).optional(),
    mapLink: z
      .string()
      .trim()
      .max(500)
      .refine(
        (value) => !value || /^https?:\/\//i.test(value),
        'Enter a valid HTTP/HTTPS map link'
      )
      .optional(),
    shopImage: z.string().max(5_000_000).optional(),
    digiLockerVerificationToken: z.string().min(10).optional(),
    vehicleType: z.string().trim().min(2).max(60).optional(),
    vehicleNumber: z.string().trim().max(40).optional(),
    zone: z.string().trim().min(2).max(120).optional(),
    designation: z.string().trim().min(2).max(80).optional(),
    societyFullName: z.string().trim().min(2).max(200).optional(),
    totalFloors: z.coerce.number().int().min(1).max(200).optional(),
    totalFlats: z.coerce.number().int().min(1).max(5000).optional(),
    buildingImage: z.string().max(5_000_000).optional(),
    buildingName: z.string().trim().max(160).optional(),
    flatNumber: z.string().trim().max(40).optional(),
  })
  .refine(
    (data) => Boolean(data.fullName?.trim() || data.firstName?.trim()),
    { message: 'First name or full name is required', path: ['firstName'] }
  )
  .refine(
    (data) => !data.confirmPassword || data.confirmPassword === data.password,
    { message: 'Passwords do not match', path: ['confirmPassword'] }
  )
  .refine(
    (data) => {
      if (data.role !== 'delivery' || !data.vehicleType) return true;
      if (data.vehicleType.trim().toLowerCase() === 'bicycle') return true;
      return Boolean(data.vehicleNumber && data.vehicleNumber.trim().length >= 4);
    },
    {
      message: 'Vehicle registration number is required for motorized delivery vehicles',
      path: ['vehicleNumber'],
    }
  );

const signupOtpRequestSchema = z.object({
  phone: z.string().trim().min(10).max(16),
  email: z.string().trim().email(),
  firstName: z.string().trim().max(60).optional(),
});

const signupOtpVerifySchema = z.object({
  phone: z.string().trim().min(10).max(16),
  email: z.string().trim().email(),
  phoneOtp: z.string().trim().length(6).optional(),
  emailOtp: z.string().trim().length(6),
});

const digiLockerInitiateSchema = z.object({
  applicantName: z.string().trim().min(2).max(120),
});

const digiLockerSandboxVerifySchema = z.object({
  sessionId: z.string().trim().min(8),
  aadhaarNumber: z
    .string()
    .trim()
    .refine(
      (value) => /^[2-9]\d{11}$/.test(value.replace(/\D/g, '')),
      'Enter a valid 12-digit Aadhaar number'
    ),
  otp: z.string().trim().length(6),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(3).optional(),
  phone: z.string().trim().optional(),
  email: z.string().email().optional(),
  password: z.string().optional(),
  supabaseAccessToken: z.string().optional(),
  role: z
    .enum(['customer', 'vendor', 'delivery', 'super-admin', 'building-admin'])
    .optional(),
});

const otpRequestSchema = z.object({
  phone: z.string().trim().min(10),
  purpose: z.enum(['LOGIN', 'RECOVERY']).default('LOGIN'),
});

const otpVerifySchema = z.object({
  phone: z.string().trim().min(10),
  otp: z.string().trim().length(6),
  purpose: z.enum(['LOGIN', 'RECOVERY']).default('LOGIN'),
  newPassword: z.string().min(8).optional(),
  role: z
    .enum(['customer', 'vendor', 'delivery', 'super-admin', 'building-admin'])
    .optional(),
});

export const authRouter = Router();

authRouter.post(
  '/register/otp/request',
  authRateLimiter,
  validateBody(signupOtpRequestSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof signupOtpRequestSchema>;
    const result = await authService.requestSignupOtps(body);
    sendSuccess(
      res,
      result,
      result.phoneVerificationRequired
        ? 'Verification OTPs sent to phone and email'
        : 'Verification OTP sent to your email address'
    );
  })
);

authRouter.post(
  '/register/otp/verify',
  authRateLimiter,
  validateBody(signupOtpVerifySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof signupOtpVerifySchema>;
    const result = await authService.verifySignupOtps(body);
    sendSuccess(
      res,
      result,
      result.phoneVerified
        ? 'Phone and email verified successfully'
        : 'Email verified successfully'
    );
  })
);

authRouter.post(
  '/digilocker/initiate',
  authRateLimiter,
  validateBody(digiLockerInitiateSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof digiLockerInitiateSchema>;
    const result = await initiateDigiLockerVerification(body);
    sendSuccess(res, result, 'DigiLocker Aadhaar verification initiated');
  })
);

authRouter.post(
  '/digilocker/sandbox-verify',
  authRateLimiter,
  validateBody(digiLockerSandboxVerifySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof digiLockerSandboxVerifySchema>;
    const result = await completeDigiLockerSandboxVerification(body);
    sendSuccess(res, result, 'Aadhaar verified via DigiLocker sandbox');
  })
);

authRouter.get(
  '/digilocker/status/:sessionId',
  asyncHandler(async (req: Request, res: Response) => {
    const result = await getDigiLockerSessionStatus(String(req.params.sessionId));
    sendSuccess(res, result, 'DigiLocker session status fetched');
  })
);

authRouter.get(
  '/digilocker/callback',
  asyncHandler(async (req: Request, res: Response) => {
    const outcome = await completeDigiLockerOAuthCallback({
      code: typeof req.query.code === 'string' ? req.query.code : undefined,
      state: typeof req.query.state === 'string' ? req.query.state : undefined,
    });
    res
      .status(200)
      .type('html')
      .send(
        `<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;"><h2>DigiLocker Aadhaar Verified</h2><p>Masked Aadhaar: ${outcome.maskedAadhaar}</p><p>You may return to the Apna बाजार app to complete OTP verification.</p></body></html>`
      );
  })
);

authRouter.post(
  '/register',
  authRateLimiter,
  validateBody(registerSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof registerSchema>;
    const session = await authService.registerAccount(body);
    sendCreated(res, session, 'Account registered successfully');
  })
);

authRouter.post(
  '/login',
  authRateLimiter,
  validateBody(loginSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof loginSchema>;
    const session = await authService.login(body);
    sendSuccess(res, session, 'Signed in successfully');
  })
);

authRouter.post(
  '/otp/request',
  authRateLimiter,
  validateBody(otpRequestSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof otpRequestSchema>;
    const result = await authService.requestOtp(body);
    sendSuccess(res, result, 'OTP request processed');
  })
);

authRouter.post(
  '/otp/verify',
  authRateLimiter,
  validateBody(otpVerifySchema),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.body as z.infer<typeof otpVerifySchema>;
    const result = await authService.verifyOtpLoginOrReset(body);
    sendSuccess(res, result, 'OTP verified successfully');
  })
);

authRouter.post(
  '/logout',
  authenticate,
  asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, { signedOut: true }, 'Logged out successfully');
  })
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const principal = getPrincipal(req);
    const token = req.headers.authorization?.slice('Bearer '.length).trim() ?? '';
    const session = await authService.getSessionSummary(
      principal.userId,
      principal.activeRole,
      token
    );
    sendSuccess(res, session, 'Current session retrieved');
  })
);
