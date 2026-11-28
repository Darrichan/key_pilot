import { executeWinSealCore } from "@/lib/winseal-execute";
import { handleCorePost } from "@/lib/winseal-http";

export function POST(request: Request) {
  return handleCorePost(request, executeWinSealCore, "CORE_EXECUTE");
}
