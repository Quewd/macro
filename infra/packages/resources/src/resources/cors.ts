import { stack } from '../../../shared';

const PROD_LOCAL_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  'http://localhost:3003',
  'http://localhost:3004',
  'http://localhost:3005',
  'http://localhost:3006',
  'http://localhost:3007',
  'http://localhost:3008',
  'http://localhost:3009',
  'https://localhost:3000',
  'https://localhost:3001',
  'https://localhost:3002',
  'https://localhost:3003',
  'https://localhost:3004',
  'https://localhost:3005',
  'https://localhost:3006',
  'https://localhost:3007',
  'https://localhost:3008',
  'https://localhost:3009',
];

// Browsers upload straight to presigned S3 URLs, so a local frontend on any
// port needs CORS against non-prod buckets.
const NON_PROD_LOCAL_ORIGINS = ['http://localhost:*', 'https://localhost:*'];

const SHARED_ORIGINS = [
  'http://host.local:3000',
  'https://app-dev.quewd.com',
  'https://app-staging.quewd.com',
  'https://app-prod.quewd.com',
  'https://app.quewd.com',
  'https://dev.quewd.com',
  'https://chat-dev.quewd.com',
  'https://chat.quewd.com',
  'https://staging.quewd.com',
  'https://prod.quewd.com',
  'https://www.quewd.com',
  'https://quewd.com',
  'https://website-dev.quewd.com',
  'https://website-staging.quewd.com',
  'https://website-prod.quewd.com',
  'https://apollo-testing.quewd.com',
  // S3 CORS supports a single wildcard in AllowedOrigin. This lets feature
  // preview apps (for example, https://branch.preview.quewd.com) load
  // presigned S3 media such as call recordings.
  'https://*.preview.quewd.com',
  'tauri://localhost',
];

/** Browser origins allowed by S3 bucket CORS rules on the current Pulumi stack. */
export const ALLOWED_ORIGINS = [
  ...(stack === 'prod' ? PROD_LOCAL_ORIGINS : NON_PROD_LOCAL_ORIGINS),
  ...SHARED_ORIGINS,
];
