import os
import shutil
import struct
import zlib
import zipfile
import subprocess

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICO_PATH = os.path.join(ROOT_DIR, "El Principio del Fin - DOSBox", "Principio.ico")
WEB_DIR = os.path.join(ROOT_DIR, "web")
ANDROID_DIR = os.path.join(ROOT_DIR, "android-app", "app", "src", "main")
BUILD_DIR = os.path.join(ROOT_DIR, "android-app", "build")

SDK_DIR = os.path.expandvars(r"%LOCALAPPDATA%\Android\Sdk")
BUILD_TOOLS = os.path.join(SDK_DIR, "build-tools", "35.0.0")
PLATFORM_JAR = os.path.join(SDK_DIR, "platforms", "android-35", "android.jar")
JBR_BIN = r"C:\Program Files\Android\Android Studio\jbr\bin"

AAPT2 = os.path.join(BUILD_TOOLS, "aapt2.exe")
D8 = os.path.join(BUILD_TOOLS, "d8.bat")
ZIPALIGN = os.path.join(BUILD_TOOLS, "zipalign.exe")
APKSIGNER = os.path.join(BUILD_TOOLS, "apksigner.bat")
JAVAC = shutil.which("javac") or r"C:\Program Files\Java\jdk-23\bin\javac.exe"
KEYTOOL = shutil.which("keytool") or r"C:\Program Files\Java\jdk-23\bin\keytool.exe"

def convert_ico_to_png(ico_path, png_path, scale=4):
    data = open(ico_path, 'rb').read()
    w, h, _, _, _, bpp, size, offset = struct.unpack('<BBBBHHII', data[6:22])
    bmp = data[offset:offset+size]
    # BITMAPINFOHEADER is 40 bytes; pixels are 32x32 BGRA bottom-up
    px_off = 40
    rows = []
    for y in range(h - 1, -1, -1):
        row = []
        for x in range(w):
            p = px_off + (y * w + x) * 4
            b, g, r, a = bmp[p:p+4]
            row.append((r, g, b, a))
        rows.append(row)
    # Upscale nearest-neighbor
    ow, oh = w * scale, h * scale
    raw = bytearray()
    for y in range(oh):
        raw.append(0)
        sy = y // scale
        for x in range(ow):
            sx = x // scale
            raw.extend(rows[sy][sx])
    def chunk(ctype, cdata):
        return struct.pack('>I', len(cdata)) + ctype + cdata + struct.pack('>I', zlib.crc32(ctype + cdata) & 0xffffffff)
    ihdr = struct.pack('>IIBBBBB', ow, oh, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
    os.makedirs(os.path.dirname(png_path), exist_ok=True)
    open(png_path, 'wb').write(png)

def run_cmd(cmd, env=None):
    print(">>", " ".join(cmd))
    subprocess.check_call(cmd, env=env)

def main():
    if os.path.exists(BUILD_DIR):
        shutil.rmtree(BUILD_DIR)
    os.makedirs(BUILD_DIR, exist_ok=True)

    # 1. Generate ic_launcher.png from Principio.ico
    drawable_dir = os.path.join(ANDROID_DIR, "res", "drawable")
    icon_png = os.path.join(drawable_dir, "ic_launcher.png")
    convert_ico_to_png(ICO_PATH, icon_png, scale=4)
    print("Generated icon:", icon_png)

    # 2. Copy web files into android assets/
    assets_dir = os.path.join(ANDROID_DIR, "assets")
    os.makedirs(assets_dir, exist_ok=True)
    for fn in ["index.html", "engine.js", "assets_data.js"]:
        shutil.copy2(os.path.join(WEB_DIR, fn), os.path.join(assets_dir, fn))
    print("Copied web assets to:", assets_dir)

    # 3. Compile & Link resources with aapt2
    compiled_res_zip = os.path.join(BUILD_DIR, "compiled_res.zip")
    run_cmd([AAPT2, "compile", "--dir", os.path.join(ANDROID_DIR, "res"), "-o", compiled_res_zip])

    unaligned_apk = os.path.join(BUILD_DIR, "unaligned.apk")
    gen_java_dir = os.path.join(BUILD_DIR, "gen")
    os.makedirs(gen_java_dir, exist_ok=True)
    run_cmd([
        AAPT2, "link",
        "-I", PLATFORM_JAR,
        "--manifest", os.path.join(ANDROID_DIR, "AndroidManifest.xml"),
        "-A", assets_dir,
        "-o", unaligned_apk,
        "--java", gen_java_dir,
        compiled_res_zip
    ])

    # 4. Compile Java classes with javac
    classes_dir = os.path.join(BUILD_DIR, "classes")
    os.makedirs(classes_dir, exist_ok=True)
    java_main = os.path.join(ANDROID_DIR, "java", "com", "basssoftware", "elprincipiodelfin", "MainActivity.java")
    java_r = os.path.join(gen_java_dir, "com", "basssoftware", "elprincipiodelfin", "R.java")
    run_cmd([
        JAVAC,
        "-source", "8",
        "-target", "8",
        "-bootclasspath", PLATFORM_JAR,
        "-encoding", "UTF-8",
        "-d", classes_dir,
        java_r,
        java_main
    ])

    # 5. Convert .class files to classes.dex with d8
    class_files = []
    for root, _, files in os.walk(classes_dir):
        for f in files:
            if f.endswith(".class"):
                class_files.append(os.path.join(root, f))

    env = os.environ.copy()
    run_cmd([D8, "--lib", PLATFORM_JAR, "--output", BUILD_DIR] + class_files, env=env)

    # 6. Add classes.dex to unaligned.apk
    dex_path = os.path.join(BUILD_DIR, "classes.dex")
    with zipfile.ZipFile(unaligned_apk, 'a', compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(dex_path, "classes.dex")

    # 7. Zipalign APK
    aligned_apk = os.path.join(BUILD_DIR, "aligned.apk")
    run_cmd([ZIPALIGN, "-f", "-p", "4", unaligned_apk, aligned_apk])

    # 8. Sign APK with debug/release keystore
    keystore = os.path.join(BUILD_DIR, "release.keystore")
    run_cmd([
        KEYTOOL, "-genkeypair",
        "-v",
        "-keystore", keystore,
        "-alias", "epdfkey",
        "-keyalg", "RSA",
        "-keysize", "2048",
        "-validity", "10000",
        "-storepass", "android",
        "-keypass", "android",
        "-dname", "CN=BASS Software, OU=Games, O=BASS, L=Zaragoza, S=Aragon, C=ES"
    ], env=env)

    final_apk = os.path.join(ROOT_DIR, "ElPrincipioDelFin-Android.apk")
    run_cmd([
        APKSIGNER, "sign",
        "--ks", keystore,
        "--ks-key-alias", "epdfkey",
        "--ks-pass", "pass:android",
        "--key-pass", "pass:android",
        "--out", final_apk,
        aligned_apk
    ], env=env)

    print(f"\nSUCCESS! Signed Android APK created at:\n  {final_apk} ({os.path.getsize(final_apk) / (1024*1024):.2f} MB)")

if __name__ == "__main__":
    main()
