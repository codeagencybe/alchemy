import { Resource, ResourceKind } from "../resource.ts";
import type { Context } from "../context.ts";
import type { HetznerApiOptions } from "./api.ts";

export interface FirewallRule {
  direction: "in" | "out";
  protocol: "tcp" | "udp" | "icmp" | "esp" | "gre";
  sourceIps?: string[];
  destinationIps?: string[];
  port?: string;
  description?: string;
}

export interface FirewallProps extends HetznerApiOptions {
  name?: string;
  rules: FirewallRule[];
  labels?: Record<string, string>;
  adopt?: boolean;
}

export type Firewall = Omit<FirewallProps, "adopt"> & {
  id: number;
  name: string;
  appliedTo: Array<{ type: string; server?: { id: number } }>;
  created: string;
};

export function isFirewall(r: any): r is Firewall {
  return r?.[ResourceKind] === "hetzner::Firewall";
}

// Placeholder — full implementation in COD-15
export const Firewall = Resource(
  "hetzner::Firewall",
  async function (
    this: Context<Firewall>,
    _id: string,
    _props: FirewallProps,
  ): Promise<Firewall> {
    throw new Error("Firewall not yet implemented (COD-15)");
  },
);
