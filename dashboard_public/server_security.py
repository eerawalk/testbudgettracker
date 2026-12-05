"""Security policy for files served by the local dashboard HTTP server."""
from pathlib import PurePosixPath
from urllib.parse import unquote


EXACT_STATIC_PATHS = {
    "/",
    "/index.html",
    "/dashboard-style.css",
    "/mobile.css",
    "/portfolio_data.json",
    "/xtb_tampermonkey_sync.user.js",
}


def is_safe_static_request_path(request_path: str) -> bool:
    """Return True only for public assets intentionally used by the UI."""
    if not isinstance(request_path, str):
        return False
    try:
        decoded = unquote(request_path, errors="strict")
    except (UnicodeDecodeError, ValueError):
        return False
    if not decoded.startswith("/") or "\x00" in decoded or "\\" in decoded:
        return False

    parts = PurePosixPath(decoded).parts
    if any(part in {".", ".."} or part.startswith(".") for part in parts[1:]):
        return False
    if decoded in EXACT_STATIC_PATHS:
        return True

    relative_parts = parts[1:]
    if len(relative_parts) == 2 and relative_parts[0] == "js":
        return relative_parts[1].endswith(".js")
    if len(relative_parts) == 3 and relative_parts[:2] in {("js", "core"), ("js", "modules")}:
        return relative_parts[2].endswith(".js")
    if len(relative_parts) == 2 and relative_parts[0] == "research":
        return relative_parts[1].endswith(".md")
    if len(relative_parts) == 2 and relative_parts[0] == "money_manager":
        return relative_parts[1].endswith(".xlsx")
    return False
