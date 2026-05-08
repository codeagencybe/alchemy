import type { Secret } from "../secret.ts";
import { memoize } from "../util/memoize.ts";
import { safeFetch } from "../util/safe-fetch.ts";

const HETZNER_BASE_URL = "https://api.hetzner.cloud/v1";

/**
 * Options for Hetzner API requests
 */
export interface HetznerApiOptions {
  /**
   * Hetzner API token (overrides HETZNER_API_TOKEN env var)
   */
  apiToken?: Secret | string;

  /**
   * Base URL for Hetzner Cloud API
   *
   * @default https://api.hetzner.cloud/v1
   */
  baseUrl?: string;
}

/**
 * Creates a HetznerApi client instance
 */
export const createHetznerApi = memoize(
  async (options: HetznerApiOptions = {}) => {
    const token =
      (typeof options.apiToken === "string"
        ? options.apiToken
        : options.apiToken?.unencrypted) ?? process.env.HETZNER_API_TOKEN;

    if (!token) {
      throw new Error(
        "Hetzner API token is required. Provide it via the apiToken parameter or set the HETZNER_API_TOKEN environment variable.",
      );
    }

    return new HetznerApi({
      token,
      baseUrl: options.baseUrl,
    });
  },
  (options = {}) =>
    [
      typeof options.apiToken === "string"
        ? options.apiToken
        : options.apiToken?.unencrypted,
      options.baseUrl,
    ].join("|"),
);

/**
 * Hetzner Cloud API client
 */
export class HetznerApi {
  public readonly baseUrl: string;
  private readonly token: string;

  constructor(options: { token: string; baseUrl?: string }) {
    this.baseUrl = options.baseUrl ?? HETZNER_BASE_URL;
    this.token = options.token;
  }

  private async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      "Content-Type": "application/json",
      ...(init.headers as Record<string, string>),
    };

    return safeFetch(`${this.baseUrl}${path}`, { ...init, headers });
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
