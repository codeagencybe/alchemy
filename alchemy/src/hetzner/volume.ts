import type { Context } from "../context.ts";
import { Resource, ResourceKind } from "../resource.ts";
import { poll } from "../util/poll.ts";
import { createHetznerApi, type HetznerApiOptions } from "./api.ts";

export interface VolumeProps extends HetznerApiOptions {
  /**
   * Name of the volume
   * @default ${app}-${stage}-${id}
   */
  name?: string;

  /**
   * Size in GB. Can only be increased after creation.
   */
  size: number;

  /**
   * Location (e.g. "fsn1"). Required if not attaching to a server at create time.
   */
  location?: string;

  /**
   * Server to attach the volume to (ID string or Server resource reference)
   */
  server?: string | number;

  /**
   * Filesystem format to apply when creating the volume
   */
  format?: "xfs" | "ext4";

  /**
   * User-defined labels (key-value pairs)
   */
  labels?: Record<string, string>;

  /**
   * Adopt an existing volume with the same name instead of failing
   * @default false
   */
  adopt?: boolean;

  /**
   * Whether to delete the volume when removed from Alchemy
   * @default true
   */
  delete?: boolean;
}

export type Volume = Omit<VolumeProps, "adopt"> & {
  /**
   * The numeric ID of the volume assigned by Hetzner
   */
  id: number;

  /**
   * Name of the volume (always set in output)
   */
  name: string;

  /**
   * Current status of the volume
   */
  status: "creating" | "available";

  /**
   * Linux device path (e.g. "/dev/disk/by-id/scsi-...")
   */
  linuxDevice: string;

  /**
   * ISO 8601 timestamp of when the volume was created
   */
  created: string;
};

export function isVolume(r: any): r is Volume {
  return r?.[ResourceKind] === "hetzner::Volume";
}

/**
 * Hetzner Cloud Volume resource — provisions and manages block storage volumes.
 *
 * @example
 * ## Basic volume
 *
 * Create a 10 GB volume in Falkenstein.
 *
 * ```ts
 * const volume = await Volume("data", {
 *   size: 10,
 *   location: "fsn1",
 * });
 * console.log(volume.linuxDevice);
 * ```
 *
 * @example
 * ## Volume attached to a server
 *
 * Create a volume and attach it to an existing server.
 *
 * ```ts
 * const volume = await Volume("data", {
 *   size: 20,
 *   server: myServer.id,
 *   format: "ext4",
 * });
 * ```
 */
