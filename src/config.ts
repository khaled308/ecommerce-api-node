import dotenv from "dotenv";

dotenv.config();

export default {
  port: process.env.PORT!,
  // mysql
  mysqlHost: process.env.MYSQL_HOST!,
  mysqlUser: process.env.MYSQL_USER!,
  mysqlPassword: process.env.MYSQL_PASSWORD!,
  mysqlDatabase: process.env.MYSQL_DATABASE!,
  mysqlPort: process.env.MYSQL_PORT!,
  // cloudinary
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME!,
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY!,
  cloudinarySecret: process.env.CLOUDINARY_SECRET!,
  // jwt
  jwtSecret: process.env.JWT_SECRET!,
  // mail
  mailMailer: process.env.MAIL_MAILER!,
  mailHost: process.env.MAIL_HOST!,
  mailPort: process.env.MAIL_PORT!,
  mailUsername: process.env.MAIL_USERNAME!,
  mailPassword: process.env.MAIL_PASSWORD!,
  mailFrom: process.env.MAIL_FROM_ADDRESS!,
  mailFromName: process.env.MAIL_FROM_NAME!,
  mailEncryption: process.env.MAIL_ENCRYPTION!,
  resendApiKey: process.env.RESEND_API_KEY,
  // payments (Paymob)
  paymobApiKey: process.env.PAYMOB_API_KEY,
  paymobIntegrationId: process.env.PAYMOB_INTEGRATION_ID,
  paymobIframeId: process.env.PAYMOB_IFRAME_ID,
  paymobHmacSecret: process.env.PAYMOB_HMAC_SECRET,
  // cache
  redisUrl: process.env.REDIS_URL,
  cacheStore: process.env.CACHE_STORE,
  cacheEnabled: process.env.CACHE_ENABLED !== "false",
  cacheTtlProducts: Number(process.env.CACHE_TTL_PRODUCTS || 60),
  cacheTtlCategories: Number(process.env.CACHE_TTL_CATEGORIES || 300),
  // website url
  websiteURL: process.env.WEBSITE_URL!,
};
