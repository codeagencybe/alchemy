import { AwsClient } from "aws4fetch";
import type { Context } from "../context.ts";
import { Resource } from "../resource.ts";
import { Secret } from "../secret.ts";
import { logger } from "../util/logger.ts";

/**
 * Properties for creating or updating a Hetzner Object Storage Bucket
 */
export interface HetznerBucketProps {
  /**
   * The Hetzner Object Storage region (e.g. "fsn1", "nbg1", "hel1")
   */
  region: string;

  /**
   * The name of the bucket. Must be globally unique within the region.
   */
  bucketName?: string;

  /**
   * Hetzner S3-compatible access key ID
   */
  accessKeyId: string | Secret;

  /**
   * Hetzner S3-compatible secret access key
   */
  secretAccessKey: string | Secret;

  /**
   * Whether to delete the bucket on resource deletion
   * @default true
   */
  delete?: boolean;
}

/**
 * Output returned after Hetzner bucket creation/update
 */
export interface HetznerBucket extends HetznerBucketProps {
  /**
   * The name of the bucket
   */
  bucketName: string;

  /**
   * The S3-compatible endpoint URL for this bucket
   */
  endpoint: string;
}

function createHetznerS3Client(
  region: string,
  accessKeyId: string,
  secretAccessKey: string,
): AwsClient {
  return new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: "s3",
    region,
  });
}

function getEndpoint(region: string): string {
  return `https://${region}.your-objectstorage.com`;
}

/**
 * Hetzner Object Storage Bucket Resource
 *
 * Creates and manages Hetzner Object Storage buckets using the S3-compatible API
 * via `aws4fetch` (a direct dependency — no extra peer deps required).
 *
 * @example
 * ```typescript
 * const bucket = await HetznerBucket("my-bucket", {
 *   region: "fsn1",
 *   accessKeyId: alchemy.secret(process.env.HETZNER_ACCESS_KEY_ID!),
 *   secretAccessKey: alchemy.secret(process.env.HETZNER_SECRET_ACCESS_KEY!),
 * });
 * ```
 */
export const HetznerBucket = Resource(
  "hetzner::Bucket",
  async function (
    this: Context<HetznerBucket>,
    id: string,
    props: HetznerBucketProps,
  ): Promise<HetznerBucket> {
    const bucketName =
      props.bucketName ??
      this.output?.bucketName ??
      this.scope.createPhysicalName(id);

    const accessKeyId = Secret.unwrap(props.accessKeyId)!;
    const secretAccessKey = Secret.unwrap(props.secretAccessKey)!;
    const client = createHetznerS3Client(
      props.region,
      accessKeyId,
      secretAccessKey,
    );
    const endpoint = getEndpoint(props.region);

    if (this.phase === "delete") {
      if (props.delete !== false && this.output?.bucketName) {
        logger.log(`🗑️ Deleting Hetzner bucket: ${this.output.bucketName}`);
        const resp = await client.fetch(
          `${endpoint}/${this.output.bucketName}`,
          { method: "DELETE" },
        );
        if (!resp.ok && resp.status !== 404) {
          const body = await resp.text();
          throw new Error(
            `Failed to delete Hetzner bucket: ${resp.status} ${body}`,
          );
        }
        logger.log(`  ✅ Hetzner bucket ${this.output.bucketName} deleted`);
      }
      return this.destroy();
    }

    if (this.phase === "update" && this.output?.bucketName !== bucketName) {
      this.replace();
    }

    // Check if bucket already exists
    const headResp = await client.fetch(`${endpoint}/${bucketName}`, {
      method: "HEAD",
    });

    if (headResp.status === 404) {
      logger.log(`🪣 Creating Hetzner bucket: ${bucketName}`);
      const createResp = await client.fetch(`${endpoint}/${bucketName}`, {
        method: "PUT",
      });
      if (!createResp.ok && createResp.status !== 409) {
        const body = await createResp.text();
        throw new Error(
          `Failed to create Hetzner bucket: ${createResp.status} ${body}`,
        );
      }
      logger.log(`  ✅ Hetzner bucket ${bucketName} created`);
    }

    return {
      ...props,
      bucketName,
      endpoint,
    };
  },
);
