import type { Secret } from "../secret.ts";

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

export class HetznerApiError extends Error {
  constructor(
    public readonly method: string,
    public readonly url: string,
    public readonly status: number,
    public readonly body: unknown,
  ) {
    const msg =
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as any).error?.message === "string"
        ? (body as any).error.message
        : JSON.stringify(body);
    super(`Hetzner API ${method} ${url} failed (${status}): ${msg}`);
  }
}

export interface HetznerApi {
  get(path: string): Promise<any>;
  post(path: string, body: unknown): Promise<any>;
  put(path: string, body: unknown): Promise<any>;
  delete(path: string): Promise<boolean>;
}

export function createHetznerApi(options: HetznerApiOptions): HetznerApi {
  const apiToken =
    options.apiToken?.unencrypted ?? process.env.HETZNER_API_TOKEN;
  if (!apiToken) {
    throw new Error(
      "Hetzner API token is required. Set HETZNER_API_TOKEN environment variable or provide apiToken option.",
    );
  }
  const baseUrl = options.baseUrl ?? "https://api.hetzner.cloud/v1";

  async function request(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<any> {
    const url = `${baseUrl}${path}`;
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (response.status === 204) {
      return null;
    }

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new HetznerApiError(method, url, response.status, data);
    }

    return data;
  }

  return {
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body),
    put: (path, body) => request("PUT", path, body),
    async delete(path) {
      const url = `${baseUrl}${path}`;
      const response = await fetch(url, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${apiToken}` },
      });
      if (response.status === 404) return false;
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new HetznerApiError("DELETE", url, response.status, data);
      }
      return true;
    },
  };
}
