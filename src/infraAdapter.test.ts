import type {
  InfraExecutionContext,
  InfraLedger,
  InfraOwnedResource,
  InfraResult,
} from '@ankhorage/contracts/infra';
import { INFRA_ADAPTER_CATALOG, isInfraAdapterDescriptor } from '@ankhorage/contracts/infra';
import { expect, it } from 'bun:test';

import { createInfraAdapter, infraAdapterDescriptor } from './index.js';
import type { AwsS3ExecutionContext, S3BucketControlPlane } from './types/s3.js';

it('exports the exact Contracts catalog descriptor', () => {
  expect(infraAdapterDescriptor).toEqual(INFRA_ADAPTER_CATALOG.s3);
  expect(isInfraAdapterDescriptor(infraAdapterDescriptor)).toBe(true);
});

it('plans and reconciles a missing bucket idempotently with public-only outputs', async () => {
  const cloud = new FakeS3ControlPlane();
  const adapter = createInfraAdapter({ cloud });
  const context = createContext();
  const plan = await adapter.planAsync(context);
  expect(plan.ok && plan.value.map(({ operation }) => operation)).toEqual(['create']);

  const first = await adapter.reconcileAsync(context, []);
  expect(first.ok && first.value.resources.map(({ externalId }) => externalId)).toEqual(['media']);
  expect(cloud.created).toEqual(['media']);
  expect(first.ok && first.value.outputs.map(({ name }) => name)).toEqual(['bucket', 'region']);
  expect(JSON.stringify(first)).not.toContain('test-secret');

  const ownedContext = createContext({
    previous: first.ok ? createLedger(first.value.resources) : undefined,
  });
  const second = await adapter.reconcileAsync(ownedContext, []);
  expect(second.ok).toBe(true);
  expect(cloud.created).toEqual(['media']);
  const settledPlan = await adapter.planAsync(ownedContext);
  expect(settledPlan.ok && settledPlan.value.map(({ operation }) => operation)).toEqual(['noop']);
  const status = await adapter.statusAsync(ownedContext);
  expect(status.ok && status.value.map(({ state }) => state)).toEqual(['ready']);
});

it('accepts an existing bucket only when matching ledger and provider ownership are present', async () => {
  const owner = createBucketResource();
  const adapter = createInfraAdapter({
    cloud: new FakeS3ControlPlane(['media'], [owner.identity]),
  });
  const result = await adapter.planAsync(createContext({ previous: createLedger([owner]) }));
  expect(result.ok && result.value.map(({ operation }) => operation)).toEqual(['noop']);
});

it('refuses to adopt an existing bucket without ledger ownership', async () => {
  const adapter = createInfraAdapter({ cloud: new FakeS3ControlPlane(['media']) });
  const result = await adapter.planAsync(createContext());
  expect(result.ok).toBe(false);
  expect(result.diagnostics[0]?.code).toBe('s3-bucket-unowned');
});

it('refuses a previous ledger bucket when its provider ownership marker is missing or mismatched', async () => {
  const owner = createBucketResource();
  const contexts = [
    new FakeS3ControlPlane(['media']),
    new FakeS3ControlPlane(['media'], [{ ...owner.identity, projectId: 'other' }]),
  ];
  for (const cloud of contexts) {
    const adapter = createInfraAdapter({ cloud });
    const result = await adapter.planAsync(createContext({ previous: createLedger([owner]) }));
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]?.code).toBe('s3-bucket-unowned');
  }
});

it('refuses deletion when an owned ledger bucket has a missing provider ownership marker', async () => {
  const owner = createBucketResource();
  const cloud = new FakeS3ControlPlane(['media']);
  const adapter = createInfraAdapter({ cloud });
  const result = await adapter.destroyAsync(
    createContext({ previous: createLedger([owner]) }),
    createDestroyRequest([owner.identity]),
  );
  expect(result.ok).toBe(false);
  expect(result.diagnostics[0]?.code).toBe('s3-bucket-ownership-invalid');
  expect(cloud.deleted).toEqual([]);
});

it('refuses deletion when an owned ledger bucket has a mismatching provider ownership marker', async () => {
  const owner = createBucketResource();
  const cloud = new FakeS3ControlPlane(['media'], [{ ...owner.identity, projectId: 'other' }]);
  const adapter = createInfraAdapter({ cloud });
  const result = await adapter.destroyAsync(
    createContext({ previous: createLedger([owner]) }),
    createDestroyRequest([owner.identity]),
  );
  expect(result.ok).toBe(false);
  expect(result.diagnostics[0]?.code).toBe('s3-bucket-ownership-invalid');
  expect(cloud.deleted).toEqual([]);
});

it('retains buckets by default and deletes only an exactly confirmed owned bucket', async () => {
  const owner = createBucketResource();
  const cloud = new FakeS3ControlPlane(['media'], [owner.identity]);
  const adapter = createInfraAdapter({ cloud });
  const context = createContext({ previous: createLedger([owner]) });
  const retained = await adapter.destroyAsync(context, createDestroyRequest());
  expect(retained.ok && retained.value.resources).toEqual([owner]);
  expect(cloud.deleted).toEqual([]);

  const wrongOwner = { ...owner.identity, projectId: 'other' };
  const wrong = await adapter.destroyAsync(context, createDestroyRequest([wrongOwner]));
  expect(wrong.ok && wrong.value.resources).toEqual([owner]);
  expect(cloud.deleted).toEqual([]);

  const deleted = await adapter.destroyAsync(context, createDestroyRequest([owner.identity]));
  expect(deleted.ok && deleted.value.resources).toEqual([]);
  expect(cloud.deleted).toEqual(['media']);
});

