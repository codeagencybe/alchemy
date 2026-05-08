import { describe, expect } from "vitest";
import { alchemy } from "../../src/alchemy.ts";
import { destroy } from "../../src/destroy.ts";
import { HetznerApi } from "../../src/hetzner/api.ts";
import { Firewall } from "../../src/hetzner/firewall.ts";
import { BRANCH_PREFIX } from "../util.ts";

import "../../src/test/vitest.ts";

const test = alchemy.test(import.meta, {
  prefix: BRANCH_PREFIX,
});

describe("Hetzner Firewall", () => {
  test("create, update, and delete a firewall", async (scope) => {
    const firewallId = `${BRANCH_PREFIX}-fw-test`;
    let firewall: Firewall | undefined;

    try {
      // Create
      firewall = await Firewall(firewallId, {
        name: `${BRANCH_PREFIX}-firewall`,
        rules: [
          {
            direction: "in",
            protocol: "tcp",
            port: "22",
            sourceIps: ["0.0.0.0/0", "::/0"],
          },
        ],
        labels: { env: "test" },
      });

      expect(firewall.id).toBeGreaterThan(0);
      expect(firewall.name).toBe(`${BRANCH_PREFIX}-firewall`);
      expect(firewall.created).toBeTruthy();
      expect(firewall.rules).toHaveLength(1);
      expect(firewall.rules[0].direction).toBe("in");
      expect(firewall.rules[0].protocol).toBe("tcp");
      expect(firewall.rules[0].port).toBe("22");

      // Update — add an HTTP rule
      firewall = await Firewall(firewallId, {
        name: `${BRANCH_PREFIX}-firewall`,
        rules: [
          {
            direction: "in",
            protocol: "tcp",
            port: "22",
            sourceIps: ["0.0.0.0/0", "::/0"],
          },
          {
            direction: "in",
            protocol: "tcp",
            port: "80",
            sourceIps: ["0.0.0.0/0", "::/0"],
          },
        ],
        labels: { env: "test", updated: "true" },
      });

      expect(firewall.rules).toHaveLength(2);
    } finally {
      await destroy(scope);
      if (firewall?.id) {
        await assertFirewallDeleted(firewall.id);
      }
    }
  });
});

async function assertFirewallDeleted(firewallId: number): Promise<void> {
  const api = new HetznerApi();
  const response = await api.get(`/firewalls/${firewallId}`);
  if (response.status !== 404) {
    throw new Error(
      `Expected firewall ${firewallId} to be deleted but got status ${response.status}`,
    );
  }
}
