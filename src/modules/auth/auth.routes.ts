import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate, getPrincipal } from '@/middleware/authMiddleware';
import { authRateLimiter } from '@/middleware/rateLimitMiddleware';
import { validateBody } from '@/middleware/validateMiddleware';
import { authService } from '@/modules/auth/auth.service';
import type { AuthenticatedRequest } from '@/types/api';
import { sendCreated, sendSuccess } from '@/utils/apiResponse';
import { asyncHandler } from '@/utils/asyncHandler';

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(10).max(16),
  email: z.string().email().optional(),
  password: z.string().min(6).max(128).default('ApnaBazaar@2026'),
  role: z.enum(['customer', 'vendor', 'delivery', 'building-admin']).default('customer'),
  buildingName: z.string().trim().max(160).optional(),
  flatNumber: z.string().trim().max(40).optional(),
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
