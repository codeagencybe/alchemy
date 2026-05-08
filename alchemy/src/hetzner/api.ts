import type { Secret } from "../secret.ts";

/**
 * Options for Hetzner API authentication and endpoint configuration.
 */
export interface HetznerApiOptions {
  /**
   * Hetzner Cloud API token. Overrides HETZNER_API_TOKEN env var.
   */
  apiToken?: Secret;

  /**
   * Base URL for Hetzner Cloud API.
   * @default "https://api.hetzner.cloud/v1"
   */
  baseUrl?: string;
}

const DEFAULT_BASE_URL = "https://api.hetzner.cloud/v1";

export interface HetznerActionResponse {
  action: {
    id: number;
    status: "running" | "success" | "error";
    error?: { code: string; message: string };
  };
}

export class HetznerError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "HetznerError";
    this.status = status;
  }
}

/**
 * Minimal typed Hetzner REST client.
 */
export class HetznerApi {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(options: HetznerApiOptions = {}) {
    this.token =
      options.apiToken?.unencrypted ?? process.env.HETZNER_API_TOKEN ?? "";
    if (!this.token) {
      throw new Error(
        "Hetzner API token is required. Set HETZNER_API_TOKEN environment variable or provide apiToken option.",
      );
    }
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const init: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
    };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
    }

    const res = await fetch(url, init);

    if (res.status === 204) {
      return undefined as T;
    }

    const data = await res.json();

    if (!res.ok) {
      const msg =
        (data as any)?.error?.message ?? `Hetzner API error ${res.status}`;
      throw new HetznerError(msg, res.status);
    }

    return data as T;
  }

  get<T>(path: string) {
    return this.request<T>("GET", path);
  }

  post<T>(path: string, body?: unknown) {
    return this.request<T>("POST", path, body);
  }

  put<T>(path: string, body?: unknown) {
    return this.request<T>("PUT", path, body);
  }

  delete(path: string) {
    return this.request<void>("DELETE", path);
  }

  /**
   * Poll an action until it is no longer running.
   * Throws if the action ends in error.
   */
  async waitForAction(actionId: number, timeoutMs = 120_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let delay = 1_000;
    while (Date.now() < deadline) {
      const data = await this.get<{ action: { status: string; error?: { message: string } } }>(
        `/actions/${actionId}`,
      );
      if (data.action.status === "success") return;
      if (data.action.status === "error") {
        throw new Error(
          `Hetzner action ${actionId} failed: ${data.action.error?.message}`,
        );
      }
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 5_000);
    }
    throw new Error(`Hetzner action ${actionId} timed out after ${timeoutMs}ms`);
  }
}

export function createHetznerApi(options: HetznerApiOptions): HetznerApi {
  return new HetznerApi(options);
}
