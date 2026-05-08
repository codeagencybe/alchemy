import { describe, expect } from "vitest";
import { alchemy } from "../../src/alchemy.ts";
import { destroy } from "../../src/destroy.ts";
import { LoadBalancer } from "../../src/hetzner/load-balancer.ts";
import { BRANCH_PREFIX } from "../util.ts";

import "../../src/test/vitest.ts";

const test = alchemy.test(import.meta, {
  prefix: BRANCH_PREFIX,
});

describe.skipIf(!process.env.HCLOUD_TOKEN)("Hetzner LoadBalancer", () => {
  test(
    "create and delete load balancer",
    async (scope) => {
      const lbName = `${BRANCH_PREFIX}-alchemy-test-lb`;
      let lb: Awaited<ReturnType<typeof LoadBalancer>>;

      try {
        lb = await LoadBalancer(lbName, {
          name: lbName,
          loadBalancerType: "lb11",
          location: "nbg1",
          services: [
            {
              protocol: "tcp",
              listenPort: 80,
              destinationPort: 80,
              healthCheck: {
                protocol: "tcp",
                port: 80,
                interval: 15,
                timeout: 10,
                retries: 3,
              },
            },
          ],
          targets: [],
          labels: {
            environment: "test",
            "managed-by": "alchemy",
          },
        });

        expect(lb.id).toBeGreaterThan(0);
        expect(lb.name).toBe(lbName);
        expect(lb.loadBalancerType).toBe("lb11");
        expect(lb.publicNet.ipv4.ip).toBeTruthy();
        expect(lb.created).toBeTruthy();

        // Update: add a second service
        lb = await LoadBalancer(lbName, {
          name: lbName,
          loadBalancerType: "lb11",
          location: "nbg1",
          services: [
            {
              protocol: "tcp",
              listenPort: 80,
              destinationPort: 80,
              healthCheck: {
                protocol: "tcp",
                port: 80,
              },
            },
            {
              protocol: "tcp",
              listenPort: 443,
              destinationPort: 443,
              healthCheck: {
                protocol: "tcp",
                port: 443,
              },
            },
          ],
          targets: [],
          labels: {
            environment: "test",
            "managed-by": "alchemy",
            updated: "true",
          },
        });

        expect(lb.services).toHaveLength(2);
      } finally {
        await destroy(scope);
      }
    },
    180_000,
  );

  test(
    "adopt existing load balancer",
    async (scope) => {
      const lbName = `${BRANCH_PREFIX}-alchemy-adopt-lb`;

      try {
        const lb1 = await LoadBalancer(lbName, {
          name: lbName,
          loadBalancerType: "lb11",
          location: "nbg1",
          services: [],
          targets: [],
        });

        expect(lb1.id).toBeGreaterThan(0);

        const lb2 = await LoadBalancer(`${lbName}-adopted`, {
          name: lbName,
          loadBalancerType: "lb11",
          location: "nbg1",
          services: [],
          targets: [],
          adopt: true,
        });

        expect(lb2.id).toBe(lb1.id);
      } finally {
        await destroy(scope);
      }
    },
    180_000,
  );
});
