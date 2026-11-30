import type { InfraResult } from '@ankhorage/contracts/infra';

/** AWS credentials resolved once at the trusted Infra execution boundary. */
export interface AwsS3ExecutionContext {
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

export interface S3BucketControlPlane {
  bucketExistsAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    signal?: AbortSignal,
  ): Promise<InfraResult<boolean>>;
  createBucketAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    signal?: AbortSignal,
  ): Promise<InfraResult<null>>;
  deleteBucketAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    signal?: AbortSignal,
  ): Promise<InfraResult<null>>;
}

export interface S3AdapterOptions {
  readonly cloud?: S3BucketControlPlane;
}
