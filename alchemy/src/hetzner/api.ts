import type { Secret } from "../secret.ts";
import { withExponentialBackoff } from "../util/retry.ts";
import { safeFetch } from "../util/safe-fetch.ts";

export interface HetznerApiOptions {
  apiToken?: Secret;
}

export class HetznerApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code: string) {
    super(`Hetzner API error (${status}): ${message}`);
    this.status = status;
    this.code = code;
  }
}

export function createHetznerApi(options: HetznerApiOptions = {}): HetznerApi {
  const apiToken =
    options.apiToken?.unencrypted ?? process.env.HCLOUD_TOKEN;
  if (!apiToken) {
    throw new Error(
      "Hetzner Cloud API token is required. Set HCLOUD_TOKEN environment variable or provide apiToken option.",
    );
  }
  return new HetznerApi(apiToken);
}

export class HetznerApi {
  private readonly baseUrl = "https://api.hetzner.cloud/v1";
  private readonly token: string;

  constructor(token: string) {
    this.token = token;
  }

  private async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.token}`,
      ...((init.headers as Record<string, string>) ?? {}),
    };

    return withExponentialBackoff(
      async () => {
        const response = await safeFetch(`${this.baseUrl}${path}`, {
          ...init,
          headers,
        });
        if (response.status === 429) {
          const data: any = await response.json();
          throw new TooManyRequestsError(
            data.error?.message ?? response.statusText,
          );
        }
        if (response.status >= 500) {
          throw new InternalError(response.statusText);
        }
        if (!response.ok) {
          const data: any = await response.json();
          throw new HetznerApiError(
            response.status,
            data.error?.message ?? response.statusText,
            data.error?.code ?? "unknown",
          );
        }
        return response;
      },
      (error) =>
        error instanceof TooManyRequestsError || error instanceof InternalError,
    );
  }

  async get(path: string, init: RequestInit = {}): Promise<Response> {
    return this.fetch(path, { ...init, method: "GET" });
  }

  async post(path: string, body?: unknown, init: RequestInit = {}): Promise<Response> {
    return this.fetch(path, {
      ...init,
      method: "POST",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async put(path: string, body?: unknown, init: RequestInit = {}): Promise<Response> {
    return this.fetch(path, {
      ...init,
      method: "PUT",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async delete(path: string, init: RequestInit = {}): Promise<Response> {
    return this.fetch(path, { ...init, method: "DELETE" });
  }
}

class InternalError extends Error {}

class TooManyRequestsError extends Error {}
