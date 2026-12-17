"""Summarize saved Sketchfab public-search JSON files (no network access)."""
from __future__ import annotations

import json
import sys


def main() -> None:
    for path in sys.argv[1:]:
        data = json.load(open(path, encoding="utf-8"))
        print(f"\n=== {path} ({len(data.get('results', []))} results) ===")
        for model in data.get("results", []):
            name = model.get("name", "")
            archives = model.get("archives") or {}
            glb = archives.get("glb") or {}
            user = model.get("user") or {}
            license_ = (model.get("license") or {}).get("label")
            print(
                f"- {name} | uid={model.get('uid')} | user={user.get('username')}"
                f"\n  downloadable={model.get('isDownloadable')} published={str(model.get('publishedAt'))[:10]}"
                f" likes={model.get('likeCount')} views={model.get('viewCount')} anim={model.get('animationCount')}"
                f"\n  license={license_} faces={model.get('faceCount')} verts={model.get('vertexCount')}"
                f" glb={glb.get('size')} textures={glb.get('textureCount')} maxTex={glb.get('textureMaxResolution')}"
                f" glbFaces={glb.get('faceCount')} glbVerts={glb.get('vertexCount')}"
            )


if __name__ == "__main__":
    main()
