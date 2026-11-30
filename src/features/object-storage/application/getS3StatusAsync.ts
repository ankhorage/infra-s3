import type {
  InfraExecutionContext,
  InfraResourceStatus,
  InfraResult,
} from '@ankhorage/contracts/infra';

import type { S3BucketControlPlane } from '../../../types/s3.js';
import { resolveS3DesiredStateAsync } from './resolveS3DesiredStateAsync.js';

/*** Report provider-neutral readiness for the selected S3 bucket. */
export async function getS3StatusAsync(
  cloud: S3BucketControlPlane,
  context: InfraExecutionContext,
): Promise<InfraResult<readonly InfraResourceStatus[]>> {
  const desired = await resolveS3DesiredStateAsync(cloud, context);
  if (!desired.ok) return desired;
  return {
    ok: true,
    value: [
      {
        owner: desired.value.resource.identity,
        state: desired.value.exists ? 'ready' : 'absent',
        detail: desired.value.exists
          ? 'S3 bucket is available.'
          : 'S3 bucket has not been created.',
      },
    ],
    diagnostics: [],
  };
}
