# -*- mode: python ; coding: utf-8 -*-
import sys
from pathlib import Path
from PyInstaller.utils.hooks import collect_all, collect_data_files, collect_submodules

ROOT = Path(SPECPATH).resolve().parent
IS_WINDOWS = sys.platform == "win32"
IS_LINUX = sys.platform.startswith("linux")

# Collect pywebview runtime data/DLLs and certifi CA bundle cleanly
wv_datas, wv_binaries, wv_hidden = collect_all("webview")
certifi_datas = collect_data_files("certifi")

linux_hidden = (
    [
        "webview.platforms.gtk",
        "gi",
        "gi.repository.Gtk",
        "gi.repository.Gdk",
        "gi.repository.GdkPixbuf",
        "gi.repository.GLib",
        "gi.repository.Gio",
        "gi.repository.WebKit2",
        "gi.repository.Soup",
    ]
    if IS_LINUX
    else []
)

hiddenimports = list(
    set(
        wv_hidden
        + linux_hidden
        + collect_submodules("backend")
        + collect_submodules("uvicorn")
        + [
            "uvicorn.logging",
            "uvicorn.loops",
            "uvicorn.loops.auto",
            "uvicorn.loops.asyncio",
            "uvicorn.protocols",
            "uvicorn.protocols.http",
            "uvicorn.protocols.http.auto",
            "uvicorn.protocols.http.h11_impl",
            "uvicorn.protocols.http.httptools_impl",
            "uvicorn.protocols.websockets",
            "uvicorn.protocols.websockets.auto",
            "uvicorn.protocols.websockets.websockets_impl",
            "uvicorn.protocols.websockets.wsproto_impl",
            "uvicorn.lifespan",
            "uvicorn.lifespan.on",
            "uvicorn.lifespan.off",
            "websockets",
            "httpx",
            "httpcore",
            "certifi",
            "anyio",
            "anyio._backends._asyncio",
            "starlette",
            "fastapi",
            "pydantic",
            "psutil",
            "tomlkit",
            "yaml",
            "multipart",
            "python_multipart",
        ]
    )
)

datas = list(wv_datas) + list(certifi_datas) + [
    (str(ROOT / "frontend" / "dist"), "frontend/dist"),
    (str(ROOT / "desktop" / "ALauncher.ico"), "desktop"),
    (str(ROOT / "desktop" / "icon.png"), "desktop"),
]

a = Analysis(
    [str(ROOT / "desktop" / "alauncher_desktop.py")],
    pathex=[str(ROOT)],
    binaries=wv_binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "numpy", "scipy", "pandas"],
    noarchive=False,
    optimize=0,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="ALauncher",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(ROOT / "desktop" / "ALauncher.ico") if IS_WINDOWS else None,
)
