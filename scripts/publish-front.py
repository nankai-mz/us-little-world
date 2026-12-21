"""Publish a hosted web release via the restricted SSH endpoint."""
import argparse
import hashlib
import io
import json
import pathlib
import subprocess
import tempfile
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
CONFIG = pathlib.Path.home() / ".ssh"
ORIGIN = "https://zhenyue.ltd"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def rpc(command, data=b""):
    args = ["ssh", "-F", "none", "-T", "-o", "BatchMode=yes",
            "-o", "IdentitiesOnly=yes", "-o", "StrictHostKeyChecking=yes",
            "-o", "ConnectTimeout=12", "-o", "ServerAliveInterval=15",
            "-o", 'UserKnownHostsFile="' + (CONFIG / "us-web.hosts").as_posix() + '"',
            "-i", str(CONFIG / "us-web"), "root@8.152.210.72", command]
    return subprocess.run(args, input=data, stdout=subprocess.PIPE, check=True,
                          timeout=300).stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["status", "check", "publish", "verify"])
    parser.add_argument("package", nargs="?", type=pathlib.Path)
    parser.add_argument("--sha256")
    args = parser.parse_args()
    if args.action == "status":
        print(rpc("status").decode().strip())
        return
    if not args.package:
        parser.error("package required")
    data = args.package.read_bytes()
    digest = sha(data)
    if args.action == "publish" and args.sha256 != digest:
        parser.error("pass --sha256 with the approved package digest")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        manifest = archive.read("manifest.json")
        files = json.loads(manifest)["files"]
        for name, expected in files.items():
            if sha(archive.read(name)) != expected:
                raise ValueError(name)
        if "津ICP备2026016925号-2" not in archive.read("dist/index.html").decode():
            raise ValueError("missing filing")
    print(digest, len(files), "files checked", flush=True)
    if args.action == "check":
        return
    if args.action == "publish":
        current = json.loads(rpc("status"))
        if current["server"] != files["server.mjs"]:
            raise ValueError("backend mismatch")
        frontend = {k: v for k, v in files.items() if k.startswith("dist/")}
        if current["frontend"] != sha(json.dumps(frontend, sort_keys=True).encode()):
            print(rpc("publish " + current["revision"] + " " + digest, data).decode())
    with tempfile.TemporaryDirectory() as tmp:
        folder = pathlib.Path(tmp)
        (folder / "manifest.json").write_bytes(manifest)
        checker = folder / "scripts/check-web-origin.mjs"
        checker.parent.mkdir()
        checker.write_bytes((ROOT / "scripts/check-web-origin.mjs").read_bytes())
        subprocess.run(["node", str(checker), ORIGIN], check=True, timeout=180)


if __name__ == "__main__":
    main()
