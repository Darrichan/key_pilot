"""Merge one staged WinSeal release into a private Worker dotenv file."""
import base64
import json
import re
import sys
from pathlib import Path

NAME = "WINSEAL_CORE_RELEASES"
FIELDS = {"project_id", "app_id", "core_sha256", "entitlement", "mode", "content_key", "issuer_pkcs8"}


def valid_encoding(value, expected_length=None):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        return False
    decoded = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    return expected_length is None or len(decoded) == expected_length


def identity(release):
    return tuple(release[field] for field in ("project_id", "app_id", "core_sha256"))


def merge(env_path, registration_path):
    release = json.loads(registration_path.read_text())
    if (not isinstance(release, dict) or set(release) != FIELDS
            or not all(isinstance(value, str) for value in release.values())
            or not all(re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) for value in identity(release)[:2])
            or not re.fullmatch("[a-f0-9]{64}", release["core_sha256"])
            or not re.fullmatch("[A-Za-z0-9:_-]{1,128}", release["entitlement"])
            or release["mode"] != "device"
            or not valid_encoding(release["content_key"], 32)
            or not valid_encoding(release["issuer_pkcs8"])):
        raise ValueError("Invalid release registration")

    kept = []
    registry = []
    seen = False
    for line in env_path.read_text().splitlines(keepends=True):
        match = re.fullmatch(r"\s*(?:export\s+)?" + NAME + r"\s*=\s*(.*?)\s*", line)
        if not match:
            kept.append(line)
            continue
        if seen:
            raise ValueError("Duplicate release registry")
        seen = True
        value = match[1]
        if len(value) >= 2 and value[0] in "'\"" and value[-1] == value[0]:
            value = value[1:-1]
        registry = json.loads(value)
        if not isinstance(registry, list) or not all(isinstance(item, dict) for item in registry):
            raise ValueError("Invalid release registry")

    matching = [item for item in registry if identity(item) == identity(release)]
    if matching and matching != [release]:
        raise ValueError("Release ID is already registered with different settings")
    if not matching:
        registry.append(release)
    text = "".join(kept).rstrip("\r\n")
    encoded = json.dumps(registry, ensure_ascii=True, separators=(",", ":")).replace("'", r"\u0027")
    env_path.write_text(f"{text}\n{NAME}='{encoded}'\n")


if __name__ == "__main__":
    try:
        merge(Path(sys.argv[1]), Path(sys.argv[2]))
    except (OSError, KeyError, TypeError, ValueError):
        # GitHub Actions logs are public. Never print values or exception inputs.
        sys.exit("Could not validate or merge the WinSeal release registration.")
