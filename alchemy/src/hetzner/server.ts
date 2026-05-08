import type { Context } from "../context.ts";
import { Resource, ResourceKind } from "../resource.ts";
import { logger } from "../util/logger.ts";
import {
  mergeTimeoutConfig,
  type TimeoutConfig,
  waitForResourceState,
} from "../util/timeout.ts";
import { createHetznerApi, type HetznerApiOptions } from "./api.ts";
import type { Firewall } from "./firewall.ts";
import type { Network } from "./network.ts";
import type { SSHKey } from "./ssh-key.ts";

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
  sshKeys?: (string | SSHKey)[];
  networks?: (string | Network)[];
  firewalls?: (string | Firewall)[];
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

const SERVER_TIMEOUT: TimeoutConfig = {
  maxAttempts: 60,
  delayMs: 5000,
};

/**
 * Hetzner Cloud Server resource — provisions and manages virtual machines.
 *
 * @example
 * ## Basic server
 *
 * Create a minimal Ubuntu server in Falkenstein.
 *
 * ```ts
 * const server = await Server("web", {
 *   serverType: "cx22",
 *   image: "ubuntu-24.04",
 *   location: "fsn1",
 * });
 * console.log(server.publicNet.ipv4?.ip);
 * ```
 *
 * @example
 * ## Server with SSH key and private network
 *
 * Attach an SSH key and join a private network.
 *
 * ```ts
 * const key = await SSHKey("deploy-key", { publicKey: "ssh-ed25519 AAAA..." });
 * const net = await Network("private", { ipRange: "10.0.0.0/16" });
 *
 * const server = await Server("app", {
 *   serverType: "cpx11",
 *   image: "debian-12",
 *   location: "nbg1",
 *   sshKeys: [key],
 *   networks: [net],
 *   userData: "#!/bin/bash\napt-get install -y nginx",
 * });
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
        publicNet: {
          ipv4: { ip: "127.0.0.1", dnsPtr: "localhost", id: 0 },
          ipv6: null,
        },
        privateNet: [],
        datacenter: props.datacenter ?? "fsn1-dc14",
        location: props.location ?? "fsn1",
        created: new Date().toISOString(),
      };
    }

    const api = createHetznerApi(props);
    const timeoutConfig = mergeTimeoutConfig(SERVER_TIMEOUT, undefined);

    if (this.phase === "delete") {
      if (this.output?.id) {
        logger.log(
          `🗑️ Deleting server: ${this.output.name} (${this.output.id})`,
        );
        try {
          await api.delete(`/servers/${this.output.id}`);
        } catch (err: any) {
          if (err.status !== 404) throw err;
        }
        logger.log(`  ✅ Server ${this.output.id} deleted`);
      }
      return this.destroy();
    }

    if (this.phase === "update" && this.output?.id) {
      const serverId = this.output.id;

      // Immutable fields — trigger replacement
      if (
        props.serverType !== this.output.serverType ||
        props.image !== this.output.image ||
        props.userData !== this.output.userData
      ) {
        return this.replace();
      }

      // Mutable: name + labels
      const updateBody: Record<string, unknown> = {};
      if (name !== this.output.name) updateBody.name = name;
      if (props.labels !== undefined) updateBody.labels = props.labels;

      if (Object.keys(updateBody).length > 0) {
        const res = await api.put(`/servers/${serverId}`, updateBody);
        await res.json(); // consume body
      }

      // Network diff
      const prevNetworkIds = new Set(
        (this.output.privateNet ?? []).map((n) => n.networkId),
      );
      const desiredNetworkIds = new Set(
        resolveNetworkIds(props.networks ?? []),
      );

      await Promise.all([
        ...[...desiredNetworkIds]
          .filter((nid) => !prevNetworkIds.has(nid))
          .map((nid) =>
            api
              .post(`/servers/${serverId}/actions/attach_to_network`, {
                network: nid,
              })
              .then((r) => r.json()),
          ),
        ...[...prevNetworkIds]
          .filter((nid) => !desiredNetworkIds.has(nid))
          .map((nid) =>
            api
              .post(`/servers/${serverId}/actions/detach_from_network`, {
                network: nid,
              })
              .then((r) => r.json()),
          ),
      ]);

      // Firewall diff
      const prevFirewallIds = extractAppliedFirewallIds(this.output, serverId);
      const desiredFirewallIds = new Set(
        resolveFirewallIds(props.firewalls ?? []),
      );

      await Promise.all([
        ...[...desiredFirewallIds]
          .filter((fid) => !prevFirewallIds.has(fid))
          .map((fid) =>
            api
              .post(`/firewalls/${fid}/actions/apply_to_resources`, {
                apply_to: [{ type: "server", server: { id: serverId } }],
              })
              .then((r) => r.json()),
          ),
        ...[...prevFirewallIds]
          .filter((fid) => !desiredFirewallIds.has(fid))
          .map((fid) =>
            api
              .post(`/firewalls/${fid}/actions/remove_from_resources`, {
                remove_from: [{ type: "server", server: { id: serverId } }],
              })
              .then((r) => r.json()),
          ),
      ]);

      const refreshed = await fetchServer(api, serverId);
      return buildOutput(props, name, refreshed);
    }

    // Create
    const body: Record<string, unknown> = {
      name,
      server_type: props.serverType,
      image: props.image,
    };

    if (props.location) body.location = props.location;
    if (props.datacenter) body.datacenter = props.datacenter;
    if (props.userData) body.user_data = props.userData;
    if (props.labels) body.labels = props.labels;

    if (props.sshKeys?.length) {
      body.ssh_keys = resolveSSHKeyIds(props.sshKeys);
    }

    if (props.networks?.length) {
      body.networks = resolveNetworkIds(props.networks);
    }

    if (props.firewalls?.length) {
      body.firewalls = resolveFirewallIds(props.firewalls).map((id) => ({
        firewall: id,
      }));
    }

    if (props.publicNet) {
      body.public_net = {
        enable_ipv4: props.publicNet.enableIpv4 ?? true,
        enable_ipv6: props.publicNet.enableIpv6 ?? true,
      };
    }

    const createRes = await api.post("/servers", body);
    const createData: any = await createRes.json();
    const serverId: number = createData.server.id;

    logger.log(`⏳ Waiting for server ${serverId} to reach status "running"…`);

    await waitForResourceState(
      () => fetchServer(api, serverId),
      (s) => s.status === "running",
      timeoutConfig,
      String(serverId),
      "Server",
      "reach running status",
    );

    const server = await fetchServer(api, serverId);
    return buildOutput(props, name, server);
  },
);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function resolveSSHKeyIds(keys: (string | SSHKey)[]): (string | number)[] {
  return keys.map((k) => (typeof k === "string" ? k : k.id));
}

function resolveNetworkIds(networks: (string | Network)[]): number[] {
  return networks.map((n) => (typeof n === "string" ? Number(n) : n.id));
}

function resolveFirewallIds(firewalls: (string | Firewall)[]): number[] {
  return firewalls.map((f) => (typeof f === "string" ? Number(f) : f.id));
}

function extractAppliedFirewallIds(
  output: Server,
  serverId: number,
): Set<number> {
  // The server output doesn't carry firewall IDs directly; callers must pass
  // previously attached firewall IDs via props if they want diffing.
  // For now we return empty set — firewalls will only be added, not removed,
  // until COD-15 wires in the Firewall resource and attaches its ID to output.
  return new Set<number>();
}

interface HetznerServerResponse {
  id: number;
  name: string;
  status: Server["status"];
  created: string;
  public_net: {
    ipv4?: { id: number; ip: string; dns_ptr: string } | null;
    ipv6?: { id: number; ip: string; dns_ptr: string[] } | null;
  };
  private_net: Array<{
    network: number;
    ip: string;
    alias_ips: string[];
    mac_address: string;
  }>;
  datacenter: { name: string; location: { name: string } };
  location?: { name: string };
  server_type: { name: string };
  image?: { name: string };
}

async function fetchServer(
  api: ReturnType<typeof createHetznerApi>,
  serverId: number,
): Promise<HetznerServerResponse> {
  const res = await api.get(`/servers/${serverId}`);
  const data: any = await res.json();
  return data.server as HetznerServerResponse;
}

function buildOutput(
  props: ServerProps,
  name: string,
  s: HetznerServerResponse,
): Server {
  return {
    ...props,
    id: s.id,
    name,
    status: s.status,
    created: s.created,
    serverType: s.server_type.name,
    image: s.image?.name ?? props.image,
    datacenter: s.datacenter.name,
    location: s.location?.name ?? s.datacenter.location?.name ?? "",
    publicNet: {
      ipv4: s.public_net.ipv4
        ? {
            id: s.public_net.ipv4.id,
            ip: s.public_net.ipv4.ip,
            dnsPtr: s.public_net.ipv4.dns_ptr,
          }
        : null,
      ipv6: s.public_net.ipv6
        ? {
            id: s.public_net.ipv6.id,
            ip: s.public_net.ipv6.ip,
            dnsPtr: Array.isArray(s.public_net.ipv6.dns_ptr)
              ? s.public_net.ipv6.dns_ptr
              : [s.public_net.ipv6.dns_ptr],
          }
        : null,
    },
    privateNet: (s.private_net ?? []).map((n) => ({
      networkId: n.network,
      ip: n.ip,
      aliasIps: n.alias_ips,
      macAddress: n.mac_address,
    })),
  };
}
