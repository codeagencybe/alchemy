import { describe, expect } from "vitest";
import { alchemy } from "../../src/alchemy.ts";
import { destroy } from "../../src/destroy.ts";
import { HetznerBucket } from "../../src/hetzner/bucket.ts";
import { BRANCH_PREFIX } from "../util.ts";

import "../../src/test/vitest.ts";

const test = alchemy.test(import.meta, {
  prefix: BRANCH_PREFIX,
});

const region = process.env.HETZNER_REGION ?? "fsn1";
const accessKeyId = process.env.HETZNER_ACCESS_KEY_ID!;
const secretAccessKey = process.env.HETZNER_SECRET_ACCESS_KEY!;

describe("Hetzner", () => {
  describe("HetznerBucket", () => {
    test("create and delete bucket", async (scope) => {
      const bucketName = `${BRANCH_PREFIX}-hetzner-bucket-test`.toLowerCase();
      let bucket: HetznerBucket | undefined;

      try {
        bucket = await HetznerBucket("test-bucket", {
          region,
          bucketName,
          accessKeyId,
          secretAccessKey,
        });

        expect(bucket.bucketName).toBe(bucketName);
        expect(bucket.endpoint).toBe(
          `https://${region}.your-objectstorage.com`,
        );
        expect(bucket.region).toBe(region);
      } finally {
        await destroy(scope);
      }
    });
  });
});
