"""Generate a Cloud Assistant installation script using only the public key."""
import hashlib
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
web = root / "deploy/web"
key = " ".join((Path.home() / ".ssh/us-web.pub").read_text().split()[:2])
if not re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/]{68}", key):
    raise ValueError("expected an Ed25519 public key")
source = (web / "front-receiver.py").read_text(encoding="utf-8").rstrip() + "\n"
digest = hashlib.sha256(source.encode()).hexdigest()
installer = (web / "install-front.sh").read_text(encoding="utf-8")
script = f"""#!/bin/bash
public_key='{key}'
receiver_hash={digest}
write_receiver() {{
cat <<'END_RECEIVER'
{source}END_RECEIVER
}}
""" + installer
output = root / "artifacts/us-web-bootstrap.txt"
output.parent.mkdir(exist_ok=True)
output.write_text(script, encoding="utf-8", newline="\n")
print(output, digest)