it('resolves explicit AWS credentials through Infra without exposing them', async () => {
  const adapter = createInfraAdapter({ cloud: new FakeS3ControlPlane() });
  const missing = await adapter.validateAsync(createContext({ credentials: {} }));
  expect(missing.ok).toBe(false);
  expect(missing.diagnostics[0]?.code).toBe('s3-credentials-invalid');
  expect(JSON.stringify(missing)).not.toContain('test-secret');
});

class FakeS3ControlPlane implements S3BucketControlPlane {
  readonly created: string[] = [];
  readonly deleted: string[] = [];
  private readonly buckets: Set<string>;
  private readonly ownership: Map<string, InfraOwnedResource['identity']>;

  constructor(
    buckets: readonly string[] = [],
    ownership: readonly InfraOwnedResource['identity'][] = [],
  ) {
    this.buckets = new Set(buckets);
    this.ownership = new Map(
      ownership.map((identity) => [identity.resourceId.slice('bucket/'.length), identity]),
    );
  }

  bucketExistsAsync(
    _execution: AwsS3ExecutionContext,
    bucket: string,
  ): Promise<InfraResult<boolean>> {
    return Promise.resolve({ ok: true, value: this.buckets.has(bucket), diagnostics: [] });
  }

  createBucketAsync(
    _execution: AwsS3ExecutionContext,
    bucket: string,
    identity: InfraOwnedResource['identity'],
  ): Promise<InfraResult<null>> {
    this.created.push(bucket);
    this.buckets.add(bucket);
    this.ownership.set(bucket, identity);
    return Promise.resolve({ ok: true, value: null, diagnostics: [] });
  }

  bucketOwnershipMatchesAsync(
    _execution: AwsS3ExecutionContext,
    bucket: string,
    identity: InfraOwnedResource['identity'],
  ): Promise<InfraResult<boolean>> {
    const actual = this.ownership.get(bucket);
    return Promise.resolve({
      ok: true,
      value:
        actual?.projectId === identity.projectId &&
        actual.environment === identity.environment &&
        actual.adapter === identity.adapter &&
        actual.resourceId === identity.resourceId,
      diagnostics: [],
    });
  }

  deleteBucketAsync(_execution: AwsS3ExecutionContext, bucket: string): Promise<InfraResult<null>> {
    this.deleted.push(bucket);
    this.buckets.delete(bucket);
    this.ownership.delete(bucket);
    return Promise.resolve({ ok: true, value: null, diagnostics: [] });
  }
}

function createContext(
  input: {
    readonly previous?: InfraLedger;
    readonly credentials?: Readonly<Record<string, string>>;
  } = {},
): InfraExecutionContext {
  return {
    projectId: 'sample',
    environment: 'production',
    desired: {
      deployment: {
        compute: { provider: 'hetzner', location: 'nbg1' },
        runtime: { provider: 'k3s' },
      },
      objectStorage: {
        provider: 's3',
        bucket: 'media',
        region: 'eu-central-1',
        credentials: { source: 'control-plane', name: 'AWS_S3' },
      },
    },
    ...(input.previous === undefined ? {} : { previous: input.previous }),
    credentials: {
      findAsync: () => Promise.resolve({ ok: true, value: null, diagnostics: [] }),
      resolveAsync: () =>
        Promise.resolve({
          ok: true,
          value: input.credentials ?? {
            AWS_ACCESS_KEY_ID: 'test-key',
            AWS_SECRET_ACCESS_KEY: 'test-secret',
          },
          diagnostics: [],
        }),
      persistAsync: () => Promise.resolve({ ok: true, value: null, diagnostics: [] }),
    },
    secrets: {
      resolveAsync: () => Promise.resolve({ ok: true, value: 'secret', diagnostics: [] }),
    },
  };
}

function createBucketResource(): InfraOwnedResource {
  return {
    identity: {
      projectId: 'sample',
      environment: 'production',
      adapter: 's3',
      resourceId: 'bucket/media',
    },
    externalId: 'media',
    persistent: true,
    retention: 'retain',
    dependsOn: [],
  };
}

function createLedger(resources: readonly InfraOwnedResource[]): InfraLedger {
  return {
    schemaVersion: 1,
    projectId: 'sample',
    environment: 'production',
    targets: [],
    resources,
    outputs: [],
    artifacts: [],
  };
}

function createDestroyRequest(confirmedResources: readonly InfraOwnedResource['identity'][] = []) {
  return {
    projectId: 'sample',
    environment: 'production' as const,
    confirmation: { projectId: 'sample', environment: 'production' as const },
    persistence:
      confirmedResources.length === 0
        ? ({ policy: 'retain' } as const)
        : ({ policy: 'delete', confirmedResources } as const),
  };
}