export const Volume = Resource(
  "hetzner::Volume",
  async function (
    this: Context<Volume>,
    id: string,
    props: VolumeProps,
  ): Promise<Volume> {
    const name =
      props.name ?? this.output?.name ?? this.scope.createPhysicalName(id);

    if (this.scope.local) {
      const { adopt: _adopt, ...rest } = props;
      return {
        ...rest,
        id: 0,
        name,
        status: "available",
        linuxDevice: "/dev/disk/by-id/scsi-0HC_Volume_0",
        created: new Date().toISOString(),
      };
    }

    const api = createHetznerApi(props);

    if (this.phase === "delete") {
      if (this.output?.id && props.delete !== false) {
        const volumeId = this.output.id;
        // Detach if attached to a server
        const data = await api.get(`/volumes/${volumeId}`).catch(() => null);
        if (
          data?.volume?.server !== null &&
          data?.volume?.server !== undefined
        ) {
          await api.post(`/volumes/${volumeId}/actions/detach`, {});
          await poll({
            description: `volume ${volumeId} detach`,
            fn: () => api.get(`/volumes/${volumeId}`),
            predicate: (d) => d?.volume?.server === null,
            timeout: 60_000,
          });
        }
        await api.delete(`/volumes/${volumeId}`);
      }
      return this.destroy();
    }

    if (this.phase === "update") {
      const volumeId = this.output.id;

      // Validate size: can only increase
      if (props.size < this.output.size) {
        throw new Error(
          `Cannot decrease volume size from ${this.output.size} GB to ${props.size} GB. Volume size can only be increased.`,
        );
      }

      // Update name and labels
      await api.put(`/volumes/${volumeId}`, {
        name,
        labels: props.labels ?? {},
      });

      // Resize if size increased
      if (props.size > this.output.size) {
        await api.post(`/volumes/${volumeId}/actions/resize`, {
          size: props.size,
        });
        await poll({
          description: `volume ${volumeId} resize to ${props.size} GB`,
          fn: () => api.get(`/volumes/${volumeId}`),
          predicate: (d) => d?.volume?.size >= props.size,
          timeout: 120_000,
        });
      }

      // Handle server attachment changes
      const currentServerId = this.output.server ?? null;
      const desiredServerId = resolveServerId(props.server) ?? null;

      if (currentServerId !== desiredServerId) {
        // Detach from current server if attached
        if (currentServerId !== null) {
          await api.post(`/volumes/${volumeId}/actions/detach`, {});
          await poll({
            description: `volume ${volumeId} detach`,
            fn: () => api.get(`/volumes/${volumeId}`),
            predicate: (d) => d?.volume?.server === null,
            timeout: 60_000,
          });
        }
        // Attach to new server if specified
        if (desiredServerId !== null) {
          await api.post(`/volumes/${volumeId}/actions/attach`, {
            server: desiredServerId,
          });
          await poll({
            description: `volume ${volumeId} attach to server ${desiredServerId}`,
            fn: () => api.get(`/volumes/${volumeId}`),
            predicate: (d) => d?.volume?.server === desiredServerId,
            timeout: 60_000,
          });
        }
      }

      const updated = await api.get(`/volumes/${volumeId}`);
      return volumeFromApi(updated.volume, props, name);
    }

    // create phase
    const adopt = props.adopt ?? this.scope.adopt;

    const body: Record<string, unknown> = { name, size: props.size };
    if (props.location) body.location = props.location;
    if (props.format) body.format = props.format;
    if (props.labels) body.labels = props.labels;
    const serverId = resolveServerId(props.server);
    if (serverId !== undefined) body.server = serverId;

    let volumeData: any;
    try {
      const data = await api.post("/volumes", body);
      volumeData = data.volume;
    } catch (err: any) {
      if (adopt && err?.status === 422) {
        const list = await api.get(`/volumes?name=${encodeURIComponent(name)}`);
        const existing = list?.volumes?.[0];
        if (!existing) {
          throw new Error(
            `Volume "${name}" could not be created and could not be found for adoption.`,
            { cause: err },
          );
        }
        volumeData = existing;
      } else {
        throw err;
      }
    }

    // Wait for volume to become available
    if (volumeData.status !== "available") {
      const finalData = await poll({
        description: `volume ${volumeData.id} to become available`,
        fn: () => api.get(`/volumes/${volumeData.id}`),
        predicate: (d) => d?.volume?.status === "available",
        timeout: 120_000,
      });
      volumeData = finalData.volume;
    }

    return volumeFromApi(volumeData, props, name);
  },
);

function resolveServerId(
  server: string | number | undefined,
): number | undefined {
  if (server === undefined) return undefined;
  if (typeof server === "number") return server;
  const parsed = parseInt(server, 10);
  return isNaN(parsed) ? undefined : parsed;
}

function volumeFromApi(
  v: Record<string, any>,
  props: VolumeProps,
  name: string,
): Volume {
  const { adopt: _adopt, ...rest } = props;
  return {
    ...rest,
    id: v.id,
    name: v.name ?? name,
    size: v.size,
    status: v.status,
    linuxDevice: v.linux_device ?? "",
    location: v.location?.name ?? props.location,
    server: v.server ?? undefined,
    labels: v.labels ?? {},
    created: v.created,
  };
}
