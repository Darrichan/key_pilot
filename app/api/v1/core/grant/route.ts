import { issueWinSealGrant } from "@/lib/winseal-grant";
import { handleCorePost } from "@/lib/winseal-http";

export function POST(request: Request) {
  return handleCorePost(request, issueWinSealGrant, "CORE_GRANT");
}
