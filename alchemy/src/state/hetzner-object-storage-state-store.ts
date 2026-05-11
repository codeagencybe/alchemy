import { AwsClient } from "aws4fetch";
import { XMLParser } from "fast-xml-parser";
import { ResourceScope } from "../resource.ts";
import { Secret } from "../secret.ts";
import type { Scope } from "../scope.ts";
import { deserialize, serialize } from "../serde.ts";
import type { State, StateStore } from "../state.ts";

export interface HetznerObjectStorageStateStoreOptions {
  /**
   * Hetzner Object Storage region (e.g. "fsn1", "nbg1", "hel1")
   */
  region: string;

  /**
   * The bucket name to store state in
   * @default "alchemy-state"
   */
  bucketName?: string;

  /**
   * Key prefix within the bucket
   */
  prefix?: string;

  /**
   * Hetzner S3-compatible access key ID
   */
  accessKeyId: string | Secret;

  /**
   * Hetzner S3-compatible secret access key
   */
  secretAccessKey: string | Secret;
}

/**
 * State store implementation using Hetzner Object Storage (S3-compatible API).
 *
 * Uses `aws4fetch` directly — no `@aws-sdk/client-s3` peer dependency required.
 *
 * @example
 * ```typescript
 * const app = await alchemy("my-app", {
 *   stateStore: (scope) =>
 *     new HetznerObjectStorageStateStore(scope, {
 *       region: "fsn1",
 *       accessKeyId: alchemy.secret(process.env.HETZNER_ACCESS_KEY_ID!),
 *       secretAccessKey: alchemy.secret(process.env.HETZNER_SECRET_ACCESS_KEY!),
 *     }),
 * });
 * ```
 */
export class HetznerObjectStorageStateStore implements StateStore {
  private client: AwsClient;
  private endpoint: string;
  private bucket: string;
  private prefix: string;
  private initialized = false;

  constructor(
    public readonly scope: Scope,
    private readonly options: HetznerObjectStorageStateStoreOptions,
  ) {
    const accessKeyId = Secret.unwrap(options.accessKeyId)!;
    const secretAccessKey = Secret.unwrap(options.secretAccessKey)!;

    this.client = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: options.region,
    });

    this.endpoint = `https://${options.region}.your-objectstorage.com`;
    this.bucket = options.bucketName ?? "alchemy-state";

    const scopePath = scope.chain.join("/");
    this.prefix = options.prefix
      ? `${options.prefix}${scopePath}/`
      : `alchemy/${scopePath}/`;
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    // Ensure bucket exists
    const headResp = await this.client.fetch(
      `${this.endpoint}/${this.bucket}`,
      { method: "HEAD" },
    );

    if (headResp.status === 404) {
      const createResp = await this.client.fetch(
        `${this.endpoint}/${this.bucket}`,
        { method: "PUT" },
      );
      if (!createResp.ok && createResp.status !== 409) {
        const body = await createResp.text();
        throw new Error(
          `Failed to create Hetzner state bucket: ${createResp.status} ${body}`,
        );
      }
    }

    this.initialized = true;
  }

  async deinit(): Promise<void> {
    // Don't delete bucket on deinit — only via explicit resource deletion
  }

  async list(): Promise<string[]> {
    await this.ensureInitialized();

    const keys: string[] = [];
    let continuationToken: string | undefined;

    do {
      const params = new URLSearchParams({
        "list-type": "2",
        prefix: this.prefix,
        "max-keys": "1000",
      });
      if (continuationToken) {
        params.set("continuation-token", continuationToken);
      }

      const resp = await this.client.fetch(
        `${this.endpoint}/${this.bucket}?${params}`,
        { method: "GET" },
      );

      if (!resp.ok) {
        const body = await resp.text();
        throw new Error(
          `Failed to list Hetzner bucket objects: ${resp.status} ${body}`,
        );
      }

      const xml = await resp.text();
      const parsed = parseListObjectsXml(xml);

      for (const key of parsed.keys) {
        const relKey = key.slice(this.prefix.length);
        keys.push(this.convertKeyFromStorage(relKey));
      }

      continuationToken = parsed.nextContinuationToken;
    } while (continuationToken);

    return keys;
  }

  async count(): Promise<number> {
    return (await this.list()).length;
  }

  async get(key: string): Promise<State | undefined> {
    await this.ensureInitialized();

    const resp = await this.client.fetch(
      `${this.endpoint}/${this.bucket}/${this.objectKey(key)}`,
      { method: "GET" },
    );

    if (resp.status === 404) return undefined;
    if (!resp.ok) {
      const body = await resp.text();
      throw new Error(
        `Failed to get Hetzner state object: ${resp.status} ${body}`,
      );
    }

    const state = (await deserialize(
      this.scope,
      JSON.parse(await resp.text()),
    )) as State;

    if (state.output === undefined) state.output = {} as any;
    state.output[ResourceScope] = this.scope;

    return state;
  }

  async getBatch(ids: string[]): Promise<Record<string, State>> {
    const result: Record<string, State> = {};
    await Promise.all(
      ids.map(async (id) => {
        const state = await this.get(id);
        if (state) result[id] = state;
      }),
    );
    return result;
  }

  async all(): Promise<Record<string, State>> {
    return this.getBatch(await this.list());
  }

  async set(key: string, value: State): Promise<void> {
    await this.ensureInitialized();

    const body = JSON.stringify(await serialize(this.scope, value), null, 2);
    const resp = await this.client.fetch(
      `${this.endpoint}/${this.bucket}/${this.objectKey(key)}`,
      {
        method: "PUT",
        body,
        headers: { "Content-Type": "application/json" },
      },
    );

    if (!resp.ok) {
      const respBody = await resp.text();
      throw new Error(
        `Failed to put Hetzner state object: ${resp.status} ${respBody}`,
      );
    }
  }

  async delete(key: string): Promise<void> {
    await this.ensureInitialized();

    const resp = await this.client.fetch(
      `${this.endpoint}/${this.bucket}/${this.objectKey(key)}`,
      { method: "DELETE" },
    );

    if (!resp.ok && resp.status !== 404) {
      const body = await resp.text();
      throw new Error(
        `Failed to delete Hetzner state object: ${resp.status} ${body}`,
      );
    }
  }

  private objectKey(key: string): string {
    return `${this.prefix}${this.convertKeyForStorage(key)}`;
  }

  private convertKeyForStorage(key: string): string {
    return key.replaceAll("/", ":");
  }

  private convertKeyFromStorage(key: string): string {
    return key.replaceAll(":", "/");
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.initialized) await this.init();
  }
}

function parseListObjectsXml(xml: string): {
  keys: string[];
  nextContinuationToken?: string;
} {
  const parser = new XMLParser({
    ignoreAttributes: true,
    parseTagValue: true,
    trimValues: true,
  });

  const parsed = parser.parse(xml);
  const result = parsed.ListBucketResult;
  if (!result) return { keys: [] };

  const contents = result.Contents;
  const items = contents
    ? Array.isArray(contents)
      ? contents
      : [contents]
    : [];

  const keys = items
    .map((item: any) => item.Key)
    .filter((k: any) => typeof k === "string");

  return {
    keys,
    nextContinuationToken: result.NextContinuationToken
      ? String(result.NextContinuationToken)
      : undefined,
  };
}
