/** Public AWS S3 object-storage adapter package boundary. */
export { infraAdapterDescriptor } from './constants/infra.js';
export { createAwsS3ControlPlane } from './features/object-storage/adapters/outbound/createAwsS3ControlPlane.js';
export { createInfraAdapter } from './features/object-storage/composition/createInfraAdapter.js';
export type { AwsS3ExecutionContext, S3AdapterOptions, S3BucketControlPlane } from './types/s3.js';
