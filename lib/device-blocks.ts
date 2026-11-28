import { ApiError } from "./auth";
import { first } from "./database";

// Queries using this predicate alias the enrolled device as d.
export const DeviceBlockMatches = `b.project_id = d.project_id AND (b.installation_id = d.installation_id
  OR (b.key_x = json_extract(d.public_key_jwk, '$.x') AND b.key_y = json_extract(d.public_key_jwk, '$.y')))`;
export const DeviceIsBlocked = `EXISTS(SELECT 1 FROM project_device_blocks b WHERE ${DeviceBlockMatches})`;

export async function requireDeviceNotBlocked(projectId: string, installationId: string, key: JsonWebKey) {
  const block = await first<{ id: string }>(`SELECT id FROM project_device_blocks WHERE project_id = ?
    AND (installation_id = ? OR (key_x = ? AND key_y = ?)) LIMIT 1`, projectId, installationId, key.x ?? null, key.y ?? null);
  if (block) throw new ApiError(403, "DEVICE_BLOCKED", "该设备已在当前项目封禁");
}
