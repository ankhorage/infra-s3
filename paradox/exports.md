# Public API

## AwsS3ExecutionContext

Kind: `type`
Module: `src/types/s3.ts`
Source: `src/types/s3.ts:4:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| accessKeyId | property | `string` | yes |  |
| region | property | `string` | yes |  |
| secretAccessKey | property | `string` | yes |  |
| sessionToken | property | `string \| undefined` | no |  |

## createAwsS3ControlPlane

Kind: `function`
Module: `src/features/object-storage/adapters/outbound/createAwsS3ControlPlane.ts`
Source: `src/features/object-storage/adapters/outbound/createAwsS3ControlPlane.ts:15:1`

Create the AWS SDK control-plane adapter for S3 bucket lifecycle operations.

### Signatures

- `() => S3BucketControlPlane`
  - returns: `S3BucketControlPlane`

## createInfraAdapter

Kind: `function`
Module: `src/features/object-storage/composition/createInfraAdapter.ts`
Source: `src/features/object-storage/composition/createInfraAdapter.ts:19:1`

Create the canonical AWS S3 object-storage adapter entrypoint.

The default adapter uses the AWS SDK. Callers may inject a trusted control-plane boundary for
deterministic tests or another trusted execution environment.

### Signatures

- `(options?: S3AdapterOptions) => InfraServiceAdapter`
  - options: `S3AdapterOptions` (optional)
  - returns: `InfraServiceAdapter`

## infraAdapterDescriptor

Kind: `value`
Module: `src/constants/infra.ts`
Source: `src/constants/infra.ts:5:14`

## S3AdapterOptions

Kind: `type`
Module: `src/types/s3.ts`
Source: `src/types/s3.ts:36:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| cloud | property | `S3BucketControlPlane \| undefined` | no |  |

## S3BucketControlPlane

Kind: `type`
Module: `src/types/s3.ts`
Source: `src/types/s3.ts:11:1`

### Members

| Name | Kind | Type | Required | Description |
| --- | --- | --- | --- | --- |
| bucketExistsAsync | method | `(execution: AwsS3ExecutionContext, bucket: string, signal?: AbortSignal) => Promise<InfraResult<boolean>>` | yes |  |
| bucketOwnershipMatchesAsync | method | `(execution: AwsS3ExecutionContext, bucket: string, identity: InfraOwnedResource["identity"], signal?: AbortSignal) => Promise<InfraResult<boolean>>` | yes |  |
| createBucketAsync | method | `(execution: AwsS3ExecutionContext, bucket: string, identity: InfraOwnedResource["identity"], signal?: AbortSignal) => Promise<InfraResult<null>>` | yes |  |
| deleteBucketAsync | method | `(execution: AwsS3ExecutionContext, bucket: string, signal?: AbortSignal) => Promise<InfraResult<null>>` | yes |  |
