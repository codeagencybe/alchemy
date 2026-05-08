import { Resource, ResourceKind } from "../resource.ts";
import type { Context } from "../context.ts";
import type { HetznerApiOptions } from "./api.ts";

export interface NetworkSubnet {
  type: "cloud" | "server" | "vswitch";
  ipRange: string;
  networkZone: string;
  vswitchId?: number;
}

export interface NetworkProps extends HetznerApiOptions {
  name?: string;
  ipRange: string;
  subnets?: NetworkSubnet[];
  labels?: Record<string, string>;
  adopt?: boolean;
}

export type Network = Omit<NetworkProps, "adopt"> & {
  id: number;
  name: string;
  servers: number[];
  created: string;
};

export function isNetwork(r: any): r is Network {
  return r?.[ResourceKind] === "hetzner::Network";
}

// Placeholder — full implementation in COD-14
export const Network = Resource(
  "hetzner::Network",
  async function (
    this: Context<Network>,
    _id: string,
    _props: NetworkProps,
  ): Promise<Network> {
    throw new Error("Network not yet implemented (COD-14)");
  },
);
