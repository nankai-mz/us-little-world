"""Forced command for one site's static releases. Run with /usr/bin/python3 -I."""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import zipfile

BASE = Path("/opt/us-web")
CURRENT = BASE / "current"
RELEASES = BASE / "releases"
SITE = "https://zhenyue.ltd"
MAX = 32 * 1024 * 1024


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(ok):
    if not ok:
        raise ValueError("release rejected")


def prepare(old, stage, data, server):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        require(len(z.infolist()) < 500 and sum(i.file_size for i in z.infolist()) <= MAX * 4)
        incoming = json.loads(z.read("manifest.json"))
        require(incoming["files"]["server.mjs"] == server)
        files = {}
        for name, digest in incoming["files"].items():
            if not name.startswith("dist/"):
                continue
            require(re.fullmatch(r"dist/(assets/[a-zA-Z0-9][a-zA-Z0-9._-]*|index\.html|sw\.js|manifest\.webmanifest|\.vite/manifest\.json)", name))
            content = z.read(name)
            require(sha(content) == digest)
            files[name] = digest
            path = stage / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        require({"dist/.vite/manifest.json", "dist/manifest.webmanifest", "dist/index.html", "dist/sw.js"} <= files.keys())
        require("津ICP备2026016925号-2" in (stage / "dist/index.html").read_text())
    # Only the pre-existing trusted server and tools can be used in the next release.
    for path in old.iterdir():
        if path.name in ("dist", "manifest.json"):
            continue
        require(not path.is_symlink())
        if path.is_dir():
            shutil.copytree(path, stage / path.name, symlinks=True)
        else:
            shutil.copy2(path, stage / path.name)
    previous = json.loads((old / "manifest.json").read_bytes())
    files.update({k: v for k, v in previous["files"].items() if not k.startswith("dist/")})
    previous.update(files=files, createdAt=incoming["createdAt"])
    (stage / "manifest.json").write_text(json.dumps(previous))
    stage.chmod(0o755)


def switch(target, link):
    link.symlink_to(target)
    link.replace(CURRENT)
    subprocess.run(["systemctl", "restart", "us-web.service"], check=True, timeout=45)


def verify(stage):
    for _ in range(15):
        if subprocess.run(["curl", "-fs", "--max-time", "3", SITE + "/healthz"],
                          stdout=subprocess.DEVNULL).returncode == 0:
            break
        time.sleep(1)
    pid = subprocess.check_output(["systemctl", "show", "-p", "MainPID", "--value", "us-web.service"]).decode().strip()
    node = Path("/proc", pid, "exe").resolve(strict=True)
    require(node.name == "node")
    subprocess.run(["runuser", "-u", "us-web", "--", str(node),
                    "scripts/check-web-origin.mjs", SITE], cwd=stage, check=True, timeout=110)
    home = subprocess.check_output(["curl", "-fsS", "--max-time", "8", SITE + "/app/home"])
    require("津ICP备2026016925号-2".encode() in home)


def main():
    os.umask(0o022)
    request = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    os.environ.clear()
    os.environ.update(PATH="/usr/sbin:/usr/bin:/sbin:/bin", LANG="C.UTF-8")
    lock = (BASE / ".release.lock").open("a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    old = CURRENT.resolve(strict=True)
    require(CURRENT.is_symlink() and old.parent == RELEASES and old.stat().st_uid == 0)
    server = sha((old / "server.mjs").read_bytes())
    revision = sha((old / "manifest.json").read_bytes())
    frontend = {str(p.relative_to(old)): sha(p.read_bytes())
                for p in (old / "dist").rglob("*") if p.is_file() and not p.is_symlink()}
    fingerprint = sha(json.dumps(frontend, sort_keys=True).encode())
    if request == "status":
        print(json.dumps(dict(server=server, revision=revision, frontend=fingerprint, release=old.name)))
        return
    match = re.fullmatch(r"publish ([a-f0-9]{64}) ([a-f0-9]{64})", request)
    require(match and match[1] == revision)
    signal.alarm(90)
    data = sys.stdin.buffer.read(MAX + 1)
    signal.alarm(0)
    require(len(data) <= MAX and sha(data) == match[2])
    require(shutil.disk_usage(BASE).free > MAX * 12)
    stage = Path(tempfile.mkdtemp(dir=RELEASES, prefix="web-" + match[2][:12] + "-"))
    try:
        prepare(old, stage, data, server)
        require(CURRENT.resolve() == old)
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        with tempfile.TemporaryDirectory(dir=BASE) as temp:
            link = Path(temp) / "next"
            try:
                switch(stage, link)
                verify(stage)
            except BaseException:
                if CURRENT.resolve() == stage:
                    switch(old, link)
                raise
    except BaseException:
        if CURRENT.resolve() == old:
            shutil.rmtree(stage)
        raise
    print(json.dumps(dict(release=stage.name, previous=old.name)))


if __name__ == "__main__":
    main()
