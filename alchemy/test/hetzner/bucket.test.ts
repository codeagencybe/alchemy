import { describe, expect } from "vitest";
import { alchemy } from "../../src/alchemy.ts";
import { destroy } from "../../src/destroy.ts";
import { Bucket } from "../../src/hetzner/bucket.ts";
import { BRANCH_PREFIX } from "../util.ts";

import "../../src/test/vitest.ts";

const test = alchemy.test(import.meta, {
  prefix: BRANCH_PREFIX,
});

describe("Hetzner", () => {
  describe("Bucket", () => {
    test("create and delete bucket", async (scope) => {
      const bucketId = `${BRANCH_PREFIX}-hetzner-bucket`;
      let bucket: Bucket | undefined;

      try {
        bucket = await Bucket(bucketId, {
          region: "fsn1",
        });

        expect(bucket.name).toBeTruthy();
        expect(bucket.region).toBe("fsn1");
        expect(bucket.endpoint).toBe("https://fsn1.your-objectstorage.com");
        expect(bucket.bucketDomainName).toBe(
          `${bucket.name}.fsn1.your-objectstorage.com`,
        );
      } finally {
        await destroy(scope);
      }
    });

    test("update is a no-op (region and name are stable)", async (scope) => {
      const bucketId = `${BRANCH_PREFIX}-hetzner-bucket-update`;
      let bucket: Bucket | undefined;

      try {
        bucket = await Bucket(bucketId, {
          region: "fsn1",
        });

        const originalName = bucket.name;

        // Re-apply with the same props — should be a no-op
        bucket = await Bucket(bucketId, {
          region: "fsn1",
        });

        expect(bucket.name).toBe(originalName);
      } finally {
        await destroy(scope);
      }
    });

    test("delete: false retains bucket on destroy", async (scope) => {
      const bucketId = `${BRANCH_PREFIX}-hetzner-bucket-nodelete`;

      const bucket = await Bucket(bucketId, {
        region: "nbg1",
        delete: false,
      });

      expect(bucket.delete).toBe(false);
      expect(bucket.region).toBe("nbg1");
      expect(bucket.endpoint).toBe("https://nbg1.your-objectstorage.com");

      // destroy should not throw even though delete: false — the resource is
      // just removed from Alchemy state without calling DeleteBucketCommand
      await destroy(scope);
    });
  });
});
