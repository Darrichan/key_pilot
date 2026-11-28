import { ApiError } from "./auth";
import { ensureDatabase } from "./database";

const Headers = { "Cache-Control": "no-store" };

export async function handleCorePost(request: Request, perform: (body: unknown) => Promise<object>, code: "CORE_GRANT" | "CORE_EXECUTE") {
  try {
    const limit = 8192;
    if (Number(request.headers.get("content-length")) > limit || !request.body) {
      throw new ApiError(400, "REQUEST_INVALID", "核心授权请求体无效");
    }
    const reader = request.body.getReader();
    const bytes = new Uint8Array(limit);
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.length > limit - length) {
          await reader.cancel();
          throw new ApiError(400, "REQUEST_INVALID", "核心授权请求体超出大小限制");
        }
        bytes.set(value, length);
        length += value.length;
      }
    } finally { reader.releaseLock(); }

    let body: unknown;
    try { body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length))); }
    catch { throw new ApiError(400, "REQUEST_INVALID", "核心授权请求体须为有效 JSON"); }

    await ensureDatabase();
    const data = await perform(body);
    return Response.json({ code: `${code}_OK`, data }, { headers: Headers });
  } catch (error) {
    if (error instanceof ApiError) return Response.json({ code: error.code, message: error.message }, { status: error.status, headers: Headers });
    return Response.json({ code: `${code}_FAILURE`, message: "核心服务暂时不可用" }, { status: 500, headers: Headers });
  }
}
