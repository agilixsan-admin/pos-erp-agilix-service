import Joi from 'joi';

export const configurationValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  CORS: Joi.string().default('*'),
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().default('postgres'),
  DB_PASSWORD: Joi.string().allow('').default(''),
  DB_NAME: Joi.string().default('aglix_pos'),
  DB_DEFAULT_NAME: Joi.string().default('postgres'),
  DB_AUTO_CREATE: Joi.boolean().truthy('true').falsy('false').optional(),
  DB_SSL: Joi.boolean().truthy('true').falsy('false').default(false),
  DB_LOGGING: Joi.boolean().truthy('true').falsy('false').default(false),
  JWT_SECRET: Joi.string()
    .min(32)
    .allow('')
    .when('NODE_ENV', { is: 'production', then: Joi.required() }),
  JWT_ACCESS_TOKEN_TTL: Joi.string().default('15m'),
  JWT_EXPIRES_IN: Joi.string().optional(),
  JWT_REFRESH_SECRET: Joi.string().optional().allow(''),
  JWT_REFRESH_EXPIRES_IN: Joi.string().optional(),
  CONSOLE_API_KEY: Joi.string()
    .min(1)
    .allow('')
    .when('NODE_ENV', { is: 'production', then: Joi.required() }),
  THROTTLE_TTL: Joi.number().default(60000),
  // Generated OpenAPI docs (/api/docs) are always on outside production;
  // set to true to expose them in production as well.
  SWAGGER_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  STORAGE_DRIVER: Joi.string().valid('s3', 'minio', 'local').default('s3'),
  S3_ENDPOINT: Joi.string().optional().allow(''),
  S3_REGION: Joi.string().default('us-east-1'),
  S3_ACCESS_KEY_ID: Joi.string().default('minioadmin'),
  S3_SECRET_ACCESS_KEY: Joi.string().default('minioadmin'),
  S3_BUCKET: Joi.string().default('aglix-pos'),
  S3_FORCE_PATH_STYLE: Joi.boolean()
    .truthy('true')
    .falsy('false')
    .default(true),
  S3_PUBLIC_URL: Joi.string().optional().allow(''),
  MINIO_ENDPOINT: Joi.string().optional().allow(''),
  MINIO_PORT: Joi.number().optional(),
  MINIO_USE_SSL: Joi.boolean().truthy('true').falsy('false').optional(),
  MINIO_ACCESS_KEY: Joi.string().optional().allow(''),
  MINIO_SECRET_KEY: Joi.string().optional().allow(''),
  MINIO_BUCKET: Joi.string().optional().allow(''),
  MINIO_PUBLIC_URL: Joi.string().optional().allow(''),
  QRIS_PROVIDER: Joi.string().valid('mock', 'midtrans').default('mock'),
  MIDTRANS_SERVER_KEY: Joi.string().optional().allow(''),
  MIDTRANS_CLIENT_KEY: Joi.string().optional().allow(''),
  MIDTRANS_IS_PRODUCTION: Joi.boolean()
    .truthy('true')
    .falsy('false')
    .default(false),
  OWNER_INVITATION_EXPIRES_HOURS: Joi.number().integer().min(1).optional(),
}).unknown(true);
