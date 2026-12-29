#!/usr/bin/env python3
"""Hardens a freshly generated Flutter Android project against modding, cloning, and debugging.

Usage:
  python3 ../scripts/harden_android.py <app_label> <package_id> <flag_secure:0|1>
"""
import os
import re
import sys

APP_LABEL = sys.argv[1]
PACKAGE_ID = sys.argv[2]
FLAG_SECURE = sys.argv[3] == "1"

# 1. Harden AndroidManifest.xml
manifest_path = "android/app/src/main/AndroidManifest.xml"
with open(manifest_path, "r", encoding="utf-8") as f:
    manifest = f.read()

manifest = re.sub(r'android:label="[^"]*"', f'android:label="{APP_LABEL}"', manifest, count=1)

perms = [
    "android.permission.INTERNET",
    "android.permission.REQUEST_INSTALL_PACKAGES",
    "android.permission.POST_NOTIFICATIONS",
]
if os.path.exists("pubspec.yaml"):
    with open("pubspec.yaml", "r", encoding="utf-8") as pf:
        if "camera:" in pf.read():
            perms.append("android.permission.CAMERA")

for perm in perms:
    if perm not in manifest:
        manifest = manifest.replace(
            "<application",
            f'<uses-permission android:name="{perm}"/>\n    <application',
            1,
        )

if 'android:allowBackup=' in manifest:
    manifest = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', manifest)
else:
    manifest = manifest.replace("<application", '<application\n        android:allowBackup="false"', 1)

if 'android:usesCleartextTraffic=' in manifest:
    manifest = re.sub(r'android:usesCleartextTraffic="[^"]*"', 'android:usesCleartextTraffic="false"', manifest)
else:
    manifest = manifest.replace("<application", '<application\n        android:usesCleartextTraffic="false"', 1)

with open(manifest_path, "w", encoding="utf-8") as f:
    f.write(manifest)

# 2. Write ProGuard / R8 rules so obfuscation & shrinking don't break Flutter/Firebase/OTA
proguard_rules = """# Flutter wrapper & embedding
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.** { *; }
-keep class io.flutter.plugins.** { *; }

# Firebase & Google Play Services
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

# OTA Update plugin & FileProvider
-keep class sk.fourq.otaupdate.** { *; }
-keep class androidx.core.content.FileProvider { *; }
-dontwarn sk.fourq.otaupdate.**

# Google ML Kit Face Detection & CameraX keep rules
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_face.** { *; }
-keepclassmembers class * { @com.google.mlkit.** <methods>; }
-keep class * implements com.google.firebase.components.ComponentRegistrar { public <init>(); }
-dontwarn com.google.mlkit.**

# Play Core deferred components (referenced by Flutter embedding)
-dontwarn com.google.android.play.core.**
-dontwarn javax.annotation.**
-dontwarn io.grpc.**
-dontwarn com.google.protobuf.**
-dontwarn org.codehaus.mojo.**
-dontwarn sun.misc.Unsafe
-dontwarn org.conscrypt.**
-dontwarn okhttp3.**
-dontwarn okio.**

# Keep annotations / attributes
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
"""
with open("android/app/proguard-rules.pro", "w", encoding="utf-8") as f:
    f.write(proguard_rules)

# 3. Harden Gradle build file (minSdk 23, desugaring, R8 minify + shrinkResources)
kts_path = "android/app/build.gradle.kts"
groovy_path = "android/app/build.gradle"

if os.path.exists(kts_path):
    with open(kts_path, "r", encoding="utf-8") as f:
        s = f.read()
    s = re.sub(r"minSdk\s*=\s*\S+", "minSdk = 23", s)
    if "isCoreLibraryDesugaringEnabled" not in s:
        s = s.replace("compileOptions {", "compileOptions {\n        isCoreLibraryDesugaringEnabled = true", 1)
    if "isMinifyEnabled" not in s:
        s = re.sub(
            r"(getByName\(\"release\"\)|release)\s*\{",
            '\\1 {\n            isMinifyEnabled = true\n            isShrinkResources = true\n            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")',
            s,
            count=1,
        )
    if "lint {" not in s:
        s = s.replace(
            "compileOptions {",
            "lint {\n        checkReleaseBuilds = false\n        abortOnError = false\n    }\n    compileOptions {",
            1,
        )
    if "desugar_jdk_libs" not in s:
        s += '\ndependencies {\n    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")\n}\n'
    with open(kts_path, "w", encoding="utf-8") as f:
        f.write(s)

root_kts_path = "android/build.gradle.kts"
if os.path.exists(root_kts_path):
    with open(root_kts_path, "r", encoding="utf-8") as f:
        rs = f.read()
    if "lintVital" not in rs:
        rs += '\nallprojects {\n    tasks.matching { it.name.contains("lintVital") }.configureEach {\n        enabled = false\n    }\n}\n'
        with open(root_kts_path, "w", encoding="utf-8") as f:
            f.write(rs)
