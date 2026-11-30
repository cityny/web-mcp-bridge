"""repos.json de repo-github-mcp: listar, añadir y quitar repos sin exponer nunca los tokens.

El archivo vive junto a repo_mcp.py (se localiza por los argumentos del MCP configurado en el puente).
La extensión solo recibe nombre y una pista del token (últimos 4 caracteres), jamás el token.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
TOKEN_RE = re.compile(r"^[A-Za-z0-9_\-]{20,255}$")


def find_repos_json(configs) -> Path | None:
    """repos.json junto al repo_mcp.py de cualquiera de los MCP configurados."""
    for cfg in configs:
        for arg in cfg.command:
            if Path(arg).name.lower() == "repo_mcp.py":
                return Path(arg).with_name("repos.json")
    return None


def _read(path: Path) -> dict:
    if not path.exists():
        return {"repos": {}}
    data = json.loads(path.read_text(encoding="utf-8-sig") or "{}")
    if not isinstance(data, dict):
        raise ValueError("repos.json no es un objeto JSON")
    if not isinstance(data.get("repos"), dict):
        data["repos"] = {}
    return data


def _token_of(value) -> str:
    return value if isinstance(value, str) else str((value or {}).get("token") or "")


def listing(path: Path) -> dict:
    data = _read(path)
    rows = []
    for name, value in data["repos"].items():
        token = _token_of(value)
        rows.append({"repo": name, "has_token": bool(token), "hint": token[-4:] if len(token) > 8 else ""})
    return {"path": str(path), "workspace": data.get("workspace", ""), "repos": rows}


def _save(path: Path, data: dict) -> None:
    if path.exists():
        path.with_name(path.name + ".bak").write_text(path.read_text(encoding="utf-8-sig"), encoding="utf-8")
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, path)


def apply_op(path: Path, request: dict) -> dict:
    """op = add (repo + token; sobrescribe el token si ya existe), remove (repo). Lanza ValueError si no es válido."""
    op = request.get("op")
    name = str(request.get("repo") or "").strip().removeprefix("https://github.com/").removesuffix(".git").strip("/")
    if not NAME_RE.match(name):
        raise ValueError("el repo debe ser usuario/nombre")
    data = _read(path)
    key = next((k for k in data["repos"] if k.lower() == name.lower()), None)
    if op == "add":
        token = str(request.get("token") or "").strip()
        if not TOKEN_RE.match(token):
            raise ValueError("el token no parece válido (sin espacios, 20 caracteres o más)")
        if key is not None and isinstance(data["repos"][key], dict):
            data["repos"][key]["token"] = token
        else:
            data["repos"].pop(key, None) if key else None
            data["repos"][name] = token
    elif op == "remove":
        if key is None:
            raise ValueError(f"{name} no está en repos.json")
        del data["repos"][key]
    else:
        raise ValueError("operación desconocida")
    _save(path, data)
    return listing(path)
