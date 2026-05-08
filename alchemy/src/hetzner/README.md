# Hetzner Provider

Alchemy provider for [Hetzner Cloud](https://www.hetzner.com/cloud) and [Hetzner DNS](https://www.hetzner.com/dns-console).

## Authentication

### Cloud API (`HCLOUD_TOKEN`)

All Cloud resources use the Hetzner Cloud API (`https://api.hetzner.cloud/v1`).

```bash
export HCLOUD_TOKEN=your-token-here
```

Or pass via options:

```ts
import { createHetznerApi } from "alchemy/hetzner";

const api = createHetznerApi({ apiToken: secret("token") });
```

### DNS API (`HETZNER_DNS_API_TOKEN`)

DNS resources use the Hetzner DNS API (`https://dns.hetzner.com/api/v1`).

```bash
export HETZNER_DNS_API_TOKEN=your-dns-token-here
```

Or pass via options:

```ts
import { createHetznerDnsApi } from "alchemy/hetzner";

const dnsApi = createHetznerDnsApi({ apiToken: secret("dns-token") });
```

## API Clients

### `HetznerApi` (Cloud)

- Base URL: `https://api.hetzner.cloud/v1`
- Auth: `Authorization: Bearer <token>`
- Error class: `HetznerApiError` (status, message, code from response body)
- Retries 429 and 5xx with exponential backoff

### `HetznerDnsApi`

- Base URL: `https://dns.hetzner.com/api/v1`
- Auth: `Auth-API-Token: <token>`
- Error class: `HetznerDnsApiError`
- Retries 429 and 5xx with exponential backoff

## Resources

Resources will be added to this provider incrementally. Each resource is exported from `index.ts`.

Planned resources (based on design spec):

**Cloud:**
- Server
- Network / Subnet
- Firewall
- LoadBalancer
- Volume
- SSHKey
- PlacementGroup
- FloatingIP / PrimaryIP

**DNS:**
- Zone
- Record

## References

- Hetzner Cloud API: https://docs.hetzner.cloud/reference/cloud
- Hetzner DNS API: https://dns.hetzner.com/api/v1
