import { env } from "cloudflare:workers";
import { ApiError } from "./auth";
import { consumeRateLimit } from "./database";
import { requireTrustedSession } from "./license-api";
import { authenticateCoreRequest, checkCoreAccess, consumeCoreNonce, decodeWinSeal, findCoreRelease, requireCoreRequest } from "./winseal-access";

const HeaderBytes = 40;
const TagBytes = 16;
const MaximumCodeBytes = 8192;
const MaximumStack = 32;
const Zero = BigInt(0);
const One = BigInt(1);

function invalidProgram(): never {
  throw new ApiError(503, "CORE_CONFIGURATION_INVALID", "核心发布配置无效");
}

async function openProgram(packageSecrets: readonly string[], encodedKey: string, expectedSha256: string, argumentCount: number) {
  const encodedPackage = packageSecrets.map((name) => {
    const secret = env[name];
    if (typeof secret !== "string" || !secret || secret.length > 4096) return invalidProgram();
    return secret;
  }).join("");
  try {
    const pack = decodeWinSeal(encodedPackage);
    const header = new DataView(pack.buffer);
    const codeBytes = pack.length - HeaderBytes - TagBytes;
    const format = new TextDecoder().decode(pack.subarray(0, 8));
    const validFormat = format === "WSCLOUD1" ? pack[8] === argumentCount : format === "WSCORE1\0";
    if (codeBytes < 1 || codeBytes > MaximumCodeBytes || !validFormat ||
        header.getUint32(36, true) !== codeBytes) return invalidProgram();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", pack));
    if (Array.from(digest, (value) => value.toString(16).padStart(2, "0")).join("") !== expectedSha256) return invalidProgram();

    const key = decodeWinSeal(encodedKey);
    try {
      if (key.length !== 32) return invalidProgram();
      const cipher = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: pack.subarray(24, 36),
        additionalData: pack.subarray(0, HeaderBytes), tagLength: 128 }, cipher, pack.subarray(HeaderBytes));
      return new Uint8Array(plaintext);
    } finally {
      key.fill(0);
    }
  } catch {
    return invalidProgram();
  }
}

function evaluate(program: Uint8Array, args: readonly bigint[]) {
  const code = new DataView(program.buffer, program.byteOffset, program.byteLength);
  const stack: bigint[] = [];
  const pop = () => stack.pop() ?? invalidProgram();
  let cursor = 0;
  while (cursor < program.length) {
    const opcode = code.getUint8(cursor++);
    switch (opcode) {
      case 1:
        if (program.length - cursor < 8) return invalidProgram();
        stack.push(code.getBigInt64(cursor, true));
        cursor += 8;
        break;
      case 2: {
        if (cursor >= program.length) return invalidProgram();
        const index = code.getUint8(cursor++);
        if (index >= args.length) return invalidProgram();
        stack.push(args[index]);
        break;
      }
      case 3: case 4: case 5: case 6: case 7: {
        const right = pop();
        const left = pop();
        if (opcode === 3) stack.push(BigInt.asIntN(64, left + right));
        if (opcode === 4) stack.push(BigInt.asIntN(64, left - right));
        if (opcode === 5) stack.push(BigInt.asIntN(64, left * right));
        if (opcode === 6) stack.push(left === right ? One : Zero);
        if (opcode === 7) stack.push(left < right ? One : Zero);
        break;
      }
      case 8: {
        const whenFalse = pop();
        const whenTrue = pop();
        stack.push(pop() !== Zero ? whenTrue : whenFalse);
        break;
      }
      case 9: {
        const result = pop();
        if (stack.length || cursor !== program.length) return invalidProgram();
        return result;
      }
      default: return invalidProgram();
    }
    if (stack.length > MaximumStack) return invalidProgram();
  }
  return invalidProgram();
}

export async function executeWinSealCore(value: unknown) {
  const body = requireCoreRequest(value);
  const { arguments: encodedArgs } = value as { arguments?: unknown };
  if (!Array.isArray(encodedArgs) || encodedArgs.length > 32) {
    throw new ApiError(400, "CORE_ARGUMENTS", "核心参数须为有符号 64 位整数数组");
  }
  const args = encodedArgs.map((argument) => {
    if (typeof argument === "string" && /^(?:0|-?[1-9][0-9]{0,18})$/.test(argument)) {
      const parsed = BigInt(argument);
      if (BigInt.asIntN(64, parsed) === parsed) return parsed;
    }
    throw new ApiError(400, "CORE_ARGUMENTS", "核心参数须为规范格式的有符号 64 位整数");
  });
  const session = await authenticateCoreRequest(body, "KEYPILOT-WINSEAL-EXECUTE-V1", encodedArgs);
  const release = findCoreRelease(body, "server");
  if (args.length !== release.argument_count) throw new ApiError(400, "CORE_ARGUMENTS", "核心参数数量不匹配");
  checkCoreAccess(session, release.entitlement, Math.floor(Date.now() / 1000));
  if (!await consumeRateLimit(`winseal-execute:${session.license_id}`, 60, 60)) {
    throw new ApiError(429, "RATE_LIMITED", "当前卡密的云端核心请求过于频繁");
  }
  await consumeCoreNonce(session, body.nonce);

  const code = await openProgram(release.package_secrets, release.content_key, body.core_sha256, release.argument_count);
  try {
    const current = await requireTrustedSession(body.project_id, body.session_id);
    checkCoreAccess(current, release.entitlement, Math.floor(Date.now() / 1000));
    return { result: evaluate(code, args).toString() };
  } finally {
    code.fill(0);
  }
}
