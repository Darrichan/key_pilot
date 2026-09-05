import { jsonError, requireAdmin } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    const user = await requireAdmin(request);
    return Response.json({ authenticated: true, user }, { headers: { "cache-control": "no-store" } });
  } catch (error) { return jsonError(error); }
}
