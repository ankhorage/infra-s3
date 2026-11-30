import type {
  InfraDestroyRequest,
  InfraExecutionContext,
  InfraOwnedResource,
  InfraReconcileResult,
  InfraResult,
} from '@ankhorage/contracts/infra';

import type { AwsS3ExecutionContext, S3BucketControlPlane } from '../../../types/s3.js';

/*** Delete only ledger-owned, explicitly confirmed S3 buckets and retain every other bucket. */
export async function destroyS3Async(
  cloud: S3BucketControlPlane,
  context: InfraExecutionContext,
  request: InfraDestroyRequest,
): Promise<InfraResult<InfraReconcileResult>> {
  if (!isConfirmed(context, request)) return unconfirmed();
  const execution = await resolveExecutionAsync(context);
  if (!execution.ok) return execution;
  const owned = (context.previous?.resources ?? []).filter(isOwnedByContext(context));
  const confirmed = new Set(
    request.persistence.policy === 'delete'
      ? request.persistence.confirmedResources.map(resourceKey)
      : [],
  );
  const deleted = owned.filter(({ identity }) => confirmed.has(resourceKey(identity)));
  const ownership = await Promise.all(
    deleted.map(async (resource) => {
      if (resource.externalId === undefined) return missingExternalId(resource);
      return cloud.bucketOwnershipMatchesAsync(
        execution.value,
        resource.externalId,
        resource.identity,
        context.signal,
      );
    }),
  );
  const invalidOwnership = ownership.find((result) => !result.ok || !result.value);
  if (invalidOwnership !== undefined)
    return invalidOwnership.ok ? ownershipMismatch() : invalidOwnership;
  for (const resource of deleted) {
    if (resource.externalId === undefined) return missingExternalId(resource);
    const result = await cloud.deleteBucketAsync(
      execution.value,
      resource.externalId,
      context.signal,
    );
    if (!result.ok) return result;
  }
  const deletedIds = new Set(deleted.map(({ identity }) => identity.resourceId));
  return {
    ok: true,
    value: {
      resources: owned.filter(({ identity }) => !deletedIds.has(identity.resourceId)),
      outputs: [],
    },
    diagnostics: [],
  };
}

/*** Reject deletion when the provider marker does not prove exact Infra ownership. */
function ownershipMismatch(): InfraResult<never> {
  return failure(
    's3-bucket-ownership-invalid',
    'S3 bucket ownership marker does not match the confirmed Infra resource.',
  );
}

/*** Resolve destruction credentials only after exact destructive confirmation is present. */
async function resolveExecutionAsync(
  context: InfraExecutionContext,
): Promise<InfraResult<AwsS3ExecutionContext>> {
  const selection = context.desired.objectStorage;
  if (selection?.provider !== 's3') return invalidSelection();
  const credentials = await context.credentials.resolveAsync(selection.credentials);
  if (!credentials.ok) return credentials;
  const {
    AWS_ACCESS_KEY_ID: accessKeyId,
    AWS_SECRET_ACCESS_KEY: secretAccessKey,
    AWS_SESSION_TOKEN: sessionToken,
  } = credentials.value;
  if (!accessKeyId || !secretAccessKey) return missingCredentials();
  return {
    ok: true,
    value: { region: selection.region, accessKeyId, secretAccessKey, sessionToken },
    diagnostics: [],
  };
}

/*** Bind owned-resource filtering to the exact project, environment and canonical S3 adapter. */
function isOwnedByContext(context: InfraExecutionContext) {
  return ({ identity }: InfraOwnedResource): boolean =>
    identity.projectId === context.projectId &&
    identity.environment === context.environment &&
    identity.adapter === 's3';
}

/*** Serialize the complete ownership identity used for destructive authorization. */
function resourceKey(identity: InfraOwnedResource['identity']): string {
  return `${identity.projectId}\u0000${identity.environment}\u0000${identity.adapter}\u0000${identity.resourceId}`;
}

/*** Verify exact project and environment confirmation before destructive work. */
function isConfirmed(context: InfraExecutionContext, request: InfraDestroyRequest): boolean {
  return (
    request.projectId === context.projectId &&
    request.environment === context.environment &&
    request.confirmation.projectId === context.projectId &&
    request.confirmation.environment === context.environment
  );
}

/*** Reject an unconfirmed destructive request. */
function unconfirmed(): InfraResult<never> {
  return failure(
    's3-destroy-unconfirmed',
    'S3 destroy requires exact project and environment confirmation.',
  );
}

/*** Reject destroy when S3 is not the selected object-storage provider. */
function invalidSelection(): InfraResult<never> {
  return failure(
    's3-selection-invalid',
    'S3 lifecycle requires the canonical S3 object-storage selection.',
  );
}

/*** Reject a control-plane credential bundle missing AWS S3 access credentials. */
function missingCredentials(): InfraResult<never> {
  return failure(
    's3-credentials-invalid',
    'AWS S3 credentials require AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.',
  );
}

/*** Reject deletion when a ledger resource lacks its external bucket identity. */
function missingExternalId(resource: InfraOwnedResource): InfraResult<never> {
  return {
    ok: false,
    diagnostics: [
      {
        severity: 'error',
        code: 's3-owned-resource-invalid',
        message: 'An owned S3 bucket is missing its external identifier.',
        owner: resource.identity,
      },
    ],
  };
}

/*** Build a typed failure result without exposing resolved provider credentials. */
function failure(code: string, message: string): InfraResult<never> {
  return { ok: false, diagnostics: [{ severity: 'error', code, message }] };
}
