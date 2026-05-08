# Hetzner Provider

Alchemy resources for [Hetzner Cloud](https://www.hetzner.com/cloud) — a European cloud provider offering VMs, block storage, networks, and more.

## Authentication

Set the `HETZNER_API_TOKEN` environment variable to your [Hetzner Cloud API token](https://docs.hetzner.cloud/#authentication), or pass `apiToken: alchemy.secret(process.env.HETZNER_API_TOKEN)` directly to each resource.

## Resources

- [Server](./server.ts) — Hetzner Cloud compute instance (VM)
- [Volume](./volume.ts) — Hetzner Cloud block storage volume

## Example Usage

```ts
import { alchemy } from "alchemy";
import { Server, Volume } from "alchemy/hetzner";

const app = await alchemy("my-hetzner-app");

const server = await Server("web", {
  serverType: "cx22",
  image: "ubuntu-24.04",
  location: "fsn1",
  labels: { env: "prod" },
});

const dataVolume = await Volume("data", {
  size: 50,
  server,
  format: "ext4",
  labels: { env: "prod" },
});

console.log("Server IP:", server.publicNet.ipv4?.ip);
console.log("Volume device:", dataVolume.linuxDevice);

await app.finalize();
```

## API Reference

- Hetzner Cloud API: https://docs.hetzner.cloud
- Servers: `POST /servers`, `PUT /servers/{id}`, `DELETE /servers/{id}`
- Volumes: `POST /volumes`, `PUT /volumes/{id}`, `DELETE /volumes/{id}`
- Volume actions: `/volumes/{id}/actions/{attach,detach,resize}`
