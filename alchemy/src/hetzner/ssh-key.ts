import { Resource, ResourceKind } from "../resource.ts";
import type { Context } from "../context.ts";
import type { HetznerApiOptions } from "./api.ts";

export interface SSHKeyProps extends HetznerApiOptions {
  name?: string;
  publicKey: string;
  labels?: Record<string, string>;
  adopt?: boolean;
}

export type SSHKey = Omit<SSHKeyProps, "adopt"> & {
  id: number;
  name: string;
  fingerprint: string;
  created: string;
};

export function isSSHKey(r: any): r is SSHKey {
  return r?.[ResourceKind] === "hetzner::SSHKey";
}

// Placeholder — full implementation in COD-13
export const SSHKey = Resource(
  "hetzner::SSHKey",
  async function (
    this: Context<SSHKey>,
    _id: string,
    _props: SSHKeyProps,
  ): Promise<SSHKey> {
    throw new Error("SSHKey not yet implemented (COD-13)");
  },
);
