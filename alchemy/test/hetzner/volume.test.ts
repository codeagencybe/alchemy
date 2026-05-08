import { describe, expect } from "vitest";
import { alchemy } from "../../src/alchemy.ts";
import { destroy } from "../../src/destroy.ts";
import { Volume } from "../../src/hetzner/volume.ts";
import { BRANCH_PREFIX } from "../util.ts";

import "../../src/test/vitest.ts";

const test = alchemy.test(import.meta, {
  prefix: BRANCH_PREFIX,
});

describe("Hetzner Volume", () => {
  test("create, update labels, resize, and delete volume", async (scope) => {
    const volumeId = `${BRANCH_PREFIX}-hetzner-vol`;
    let volume: Volume | undefined;

    try {
      // Create
      volume = await Volume(volumeId, {
        size: 10,
        location: "fsn1",
        labels: { env: "test" },
      });

      expect(volume.id).toBeGreaterThan(0);
      expect(volume.name).toBeTruthy();
      expect(volume.size).toBe(10);
      expect(volume.status).toBe("available");
      expect(volume.linuxDevice).toBeTruthy();
      expect(volume.location).toBe("fsn1");
      expect(volume.labels?.env).toBe("test");
      expect(volume.created).toBeTruthy();

      // Update labels only
      volume = await Volume(volumeId, {
        size: 10,
        location: "fsn1",
        labels: { env: "test", updated: "true" },
      });

      expect(volume.labels?.updated).toBe("true");
      expect(volume.size).toBe(10);

      // Resize (increase only)
      volume = await Volume(volumeId, {
        size: 15,
        location: "fsn1",
        labels: { env: "test", updated: "true" },
      });

      expect(volume.size).toBe(15);
    } finally {
      await destroy(scope);

      if (volume?.id) {
        await assertVolumeDeleted(volume.id);
      }
    }
  });

  test("throws error when attempting to decrease volume size", async (scope) => {
    const volumeId = `${BRANCH_PREFIX}-hetzner-vol-shrink`;
    let volume: Volume | undefined;

    try {
      volume = await Volume(volumeId, {
        size: 20,
        location: "fsn1",
      });

      expect(volume.size).toBe(20);

      // Attempt to shrink — must throw
      await expect(
        Volume(volumeId, {
          size: 10,
          location: "fsn1",
        }),
      ).rejects.toThrow(/cannot decrease volume size/i);
    } finally {
      await destroy(scope);
    }
  });

  test("create volume with format", async (scope) => {
    const volumeId = `${BRANCH_PREFIX}-hetzner-vol-fmt`;
    let volume: Volume | undefined;

    try {
      volume = await Volume(volumeId, {
        size: 10,
        location: "nbg1",
        format: "ext4",
      });

      expect(volume.id).toBeGreaterThan(0);
      expect(volume.size).toBe(10);
      expect(volume.status).toBe("available");
    } finally {
      await destroy(scope);

      if (volume?.id) {
        await assertVolumeDeleted(volume.id);
      }
    }
  });

  test("delete: false retains volume on destroy", async (scope) => {
    const volumeId = `${BRANCH_PREFIX}-hetzner-vol-nodelete`;
    let volume: Volume | undefined;

    try {
      volume = await Volume(volumeId, {
        size: 10,
        location: "fsn1",
        delete: false,
      });

      expect(volume.id).toBeGreaterThan(0);
      expect(volume.delete).toBe(false);
    } finally {
      await destroy(scope);

      // Volume should still exist after destroy because delete: false
      if (volume?.id) {
        const response = await fetch(
          `https://api.hetzner.cloud/v1/volumes/${volume.id}`,
          {
            headers: {
              Authorization: `Bearer ${process.env.HETZNER_API_TOKEN}`,
            },
          },
        );
        expect(response.status).toBe(200);

        // Clean up manually
        await fetch(`https://api.hetzner.cloud/v1/volumes/${volume.id}`, {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${process.env.HETZNER_API_TOKEN}`,
          },
        });
      }
    }
  });
});

async function assertVolumeDeleted(volumeId: number): Promise<void> {
  const response = await fetch(
    `https://api.hetzner.cloud/v1/volumes/${volumeId}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.HETZNER_API_TOKEN}`,
      },
    },
  );
  if (response.status !== 404) {
    throw new Error(
      `Expected volume ${volumeId} to be deleted but got status ${response.status}`,
    );
  }
}
