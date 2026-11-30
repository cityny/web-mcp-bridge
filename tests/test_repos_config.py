"""Pruebas de repos_config: añadir/quitar repos sin exponer tokens."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "server"))
import repos_config as rc  # noqa: E402

TOKEN = "github_pat_" + "A" * 30


def fails(fn, *a):
    try:
        fn(*a)
    except ValueError:
        return True
    return False


with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / "repos.json"
    assert rc.listing(path)["repos"] == []                       # no existe aún
    res = rc.apply_op(path, {"op": "add", "repo": "https://github.com/Me/App.git", "token": TOKEN})
    assert res["repos"] == [{"repo": "Me/App", "has_token": True, "hint": "AAAA"}]
    assert TOKEN not in json.dumps(res)                          # el token nunca sale
    assert json.loads(path.read_text())["repos"]["Me/App"] == TOKEN
    rc.apply_op(path, {"op": "add", "repo": "me/app", "token": "github_pat_" + "B" * 30})   # mismo repo → reemplaza
    assert len(rc.listing(path)["repos"]) == 1 and rc.listing(path)["repos"][0]["hint"] == "BBBB"
    # conserva otras claves y entradas con objeto
    data = json.loads(path.read_text())
    data["workspace"] = "C:/w"
    data["repos"]["x/y"] = {"token": TOKEN, "path": "C:/y"}
    path.write_text(json.dumps(data))
    rc.apply_op(path, {"op": "add", "repo": "x/y", "token": "github_pat_" + "C" * 30})
    out = json.loads(path.read_text())
    assert out["workspace"] == "C:/w" and out["repos"]["x/y"]["path"] == "C:/y" and out["repos"]["x/y"]["token"].endswith("C")
    assert path.with_name("repos.json.bak").exists()
    rc.apply_op(path, {"op": "remove", "repo": "ME/APP"})
    assert [r["repo"] for r in rc.listing(path)["repos"]] == ["x/y"]
    assert fails(rc.apply_op, path, {"op": "remove", "repo": "no/existe"})
    assert fails(rc.apply_op, path, {"op": "add", "repo": "mal nombre", "token": TOKEN})
    assert fails(rc.apply_op, path, {"op": "add", "repo": "a/b", "token": "corto"})
    assert fails(rc.apply_op, path, {"op": "add", "repo": "a/b", "token": "con espacios " + "a" * 30})
    assert fails(rc.apply_op, path, {"op": "borrar", "repo": "a/b"})

    class Cfg:
        command = ["python", "C:/m/repo-github-mcp/repo_mcp.py"]
    assert rc.find_repos_json([Cfg()]) == Path("C:/m/repo-github-mcp/repos.json")
print("OK repos_config")
