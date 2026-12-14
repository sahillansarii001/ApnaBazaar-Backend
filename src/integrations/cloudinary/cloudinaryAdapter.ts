import crypto from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { env, integrationFlags } from '@/config/env';

if (integrationFlags.cloudinaryConfigured) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export interface UploadedMediaResult {
  assetKey: string;
  publicUrl?: string;
  isPrivate: boolean;
  provider: 'cloudinary' | 'local-ref';
}

export async function uploadAssetBuffer(params: {
  buffer: Buffer;
  folder: string;
  isPrivate: boolean;
  originalFilename: string;
}): Promise<UploadedMediaResult> {
  if (integrationFlags.cloudinaryConfigured && env.NODE_ENV !== 'test') {
    const uploadResult = await new Promise<{
      public_id: string;
      secure_url: string;
    }>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: `apnabazaar/${params.folder}`,
          type: params.isPrivate ? 'authenticated' : 'upload',
          resource_type: 'auto',
        },
        (error, result) => {
          if (error || !result) {
            reject(error ?? new Error('Cloudinary upload failed'));
            return;
          }
          resolve({
            public_id: result.public_id,
            secure_url: result.secure_url,
          });
        }
      );
      uploadStream.end(params.buffer);
    });

    return {
      assetKey: uploadResult.public_id,
      publicUrl: params.isPrivate ? undefined : uploadResult.secure_url,
      isPrivate: params.isPrivate,
      provider: 'cloudinary',
    };
  }

  const sanitizedName = params.originalFilename
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .toLowerCase();
  const digest = crypto.randomBytes(6).toString('hex');
  const assetKey = `${params.folder}/${digest}-${sanitizedName}`;

  return {
    assetKey,
    publicUrl: params.isPrivate ? undefined : `${env.API_BASE_URL}/api/v1/media/public/${assetKey}`,
    isPrivate: params.isPrivate,
    provider: 'local-ref',
  };
}

export function buildSignedPrivateAssetUrl(assetKey: string): string {
  if (integrationFlags.cloudinaryConfigured && env.NODE_ENV !== 'test') {
    const expiresAt = Math.floor(Date.now() / 1000) + 300;
    return cloudinary.utils.private_download_url(assetKey, '', {
      expires_at: expiresAt,
      type: 'authenticated',
    });
  }

  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  const sig = crypto
    .createHmac('sha256', env.QR_SIGNING_SECRET)
    .update(`${assetKey}:${expiresAt}`)
    .digest('hex')
    .slice(0, 24);

  return `${env.API_BASE_URL}/api/v1/uploads/private-preview?key=${encodeURIComponent(assetKey)}&exp=${expiresAt}&sig=${sig}`;
}
