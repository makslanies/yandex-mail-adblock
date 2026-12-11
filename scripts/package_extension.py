"""Create a browser store ZIP from the extension source."""
import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", help="Override the version in the packaged manifest")
    parser.add_argument("--output", type=Path, default=Path("dist"))
    args = parser.parse_args()
    manifest = json.loads((ROOT / "manifest.json").read_text())
    version = args.version or manifest["version"]
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,4})(?:\.(?:0|[1-9][0-9]{0,4})){0,3}", version):
        parser.error("Use one to four numeric version components")
    if any(int(part) > 65535 for part in version.split(".")) or not any(map(int, version.split("."))):
        parser.error("Invalid extension version")

    manifest["version"] = version
    manifest.pop("host_permissions", None)
    manifest["permissions"].remove("alarms")
    excluded = {"src/rule-sync.js", "src/published-rules.js"}
    for entry in manifest["content_scripts"]:
        entry["js"] = [path for path in entry["js"] if path not in excluded]

    args.output.mkdir(parents=True, exist_ok=True)
    package = args.output / f"yandex-adblock-{version}.zip"
    with ZipFile(package, "w", ZIP_DEFLATED) as archive:
        archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        for path in sorted((ROOT / "src").rglob("*")):
            relative = path.relative_to(ROOT).as_posix()
            if path.is_file() and relative not in excluded and not path.name.startswith("."):
                if relative == manifest["background"]["service_worker"]:
                    archive.writestr(relative, path.read_text().removeprefix("importScripts('rule-sync.js');\n\n"))
                else:
                    archive.write(path, relative)
    print(package)


if __name__ == "__main__":
    main()
