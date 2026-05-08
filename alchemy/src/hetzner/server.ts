import type { Context } from "../context.ts";
import { Resource, ResourceKind } from "../resource.ts";
import { logger } from "../util/logger.ts";
import { createHetznerApi, type HetznerApiOptions } from "./api.ts";

export interface ServerPublicNet {
  ipv4?: { ip: string; dnsPtr: string; id: number } | null;
  ipv6?: { ip: string; dnsPtr: string[]; id: number } | null;
}

export interface ServerPrivateNet {
  networkId: number;
  ip: string;
  aliasIps: string[];
  macAddress: string;
}

export interface ServerProps extends HetznerApiOptions {
  name?: string;
  serverType: string;
  image: string;
  location?: string;
  datacenter?: string;
  sshKeys?: string[];
  networks?: string[];
  firewalls?: string[];
  userData?: string;
  labels?: Record<string, string>;
  publicNet?: { enableIpv4?: boolean; enableIpv6?: boolean };
  adopt?: boolean;
}

export type Server = Omit<ServerProps, "adopt"> & {
  id: number;
  name: string;
  status:
    | "initializing"
    | "starting"
    | "running"
    | "stopping"
    | "off"
    | "deleting"
    | "rebuilding"
    | "migrating"
    | "unknown";
  publicNet: ServerPublicNet;
  privateNet: ServerPrivateNet[];
  datacenter: string;
  location: string;
  created: string;
};

export function isServer(r: any): r is Server {
  return r?.[ResourceKind] === "hetzner::Server";
}

/**
 * Create and manage Hetzner Cloud servers.
 *
 * @example
 * ## Create a basic server
 *
 * ```ts
 * const server = await Server("web", {
 *   serverType: "cx22",
 *   image: "ubuntu-24.04",
 *   location: "fsn1",
 * });
 * console.log(server.publicNet.ipv4?.ip);
 * ```
 */
export const Server = Resource(
  "hetzner::Server",
  async function (
    this: Context<Server>,
    id: string,
    props: ServerProps,
  ): Promise<Server> {
    const name =
      props.name ?? this.output?.name ?? this.scope.createPhysicalName(id);

    if (this.scope.local) {
      return {
        ...props,
        id: 0,
        name,
        status: "running",
        publicNet: { ipv4: { ip: "127.0.0.1", dnsPtr: name, id: 0 } },
        privateNet: [],
        datacenter: props.datacenter ?? "fsn1-dc14",
        location: props.location ?? "fsn1",
        created: new Date().toISOString(),
      };
    }

    const api = createHetznerApi(props);

    if (this.phase === "delete") {
      if (this.output?.id) {
        try {
          await api.delete(`/servers/${this.output.id}`);
        } catch (error: any) {
          if (error?.status !== 404) {
            logger.error(`Error deleting server ${id}:`, error);
            throw error;
          }
        }
      }
      return this.destroy();
    }

    if (this.phase === "update" && this.output) {
      if (
        this.output.serverType !== props.serverType ||
        this.output.image !== props.image ||
        this.output.userData !== props.userData
      ) {
        return this.replace();
      }

      const response = await api.put(`/servers/${this.output.id}`, {
        name,
        labels: props.labels,
      });
      const data: any = await response.json();
      return {
        ...props,
        id: data.server.id,
        name: data.server.name,
        status: data.server.status,
        publicNet: mapPublicNet(data.server.public_net),
        privateNet: mapPrivateNet(data.server.private_net ?? []),
        datacenter: data.server.datacenter?.name ?? "",
        location: data.server.datacenter?.location?.name ?? "",
        created: data.server.created,
      };
    }

    const response = await api.post("/servers", {
      name,
      server_type: props.serverType,
      image: props.image,
      location: props.location,
      datacenter: props.datacenter,
      ssh_keys: props.sshKeys,
      networks: props.networks,
      firewalls: props.firewalls?.map((f) => ({ firewall: f })),
      user_data: props.userData,
      labels: props.labels,
      public_net: props.publicNet
        ? {
            enable_ipv4: props.publicNet.enableIpv4,
            enable_ipv6: props.publicNet.enableIpv6,
          }
        : undefined,
    });
    const data: any = await response.json();

    return {
      ...props,
      id: data.server.id,
      name: data.server.name,
      status: data.server.status,
      publicNet: mapPublicNet(data.server.public_net),
      privateNet: mapPrivateNet(data.server.private_net ?? []),
      datacenter: data.server.datacenter?.name ?? "",
      location: data.server.datacenter?.location?.name ?? "",
      created: data.server.created,
    };
  },
);

function mapPublicNet(raw: any): ServerPublicNet {
  return {
    ipv4: raw?.ipv4
      ? { ip: raw.ipv4.ip, dnsPtr: raw.ipv4.dns_ptr, id: raw.ipv4.id }
      : null,
    ipv6: raw?.ipv6
      ? {
          ip: raw.ipv6.ip,
          dnsPtr: (raw.ipv6.dns_ptr ?? []).map((d: any) => d.dns_ptr),
          id: raw.ipv6.id,
        }
      : null,
  };
}

function mapPrivateNet(raw: any[]): ServerPrivateNet[] {
  return raw.map((n) => ({
    networkId: n.network,
    ip: n.ip,
    aliasIps: n.alias_ips ?? [],
    macAddress: n.mac_address ?? "",
  }));
}
