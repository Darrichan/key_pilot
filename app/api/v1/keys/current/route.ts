import { jsonError } from "@/lib/auth";
import { ensureDatabase } from "@/lib/database";
import { getSigningKey } from "@/lib/crypto";

export async function GET() {
  try {
    await ensureDatabase();
    const key = await getSigningKey();
    return Response.json({ code: "KEY_OK", data: { key_id: key.id, algorithm: "ES256", public_key: JSON.parse(key.public_jwk) } }, { headers: { "cache-control": "public, max-age=300" } });
  } catch (error) { return jsonError(error); }
}
