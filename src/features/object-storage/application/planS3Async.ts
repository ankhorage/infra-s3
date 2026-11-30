import type {
  InfraExecutionContext,
  InfraPlanAction,
  InfraResult,
} from '@ankhorage/contracts/infra';

import type { S3BucketControlPlane } from '../../../types/s3.js';
import { resolveS3DesiredStateAsync } from './resolveS3DesiredStateAsync.js';

/*** Plan selected S3 bucket creation without modifying provider state. */
export async function planS3Async(
  cloud: S3BucketControlPlane,
  context: InfraExecutionContext,
): Promise<InfraResult<readonly InfraPlanAction[]>> {
  const desired = await resolveS3DesiredStateAsync(cloud, context);
  if (!desired.ok) return desired;
  return {
    ok: true,
    value: [
      {
        owner: desired.value.resource.identity,
        operation: desired.value.exists ? 'noop' : 'create',
        impact: 'none',
        detail: desired.value.exists
          ? `Keep S3 bucket ${desired.value.bucket}.`
          : `Create S3 bucket ${desired.value.bucket}.`,
        dependsOn: [],
      },
    ],
    diagnostics: [],
  };
}
