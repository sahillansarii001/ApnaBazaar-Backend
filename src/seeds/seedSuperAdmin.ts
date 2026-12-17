import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '@/config/database';
import { logger } from '@/config/logger';
import {
  AdminModel,
  UserModel,
  UserProfileModel,
  UserRoleAssignmentModel,
} from '@/models';

export async function ensureSuperAdminAccount(): Promise<void> {
  const email = 'superadmin@apnabazaar.local';
  const phone = '+918041200100';
  const rawPassword = 'ApnaBazaar@2026';
  const passwordHash = await bcrypt.hash(rawPassword, 10);

  let user = await UserModel.findOne({
    $or: [{ email: email.toLowerCase() }, { phone }],
  });

  if (!user) {
    user = await UserModel.create({
      phone,
      email: email.toLowerCase(),
      passwordHash,
      primaryRole: 'SUPER_ADMIN',
      accountStatus: 'ACTIVE',
      emailVerified: true,
      phoneVerified: true,
    });
    logger.info(`Created Super Admin User (${email})`);
  } else {
    user.phone = phone;
    user.email = email.toLowerCase();
    user.passwordHash = passwordHash;
    user.primaryRole = 'SUPER_ADMIN';
    user.accountStatus = 'ACTIVE';
    user.emailVerified = true;
    user.phoneVerified = true;
    await user.save();
    logger.info(`Updated existing Super Admin credentials for (${email})`);
  }

  await UserRoleAssignmentModel.findOneAndUpdate(
    { userId: user._id, role: 'SUPER_ADMIN' },
    { $set: { userId: user._id, role: 'SUPER_ADMIN' } },
    { upsert: true }
  );

  await UserProfileModel.findOneAndUpdate(
    { userId: user._id },
    {
      $set: {
        fullName: 'Admin',
        firstName: 'Admin',
        lastName: 'Super',
        initials: 'SA',
      },
    },
    { upsert: true }
  );

  await AdminModel.findOneAndUpdate(
    { userId: user._id },
    { $set: { department: 'Central Operations Control' } },
    { upsert: true }
  );

  logger.info(`Super Admin account active: Email: ${email} | Password: ${rawPassword}`);
}

if (require.main === module) {
  connectDatabase()
    .then(() => ensureSuperAdminAccount())
    .then(() => disconnectDatabase())
    .catch((err) => {
      logger.error({ err }, 'Failed to create Super Admin account');
      process.exit(1);
    });
}
