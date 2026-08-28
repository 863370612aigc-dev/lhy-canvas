import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { spawnSync } from "node:child_process"

const VAULT_VERSION = 1
const AAD = Buffer.from("LHY Canvas provider connections v1", "utf8")

type VaultPaths = {
  readonly vaultPath: string
  readonly keyPath: string
}

type VaultEnvironment = Record<string, string | undefined>

type ProviderVaultOptions = {
  readonly platform?: NodeJS.Platform
  readonly env?: VaultEnvironment
  readonly protectForCurrentUser?: (plain: Buffer) => Buffer
  readonly unprotectForCurrentUser?: (protectedKey: Buffer) => Buffer
}

type EncryptedEnvelope = {
  readonly version: 1
  readonly iv: string
  readonly tag: string
  readonly ciphertext: string
}

export class ProviderVaultError extends Error {
  constructor(
    readonly code:
      | "unsupported-platform"
      | "dpapi-failed"
      | "invalid-master-key"
      | "invalid-vault"
      | "missing-master-key",
    message: string,
  ) {
    super(message)
    this.name = "ProviderVaultError"
  }
}

function atomicWrite(path: string, value: string) {
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`
  writeFileSync(temporary, value, { encoding: "utf8", mode: 0o600 })
  renameSync(temporary, path)
}

function runDpapi(operation: "protect" | "unprotect", input: Buffer): Buffer {
  const method = operation === "protect" ? "Protect" : "Unprotect"
  const script = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$encoded=[Console]::In.ReadToEnd().Trim()",
    "$bytes=[Convert]::FromBase64String($encoded)",
    `$result=[System.Security.Cryptography.ProtectedData]::${method}($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)`,
    "[Console]::Out.Write([Convert]::ToBase64String($result))",
  ].join(";")
  const result = spawnSync("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], {
    input: input.toString("base64"),
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  })
  if (result.status !== 0 || !result.stdout.trim()) {
    throw new ProviderVaultError("dpapi-failed", "Windows 本机密钥库不可用")
  }
  try {
    return Buffer.from(result.stdout.trim(), "base64")
  } catch {
    throw new ProviderVaultError("dpapi-failed", "Windows 本机密钥库返回了无效数据")
  }
}

function testMasterKey(env: VaultEnvironment): Buffer | null {
  if (env.NODE_ENV !== "test" || !env.LHY_PROVIDER_VAULT_TEST_KEY) return null
  const key = Buffer.from(env.LHY_PROVIDER_VAULT_TEST_KEY, "base64")
  if (key.length !== 32) {
    throw new ProviderVaultError("invalid-master-key", "测试密钥必须是 32 字节 Base64")
  }
  return key
}

function masterKey(paths: VaultPaths, options: ProviderVaultOptions, allowCreate: boolean): Buffer {
  const env = options.env ?? process.env
  const injected = testMasterKey(env)
  if (injected) return injected
  const platform = options.platform ?? process.platform
  if (platform !== "win32") {
    throw new ProviderVaultError("unsupported-platform", "当前平台不支持 Windows 本机加密存储")
  }
  const protect = options.protectForCurrentUser ?? ((plain: Buffer) => runDpapi("protect", plain))
  const unprotect = options.unprotectForCurrentUser ?? ((protectedKey: Buffer) => runDpapi("unprotect", protectedKey))

  if (existsSync(paths.keyPath)) {
    const protectedKey = Buffer.from(readFileSync(paths.keyPath, "utf8").trim(), "base64")
    const key = unprotect(protectedKey)
    if (key.length !== 32) {
      throw new ProviderVaultError("invalid-master-key", "Windows 本机密钥长度不正确")
    }
    return key
  }
  if (!allowCreate) {
    throw new ProviderVaultError("missing-master-key", "加密连接存在，但本机解密密钥缺失")
  }

  const key = randomBytes(32)
  const protectedKey = protect(key)
  atomicWrite(paths.keyPath, protectedKey.toString("base64"))
  return key
}

function parseEnvelope(raw: string): EncryptedEnvelope {
  try {
    const parsed = JSON.parse(raw) as Partial<EncryptedEnvelope>
    if (
      parsed.version !== VAULT_VERSION ||
      typeof parsed.iv !== "string" ||
      typeof parsed.tag !== "string" ||
      typeof parsed.ciphertext !== "string"
    ) throw new Error("invalid")
    return parsed as EncryptedEnvelope
  } catch {
    throw new ProviderVaultError("invalid-vault", "模型连接加密文件格式不正确")
  }
}

export function saveProviderVault(paths: VaultPaths, value: unknown, options: ProviderVaultOptions = {}) {
  const key = masterKey(paths, options, true)
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  cipher.setAAD(AAD)
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ])
  const envelope: EncryptedEnvelope = {
    version: VAULT_VERSION,
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  }
  atomicWrite(paths.vaultPath, JSON.stringify(envelope))
}

export function loadProviderVault<T>(paths: VaultPaths, options: ProviderVaultOptions = {}): T | null {
  if (!existsSync(paths.vaultPath)) return null
  const envelope = parseEnvelope(readFileSync(paths.vaultPath, "utf8"))
  try {
    const key = masterKey(paths, options, false)
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"))
    decipher.setAAD(AAD)
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"))
    const plain = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")),
      decipher.final(),
    ])
    return JSON.parse(plain.toString("utf8")) as T
  } catch (error) {
    if (error instanceof ProviderVaultError) throw error
    throw new ProviderVaultError("invalid-vault", "无法使用当前 Windows 用户解密模型连接")
  }
}

