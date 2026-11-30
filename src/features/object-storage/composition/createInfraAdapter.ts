import type { InfraServiceAdapter } from '@ankhorage/contracts/infra';

import { infraAdapterDescriptor } from '../../../constants/infra.js';
import type { S3AdapterOptions } from '../../../types/s3.js';
import { createAwsS3ControlPlane } from '../adapters/outbound/createAwsS3ControlPlane.js';
import { destroyS3Async } from '../application/destroyS3Async.js';
import { getS3StatusAsync } from '../application/getS3StatusAsync.js';
import { planS3Async } from '../application/planS3Async.js';
import { reconcileS3Async } from '../application/reconcileS3Async.js';

/***
 * Create the canonical AWS S3 object-storage adapter entrypoint.
 *
 * The default adapter uses the AWS SDK. Callers may inject a trusted control-plane boundary for
 * deterministic tests or another trusted execution environment.
 *
 * @readme
 */
export function createInfraAdapter(options: S3AdapterOptions = {}): InfraServiceAdapter {
  const cloud = options.cloud ?? createAwsS3ControlPlane();
  return {
    descriptor: infraAdapterDescriptor,
    validateAsync: async (context) => {
      const planned = await planS3Async(cloud, context);
      return planned.ok ? { ok: true, value: null, diagnostics: [] } : planned;
    },
    planAsync: (context) => planS3Async(cloud, context),
    desiredWorkloadsAsync: () => Promise.resolve({ ok: true, value: [], diagnostics: [] }),
    reconcileAsync: (context) => reconcileS3Async(cloud, context),
    statusAsync: (context) => getS3StatusAsync(cloud, context),
    destroyAsync: (context, request) => destroyS3Async(cloud, context, request),
  };
}
