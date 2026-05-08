import { describe, expect } from "vitest";
import { alchemy } from "../../src/alchemy.ts";
import { Network } from "../../src/hetzner/network.ts";
import { BRANCH_PREFIX } from "../util.ts";

import "../../src/test/vitest.ts";

const test = alchemy.test(import.meta, {
  prefix: BRANCH_PREFIX,
});

describe("Hetzner Network", () => {
  test("create, update labels, and delete network", async (scope) => {
    let network: Network | undefined;
    try {
      network = await Network(`${BRANCH_PREFIX}-hetzner-net`, {
        name: `${BRANCH_PREFIX}-hetzner-net`,
        ipRange: "10.0.0.0/16",
        labels: { env: "test" },
      });

      expect(network.id).toBeTypeOf("number");
      expect(network.name).toBe(`${BRANCH_PREFIX}-hetzner-net`);
      expect(network.ipRange).toBe("10.0.0.0/16");
      expect(network.labels?.env).toBe("test");
      expect(network.servers).toBeInstanceOf(Array);
      expect(network.created).toBeTypeOf("string");

      // update labels
      network = await Network(`${BRANCH_PREFIX}-hetzner-net`, {
        name: `${BRANCH_PREFIX}-hetzner-net`,
        ipRange: "10.0.0.0/16",
        labels: { env: "test", updated: "true" },
      });

      expect(network.labels?.updated).toBe("true");
    } finally {
      await alchemy.destroy(scope);

      if (network?.id) {
        const res = await fetch(
          `https://api.hetzner.cloud/v1/networks/${network.id}`,
          {
            headers: {
              Authorization: `Bearer ${process.env.HETZNER_API_TOKEN}`,
            },
          },
        );
        expect(res.status).toBe(404);
      }
    }
  });

  test("create network with subnets", async (scope) => {
    try {
      const network = await Network(`${BRANCH_PREFIX}-hetzner-subnet-net`, {
        name: `${BRANCH_PREFIX}-hetzner-subnet-net`,
        ipRange: "10.1.0.0/16",
        subnets: [
          { type: "cloud", networkZone: "eu-central", ipRange: "10.1.1.0/24" },
        ],
      });

      expect(network.subnets).toHaveLength(1);
      expect(network.subnets![0].networkZone).toBe("eu-central");
    } finally {
      await alchemy.destroy(scope);
    }
  });
});
