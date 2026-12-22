export const MIN_PASSWORD_LENGTH = 6;

const PBKDF2_ALGORITHM = "pbkdf2-sha256";
const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_BIT_LENGTH = 256;

const encoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 !== 0) {
    throw new Error("Invalid hex string");
  }
  const buffer = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    DERIVED_KEY_BIT_LENGTH,
  );
  return new Uint8Array(derivedBits);
}

export interface PasswordHashResult {
  readonly hash: string;
  readonly salt: string;
}

export async function hashPassword(password: string): Promise<PasswordHashResult> {
  const saltBuffer = new ArrayBuffer(SALT_BYTE_LENGTH);
  const saltBytes = new Uint8Array(saltBuffer);
  crypto.getRandomValues(saltBytes);
  const derived = await deriveKey(password, saltBytes, PBKDF2_ITERATIONS);
  return {
    hash: `${PBKDF2_ALGORITHM}$${PBKDF2_ITERATIONS}$${bytesToHex(derived)}`,
    salt: bytesToHex(saltBytes),
  };
}

export async function verifyPassword(
  password: string,
  storedHash: string,
  storedSalt: string,
): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 3) {
    return false;
  }
  const [algorithm, iterationsRaw, expectedHex] = parts;
  if (algorithm !== PBKDF2_ALGORITHM || !iterationsRaw || !expectedHex) {
    return false;
  }
  const iterations = Number.parseInt(iterationsRaw, 10);
  if (!Number.isInteger(iterations) || iterations <= 0) {
    return false;
  }

  try {
    const saltBytes = hexToBytes(storedSalt);
    const expectedBytes = hexToBytes(expectedHex);
    const actualBytes = await deriveKey(password, saltBytes, iterations);
    return constantTimeEqual(actualBytes, expectedBytes);
  } catch {
    return false;
  }
}
