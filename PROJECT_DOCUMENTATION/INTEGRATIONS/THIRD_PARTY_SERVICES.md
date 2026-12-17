# Integration Reference – Third-Party Services Architecture

## 1. Cloudinary Integration (`src/integrations/cloudinary/cloudinaryAdapter.ts`)
- **Purpose**: Upload and serve storefront photos, building photos, and document images.
- **Middleware**: Multer memory storage adapter parsing multipart file uploads (`POST /api/v1/uploads`).

## 2. DigiLocker Integration (`src/integrations/digilocker/digilockerAdapter.ts`)
- **Purpose**: Automated Aadhaar eKYC identity verification for delivery partners during onboarding.

## 3. Google Maps Integration (`src/integrations/maps/googleMapsAdapter.ts`)
- **Purpose**: Geocoding, reverse geocoding, distance matrix calculation, static map generation, and shop location validation.

## 4. Razorpay Integration (`src/integrations/razorpay/razorpayAdapter.ts`)
- **Purpose**: Payment intent creation, UPI/Card payment verification, webhook signatures, and automated refunds.