elif os.path.exists(groovy_path):
    with open(groovy_path, "r", encoding="utf-8") as f:
        s = f.read()
    s = re.sub(r"minSdk(Version)?\s+\S+", "minSdk 23", s)
    if "coreLibraryDesugaringEnabled" not in s:
        s = s.replace("compileOptions {", "compileOptions {\n        coreLibraryDesugaringEnabled true", 1)
    if "minifyEnabled" not in s:
        s = re.sub(
            r"release\s*\{",
            'release {\n            minifyEnabled true\n            shrinkResources true\n            proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"',
            s,
            count=1,
        )
    if "desugar_jdk_libs" not in s:
        s += '\ndependencies {\n    coreLibraryDesugaring "com.android.tools:desugar_jdk_libs:2.1.4"\n}\n'
    with open(groovy_path, "w", encoding="utf-8") as f:
        f.write(s)

# 4. Replace MainActivity.kt with runtime anti-mod / anti-hook / package integrity guard
pkg_dir = os.path.join("android/app/src/main/kotlin", *PACKAGE_ID.split("."))
os.makedirs(pkg_dir, exist_ok=True)
flag_secure_code = (
    "        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)\n"
    if FLAG_SECURE
    else ""
)

main_activity_kt = f"""package {PACKAGE_ID}

import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.security.MessageDigest

class MainActivity : FlutterActivity() {{
    private val CHANNEL = "cv.onlineearning/security"

    override fun onCreate(savedInstanceState: Bundle?) {{
        super.onCreate(savedInstanceState)
{flag_secure_code}    }}

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {{
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
            .setMethodCallHandler {{ call, result ->
                if (call.method == "checkIntegrity") {{
                    val expectedPkg = call.argument<String>("expectedPackage") ?: packageName
                    val expectedSig = (call.argument<String>("expectedSig") ?: "").uppercase()
                    result.success(runChecks(expectedPkg, expectedSig))
                }} else {{
                    result.notImplemented()
                }}
            }}
    }}

    private fun runChecks(expectedPkg: String, expectedSig: String): Map<String, Any> {{
        // 1. Cloned / repackaged package ID check
        if (packageName != expectedPkg) {{
            return mapOf("safe" to false, "reason" to "Package name mismatch")
        }}
        // 2. Debug-patched mod APK check
        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (isDebuggable) {{
            return mapOf("safe" to false, "reason" to "Debug-patched APK detected")
        }}
        // 3. Active debugger check
        if (Debug.isDebuggerConnected() || Debug.waitingForDebugger()) {{
            return mapOf("safe" to false, "reason" to "Debugger attached")
        }}
        // 4. Frida / Xposed / Substrate runtime hook check
        try {{
            val maps = File("/proc/self/maps")
            if (maps.exists()) {{
                val content = maps.readText().lowercase()
                if (content.contains("frida") || content.contains("xposed") || content.contains("substrate")) {{
                    return mapOf("safe" to false, "reason" to "Hooking framework detected")
                }}
            }}
        }} catch (_: Exception) {{}}
        // 5. Common root / Magisk binary check
        val rootPaths = arrayOf(
            "/system/bin/su",
            "/system/xbin/su",
            "/sbin/su",
            "/system/app/Superuser.apk",
            "/data/adb/magisk"
        )
        for (p in rootPaths) {{
            if (File(p).exists()) {{
                return mapOf("safe" to false, "reason" to "Rooted environment detected")
            }}
        }}
        // 6. Optional signing certificate SHA-256 verification (when EXPECTED_SIG_SHA256 is configured)
        if (expectedSig.isNotEmpty()) {{
            val currentSig = getSignatureSha256()
            if (currentSig.isNotEmpty() && currentSig != expectedSig) {{
                return mapOf("safe" to false, "reason" to "Invalid app signature")
            }}
        }}
        return mapOf("safe" to true, "reason" to "")
    }}

    @Suppress("DEPRECATION")
    private fun getSignatureSha256(): String {{
        return try {{
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {{
                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
            }} else {{
                packageManager.getPackageInfo(packageName, PackageManager.GET_SIGNATURES)
            }}
            val sigBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {{
                info.signingInfo?.apkContentsSigners?.firstOrNull()?.toByteArray()
            }} else {{
                info.signatures?.firstOrNull()?.toByteArray()
            }} ?: return ""
            val digest = MessageDigest.getInstance("SHA-256").digest(sigBytes)
            digest.joinToString("") {{ "%02X".format(it) }}
        }} catch (_: Exception) {{
            ""
        }}
    }}
}}
"""

with open(os.path.join(pkg_dir, "MainActivity.kt"), "w", encoding="utf-8") as f:
    f.write(main_activity_kt)

print(f"HARDENED {APP_LABEL} ({PACKAGE_ID}) FLAG_SECURE={FLAG_SECURE}")
