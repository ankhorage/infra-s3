import type { InfraOwnedResource, InfraResult } from '@ankhorage/contracts/infra';
import {
  BucketLocationConstraint,
  CreateBucketCommand,
  DeleteBucketCommand,
  GetBucketTaggingCommand,
  HeadBucketCommand,
  PutBucketTaggingCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import type { AwsS3ExecutionContext, S3BucketControlPlane } from '../../../../types/s3.js';

/*** Create the AWS SDK control-plane adapter for S3 bucket lifecycle operations. */
export function createAwsS3ControlPlane(): S3BucketControlPlane {
  return new AwsS3ControlPlane();
}

class AwsS3ControlPlane implements S3BucketControlPlane {
  /*** Determine whether a selected bucket exists without mutating AWS state. */
  async bucketExistsAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    signal?: AbortSignal,
  ): Promise<InfraResult<boolean>> {
    try {
      await client(execution).send(new HeadBucketCommand({ Bucket: bucket }), {
        abortSignal: signal,
      });
      return success(true);
    } catch (error) {
      return isMissingBucket(error) ? success(false) : failure('s3-bucket-inspection-failed');
    }
  }

  /*** Create the selected bucket in its explicitly configured AWS region. */
  async createBucketAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    identity: InfraOwnedResource['identity'],
    signal?: AbortSignal,
  ): Promise<InfraResult<null>> {
    try {
      const request = createRequest(execution.region, bucket);
      if (!request.ok) return request;
      await client(execution).send(new CreateBucketCommand(request.value), {
        abortSignal: signal,
      });
      await client(execution).send(
        new PutBucketTaggingCommand({
          Bucket: bucket,
          Tagging: { TagSet: ownershipTags(identity) },
        }),
        { abortSignal: signal },
      );
      return success(null);
    } catch {
      return failure('s3-bucket-create-failed');
    }
  }

  /*** Verify the provider marker exactly matches the Infra resource before ownership is trusted. */
  async bucketOwnershipMatchesAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    identity: InfraOwnedResource['identity'],
    signal?: AbortSignal,
  ): Promise<InfraResult<boolean>> {
    try {
      const result = await client(execution).send(new GetBucketTaggingCommand({ Bucket: bucket }), {
        abortSignal: signal,
      });
      return success(
        ownershipTags(identity).every(({ Key, Value }) =>
          result.TagSet?.some((tag) => tag.Key === Key && tag.Value === Value),
        ),
      );
    } catch (error) {
      return isMissingOwnershipMarker(error)
        ? success(false)
        : failure('s3-bucket-ownership-inspection-failed');
    }
  }

  /*** Delete one bucket only after Infra has verified its ownership and confirmation. */
  async deleteBucketAsync(
    execution: AwsS3ExecutionContext,
    bucket: string,
    signal?: AbortSignal,
  ): Promise<InfraResult<null>> {
    try {
      await client(execution).send(new DeleteBucketCommand({ Bucket: bucket }), {
        abortSignal: signal,
      });
      return success(null);
    } catch {
      return failure('s3-bucket-destroy-failed');
    }
  }
}

/*** Construct one S3 client using only credentials resolved by Infra. */
function client(execution: AwsS3ExecutionContext): S3Client {
  return new S3Client({
    region: execution.region,
    credentials: {
      accessKeyId: execution.accessKeyId,
      secretAccessKey: execution.secretAccessKey,
      sessionToken: execution.sessionToken,
    },
  });
}

/*** Build the AWS-compatible create request for the selected S3 region. */
function createRequest(
  region: string,
  bucket: string,
): InfraResult<ConstructorParameters<typeof CreateBucketCommand>[0]> {
  if (region === 'us-east-1') return success({ Bucket: bucket });
  const locationConstraint = Object.values(BucketLocationConstraint).find(
    (value): value is BucketLocationConstraint => value === region,
  );
  return locationConstraint === undefined
    ? failure('s3-region-unsupported')
    : success({
        Bucket: bucket,
        CreateBucketConfiguration: { LocationConstraint: locationConstraint },
      });
}

/*** Identify AWS's stable not-found response without serializing provider details. */
function isMissingBucket(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    '$metadata' in error &&
    typeof error.$metadata === 'object' &&
    error.$metadata !== null &&
    'httpStatusCode' in error.$metadata &&
    error.$metadata.httpStatusCode === 404
  );
}

/*** Recognize AWS's empty-tag-set response as an absent ownership marker. */
function isMissingOwnershipMarker(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'NoSuchTagSet'
  );
}

/*** Bind each bucket to the exact Infra ownership identity in provider-side metadata. */
function ownershipTags(identity: InfraOwnedResource['identity']) {
  return [
    { Key: 'ankhorage:infra:project-id', Value: identity.projectId },
    { Key: 'ankhorage:infra:environment', Value: identity.environment },
    { Key: 'ankhorage:infra:adapter', Value: identity.adapter },
    { Key: 'ankhorage:infra:resource-id', Value: identity.resourceId },
  ];
}

/*** Return a successful provider operation result. */
function success<T>(value: T): InfraResult<T> {
  return { ok: true, value, diagnostics: [] };
}

/*** Return a stable redacted diagnostic for an AWS SDK failure. */
function failure(code: string): InfraResult<never> {
  return {
    ok: false,
    diagnostics: [{ severity: 'error', code, message: 'AWS S3 API operation failed.' }],
  };
}
