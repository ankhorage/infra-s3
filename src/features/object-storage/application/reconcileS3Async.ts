import type {
  InfraExecutionContext,
  InfraOutput,
  InfraReconcileResult,
  InfraResult,
} from '@ankhorage/contracts/infra';

import type { S3BucketControlPlane } from '../../../types/s3.js';
import { resolveS3DesiredStateAsync } from './resolveS3DesiredStateAsync.js';

/*** Idempotently create the selected S3 bucket and return public connection metadata. */
export async function reconcileS3Async(
  cloud: S3BucketControlPlane,
  context: InfraExecutionContext,
): Promise<InfraResult<InfraReconcileResult>> {
  const desired = await resolveS3DesiredStateAsync(cloud, context);
  if (!desired.ok) return desired;
  if (!desired.value.exists) {
    const created = await cloud.createBucketAsync(
      desired.value.execution,
      desired.value.bucket,
      desired.value.resource.identity,
      context.signal,
    );
    if (!created.ok) return created;
  }
  return {
    ok: true,
    value: {
      resources: [desired.value.resource],
      outputs: bucketOutputs(
        desired.value.resource.identity,
        desired.value.bucket,
        desired.value.execution.region,
      ),
    },
    diagnostics: [],
  };
}

/*** Describe non-secret S3 connection outputs for the selected bucket. */
function bucketOutputs(
  owner: InfraOutput['owner'],
  bucket: string,
  region: string,
): readonly InfraOutput[] {
  return [
    { owner, name: 'bucket', visibility: 'public', value: bucket },
    { owner, name: 'region', visibility: 'public', value: region },
  ];
}
