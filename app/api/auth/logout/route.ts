import { jsonError, requireAdmin } from "@/lib/auth";
import { clearSessionCookie, logoutAdmin } from "@/lib/admin-auth";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    await logoutAdmin(request);
    return Response.json({ ok: true }, { headers: { "set-cookie": clearSessionCookie(request), "cache-control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
