"""Read a locally saved public JS bundle and report engine / asset clues.

Usage: python analyze_showroom_bundle.py <bundle.js>
No network access and no modification of the inspected file.
"""
from __future__ import annotations

import collections
import os
import re
import sys


def main() -> None:
    path = sys.argv[1]
    source = open(path, encoding="utf-8", errors="replace").read()
    keywords = [
        "WebGLRenderer", "WebGL2RenderingContext", "THREE", "three.module",
        "Babylon", "babylon", "Unity", "UnityWebGL", "createUnityInstance",
        "PlayCanvas", "pc.Vec3", "PIXI", "GLTFLoader", "DRACOLoader",
        "KTX2Loader", "MeshoptDecoder", "MeshPhysicalMaterial",
        "PMREMGenerator", "React", "react-dom", "encrypt", "decrypt",
        "CryptoJS", "WebAssembly", "ktx2", "gltf", "glb", "wasm",
    ]
    for keyword in keywords:
        count = source.count(keyword)
        if count:
            print(f"{keyword}: {count}")

    print("--- URL hosts ---")
    urls = set(re.findall(r"https?://[A-Za-z0-9_.:/?=&%+\-]{6,180}", source))
    hosts = collections.Counter(re.sub(r"^(https?://[^/]+).*", r"\1", u) for u in urls)
    for host, count in hosts.most_common(50):
        print(count, host)

    print("--- candidate endpoints / asset strings ---")
    candidates = set()
    patterns = [
        r'"(/[A-Za-z0-9_\-./]*(?:api|showroom|model|vehicle|item|config|ssu|scene|material|environment)[A-Za-z0-9_\-./?=&%]*)"',
        r"`([^`]{0,160}\.(?:glb|gltf|bin|ktx2?|hdr|exr|wasm|json|zip)(?:\?[^`]{0,60})?)`",
        r'"([^"]{0,160}\.(?:glb|gltf|ktx2?|hdr|exr|wasm|zip)(?:\?[^"]{0,60})?)"',
    ]
    for pattern in patterns:
        for match in re.findall(pattern, source, flags=re.IGNORECASE):
            candidates.add(match)
    for candidate in sorted(candidates)[:200]:
        print(candidate[:260])
    print("candidate count:", len(candidates))


if __name__ == "__main__":
    main()
