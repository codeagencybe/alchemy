import type { Secret } from "../secret.ts";
import { safeFetch } from "../util/safe-fetch.ts";

/**
 * Options for Hetzner Cloud API requests
 */
export interface HetznerApiOptions {
  /**
   * Hetzner Cloud API token (overrides HETZNER_API_TOKEN env var)
   */
  apiToken?: Secret;

  /**
   * Base URL for Hetzner Cloud API
   * @default https://api.hetzner.cloud/v1
   */
  baseUrl?: string;
}

/**
 * Hetzner Cloud API error
 */
export class HetznerError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "HetznerError";
    this.status = status;
    this.code = code;
    Object.setPrototypeOf(this, HetznerError.prototype);
  }
}

/**
 * Minimal Hetzner Cloud REST API client
 */
export class HetznerApi {
  readonly baseUrl: string;
  readonly apiToken: string;

  constructor(options: HetznerApiOptions = {}) {
    this.baseUrl = options.baseUrl ?? "https://api.hetzner.cloud/v1";
    this.apiToken =
      options.apiToken?.unencrypted ?? process.env.HETZNER_API_TOKEN ?? "";

    if (!this.apiToken) {
      throw new Error(
        "Hetzner API token is required. Set HETZNER_API_TOKEN environment variable or provide apiToken option.",
      );
    }
  }

  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    return safeFetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiToken}`,
        ...(init.headers as Record<string, string>),
      },
    });
  }

  async get(path: string): Promise<Response> {
    return this.fetch(path, { method: "GET" });
  }

  async post(path: string, body: unknown): Promise<Response> {
    return this.fetch(path, { method: "POST", body: JSON.stringify(body) });
  }

  async put(path: string, body: unknown): Promise<Response> {
    return this.fetch(path, { method: "PUT", body: JSON.stringify(body) });
  }

  async delete(path: string): Promise<Response> {
    return this.fetch(path, { method: "DELETE" });
  }
}

/**
 * Extract result from Hetzner API response, throwing HetznerError on failure.
 * @internal
 */
export async function extractHetznerResult<T>(
  label: string,
  promise: Promise<Response>,
): Promise<T> {
  const response = await promise.catch((cause) => {
    throw new Error(`Failed to ${label}: Failed to fetch`, { cause });
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const json = (await response.json().catch(() => {
    throw new Error(
      `Failed to ${label} (${response.status}): The API returned an invalid response`,
    );
  })) as { error?: { code: string; message: string } } & T;

  if (!response.ok) {
    const err = json.error;
    throw new HetznerError(
      `Failed to ${label} (${response.status}): ${err?.message ?? response.statusText}`,
      response.status,
      err?.code ?? String(response.status),
    );
  }

  return json;
}
