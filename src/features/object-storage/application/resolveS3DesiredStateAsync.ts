import type {
  InfraExecutionContext,
  InfraObjectStorageSpec,
  InfraOwnedResource,
  InfraResult,
} from '@ankhorage/contracts/infra';

import type { AwsS3ExecutionContext, S3BucketControlPlane } from '../../../types/s3.js';

export interface S3DesiredState {
  readonly execution: AwsS3ExecutionContext;
  readonly bucket: string;
  readonly exists: boolean;
  readonly resource: InfraOwnedResource;
}

/*** Resolve selected S3 config, execution credentials, remote state and Infra ownership. */
export async function resolveS3DesiredStateAsync(
  cloud: S3BucketControlPlane,
  context: InfraExecutionContext,
): Promise<InfraResult<S3DesiredState>> {
  const selection = context.desired.objectStorage;
  if (selection?.provider !== 's3') return invalidSelection();
  const execution = await resolveExecutionAsync(context, selection);
  if (!execution.ok) return execution;
  const exists = await cloud.bucketExistsAsync(execution.value, selection.bucket, context.signal);
  if (!exists.ok) return exists;
  const resource = createBucketResource(context, selection.bucket);
  if (exists.value && !wasPreviouslyOwned(context, resource.identity.resourceId))
    return unownedCollision(resource);
  if (exists.value) {
    const ownership = await cloud.bucketOwnershipMatchesAsync(
      execution.value,
      selection.bucket,
      resource.identity,
      context.signal,
    );
    if (!ownership.ok) return ownership;
    if (!ownership.value) return unownedCollision(resource);
  }
  return {
    ok: true,
    value: { execution: execution.value, bucket: selection.bucket, exists: exists.value, resource },
    diagnostics: [],
  };
}

/*** Resolve the explicit S3 credential reference through the trusted Infra execution port. */
async function resolveExecutionAsync(
  context: InfraExecutionContext,
  selection: Extract<InfraObjectStorageSpec, { readonly provider: 's3' }>,
): Promise<InfraResult<AwsS3ExecutionContext>> {
  const credentials = await context.credentials.resolveAsync(selection.credentials);
  if (!credentials.ok) return credentials;
  const {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_SESSION_TOKEN: sessionToken,
  } = credentials.value;
  if (!accessKeyId || !secretAccessKey) return missingCredentials();
  if (!selection.bucket || !isBucketName(selection.bucket)) return invalidBucket(selection.bucket);
  if (!selection.region) return missingRegion();
  return {
    ok: true,
    value: { region: selection.region, accessKeyId, secretAccessKey, sessionToken },
    diagnostics: [],
  };
}

/*** Validate the portable AWS S3 bucket-name constraints before provider calls. */
function isBucketName(value: string): boolean {
  return (
    /^(?=.{3,63}$)(?!\d+\.\d+\.\d+\.\d+$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/u.test(value) &&
    !value.includes('..')
  );
}

/*** Create stable persistent ownership for the selected S3 bucket. */
function createBucketResource(context: InfraExecutionContext, bucket: string): InfraOwnedResource {
  return {
    identity: {
      projectId: context.projectId,
      environment: context.environment,
      adapter: 's3',
      resourceId: `bucket/${bucket}`,
    },
    externalId: bucket,
    persistent: true,
    retention: 'retain',
    dependsOn: [],
  };
}

/*** Check whether the previous ledger proves ownership of the selected S3 resource. */
function wasPreviouslyOwned(context: InfraExecutionContext, resourceId: string): boolean {
  return (
    context.previous?.resources.some(
      ({ identity }) =>
        identity.projectId === context.projectId &&
        identity.environment === context.environment &&
        identity.adapter === 's3' &&
        identity.resourceId === resourceId,
    ) === true
  );
}

/*** Reject an invocation that does not select the canonical S3 object-storage provider. */
function invalidSelection(): InfraResult<never> {
  return failure(
    's3-selection-invalid',
    'S3 lifecycle requires the canonical S3 object-storage selection.',
  );
}

/*** Reject a missing or malformed S3 bucket name. */
function invalidBucket(bucket: string): InfraResult<never> {
  return failure('s3-bucket-name-invalid', `S3 bucket "${bucket}" is invalid.`);
}

/*** Reject a missing S3 region before making an AWS SDK call. */
function missingRegion(): InfraResult<never> {
  return failure('s3-region-missing', 'S3 lifecycle requires an explicit AWS region.');
}

/*** Reject credential bundles that cannot authenticate an AWS S3 client. */
function missingCredentials(): InfraResult<never> {
  return failure(
    's3-credentials-invalid',
    'AWS S3 credentials require AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.',
  );
}

/*** Reject existing S3 buckets unless the previous ledger proves Infra ownership. */
function unownedCollision(resource: InfraOwnedResource): InfraResult<never> {
  return {
    ok: false,
    diagnostics: [
      {
        severity: 'error',
        code: 's3-bucket-unowned',
        message: `S3 bucket "${resource.externalId}" already exists without matching Infra ownership.`,
        owner: resource.identity,
      },
    ],
  };
}

/*** Build a typed failure result without exposing resolved provider credentials. */
function failure(code: string, message: string): InfraResult<never> {
  return { ok: false, diagnostics: [{ severity: 'error', code, message }] };
}
