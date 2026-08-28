import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it } from "vitest"

import {
  loadProviderVault,
  saveProviderVault,
  ProviderVaultError,
} from "./provider-vault"

const roots: string[] = []
const testKey = Buffer.alloc(32, 7).toString("base64")

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function paths() {
  const root = await mkdtemp(join(tmpdir(), "lhy-provider-vault-"))
  roots.push(root)
  return {
    vaultPath: join(root, "provider-connections.v1.enc.json"),
    keyPath: join(root, "provider-vault-key.dpapi"),
  }
}

describe("provider vault", () => {
  it("encrypts the complete registry and reloads it without writing the API key in plaintext", async () => {
    const target = await paths()
    const registry = {
      version: 1,
      activeBySlot: { image: "google-image" },
      connections: [{ id: "google-image", secret: "server-secret-value" }],
    }

    saveProviderVault(target, registry, {
      platform: "win32",
      env: { NODE_ENV: "test", LHY_PROVIDER_VAULT_TEST_KEY: testKey },
    })

    const raw = await readFile(target.vaultPath, "utf8")
    expect(raw).not.toContain("server-secret-value")
    expect(raw).not.toContain("google-image")
    expect(loadProviderVault(target, {
      platform: "win32",
      env: { NODE_ENV: "test", LHY_PROVIDER_VAULT_TEST_KEY: testKey },
    })).toEqual(registry)
  })

  it("protects a generated master key for the current Windows user and reuses it", async () => {
    const target = await paths()
    const protectedInputs: Buffer[] = []
    const protectForCurrentUser = (plain: Buffer) => {
      protectedInputs.push(Buffer.from(plain))
      return Buffer.from(plain).reverse()
    }
    const unprotectForCurrentUser = (protectedKey: Buffer) => Buffer.from(protectedKey).reverse()

    saveProviderVault(target, { version: 1, secret: "first-secret" }, {
      platform: "win32",
      env: { NODE_ENV: "production" },
      protectForCurrentUser,
      unprotectForCurrentUser,
    })
    const storedKey = await readFile(target.keyPath, "utf8")
    expect(storedKey).not.toContain(protectedInputs[0].toString("base64"))
    expect(loadProviderVault(target, {
      platform: "win32",
      env: { NODE_ENV: "production" },
      protectForCurrentUser,
      unprotectForCurrentUser,
    })).toEqual({ version: 1, secret: "first-secret" })
    expect(protectedInputs).toHaveLength(1)
  })

  it("refuses to persist secrets without Windows DPAPI instead of falling back to plaintext", async () => {
    const target = await paths()

    expect(() => saveProviderVault(target, { secret: "never-plaintext" }, {
      platform: "linux",
      env: { NODE_ENV: "production" },
    })).toThrow(ProviderVaultError)

    await expect(readFile(target.vaultPath, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
  })
})

