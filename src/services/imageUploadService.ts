import { env, integrationFlags } from '@/config/env';
import { uploadAssetBuffer } from '@/integrations/cloudinary/cloudinaryAdapter';

/**
 * Resolves either an HTTPS image URL or a base64 data URI uploaded from mobile/web.
 * Uploads data URIs to Cloudinary when configured outside test mode, and falls
 * back to returning the data URI in local dev environments without Cloudinary keys.
 */
export async function resolveOptionalUploadedImageUrl(
  rawImage: string | undefined,
  folder: 'shops' | 'buildings' | 'avatars',
  filePrefix: string
): Promise<string | undefined> {
  const trimmed = rawImage?.trim();
  if (!trimmed) return undefined;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  const dataUrlMatch = trimmed.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
  if (!dataUrlMatch) {
    return undefined;
  }

  const mimeType = dataUrlMatch[1].toLowerCase();
  const base64Payload = dataUrlMatch[2];
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(base64Payload, 'base64');

  if (integrationFlags.cloudinaryConfigured && env.NODE_ENV !== 'test') {
    const uploaded = await uploadAssetBuffer({
      buffer,
      folder,
      isPrivate: false,
      originalFilename: `${filePrefix.toLowerCase()}.${ext}`,
    });
    if (uploaded.publicUrl) {
      return uploaded.publicUrl;
    }
  }

  return trimmed;
}
