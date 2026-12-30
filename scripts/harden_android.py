#!/usr/bin/env python3
"""Hardens a freshly generated Flutter Android project against modding, cloning,
wires consistent release signing (when android/key.properties is present),
adds native Kotlin OTA APK Downloader/Installer with Unknown Sources permission prompt,
and provides official VpnService app detection + device telemetry.

Usage:
  python3 ../scripts/harden_android.py <app_label> <package_id> <flag_secure:0|1>
"""
import os
import re
import sys

APP_LABEL = sys.argv[1]
PACKAGE_ID = sys.argv[2]
FLAG_SECURE = sys.argv[3] == "1"

# Detect actual Android namespace/applicationId created by `flutter create`
# so MainActivity.kt always matches AndroidManifest `.MainActivity` and keeps OTA channels working.
kts_path = "android/app/build.gradle.kts"
groovy_path = "android/app/build.gradle"
ACTUAL_NS = PACKAGE_ID
for gp in (kts_path, groovy_path):
    if os.path.exists(gp):
        with open(gp, "r", encoding="utf-8") as gf:
            gtxt = gf.read()
        m_ns = re.search(r'namespace\s*=?\s*"([^"]+)"', gtxt)
        if m_ns:
            ACTUAL_NS = m_ns.group(1).strip()
            break
        m_app = re.search(r'applicationId\s*=?\s*"([^"]+)"', gtxt)
        if m_app:
            ACTUAL_NS = m_app.group(1).strip()
            break

# 1. Harden AndroidManifest.xml + add FileProvider & VpnService <queries>
manifest_path = "android/app/src/main/AndroidManifest.xml"
with open(manifest_path, "r", encoding="utf-8") as f:
    manifest = f.read()

manifest = re.sub(r'android:label="[^"]*"', f'android:label="{APP_LABEL}"', manifest, count=1)

perms = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.ACCESS_WIFI_STATE",
    "android.permission.ACCESS_COARSE_LOCATION",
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

# Official Android 11+ <queries> to discover installed VPN apps via android.net.VpnService
if "android.net.VpnService" not in manifest:
    vpn_query_block = (
        '    <queries>\n'
        '        <intent>\n'
        '            <action android:name="android.net.VpnService" />\n'
        '        </intent>\n'
        '    </queries>\n    <application'
    )
    if "<queries>" in manifest:
        manifest = manifest.replace(
            "<queries>",
            '<queries>\n        <intent>\n            <action android:name="android.net.VpnService" />\n        </intent>',
            1,
        )
    else:
        manifest = manifest.replace("<application", vpn_query_block, 1)

if 'android:allowBackup=' in manifest:
    manifest = re.sub(r'android:allowBackup="[^"]*"', 'android:allowBackup="false"', manifest)
else:
    manifest = manifest.replace("<application", '<application\n        android:allowBackup="false"', 1)

if 'android:usesCleartextTraffic=' in manifest:
    manifest = re.sub(r'android:usesCleartextTraffic="[^"]*"', 'android:usesCleartextTraffic="false"', manifest)
else:
    manifest = manifest.replace("<application", '<application\n        android:usesCleartextTraffic="false"', 1)

# Register dedicated FileProvider for native in-app APK installs
if ".oe_fileprovider" not in manifest:
    provider_block = """
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${applicationId}.oe_fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/oe_filepaths" />
        </provider>
    </application>"""
    manifest = manifest.replace("</application>", provider_block, 1)

with open(manifest_path, "w", encoding="utf-8") as f:
    f.write(manifest)

# Create res/xml/oe_filepaths.xml and res/raw/keep.xml so R8 shrinkResources never strips it
os.makedirs("android/app/src/main/res/xml", exist_ok=True)
with open("android/app/src/main/res/xml/oe_filepaths.xml", "w", encoding="utf-8") as f:
    f.write(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<paths xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <cache-path name="oe_ota_cache" path="ota/" />\n'
        '    <cache-path name="oe_cache_root" path="." />\n'
        '    <files-path name="oe_files_root" path="." />\n'
        '</paths>\n'
    )

os.makedirs("android/app/src/main/res/raw", exist_ok=True)
with open("android/app/src/main/res/raw/keep.xml", "w", encoding="utf-8") as f:
    f.write(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources xmlns:tools="http://schemas.android.com/tools"\n'
        '    tools:keep="@xml/oe_filepaths,@xml/filepaths" />\n'
    )

# 2. Write ProGuard / R8 rules
proguard_rules = """# Flutter wrapper & embedding
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.** { *; }
-keep class io.flutter.plugins.** { *; }
""" + f"-keep class {PACKAGE_ID}.** {{ *; }}\n-keep class {ACTUAL_NS}.** {{ *; }}\n-keep class * extends io.flutter.embedding.android.FlutterActivity {{ *; }}\n-keep class * extends io.flutter.embedding.android.FlutterFragmentActivity {{ *; }}\n" + """

# Firebase & Google Play Services
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

# FileProvider & OTA Update fallback
-keep class sk.fourq.otaupdate.** { *; }
-keep class androidx.core.content.FileProvider { *; }
-dontwarn sk.fourq.otaupdate.**

# Google ML Kit Face Detection & CameraX keep rules
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_face.** { *; }
-keepclassmembers class * { @com.google.mlkit.** <methods>; }
-keep class * implements com.google.firebase.components.ComponentRegistrar { public <init>(); }
-dontwarn com.google.mlkit.**

# Play Core deferred components
-dontwarn com.google.android.play.core.**
-dontwarn javax.annotation.**
-dontwarn io.grpc.**
-dontwarn com.google.protobuf.**
-dontwarn org.codehaus.mojo.**
-dontwarn sun.misc.Unsafe
-dontwarn org.conscrypt.**
-dontwarn okhttp3.**
-dontwarn okio.**

-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
"""
with open("android/app/proguard-rules.pro", "w", encoding="utf-8") as f:
    f.write(proguard_rules)

# 3. Harden Gradle build file (minSdk 23, desugaring, R8 minify + shrinkResources + permanent release keystore if configured)
kts_path = "android/app/build.gradle.kts"
groovy_path = "android/app/build.gradle"
has_key_props = os.path.exists("android/key.properties") and os.path.exists("android/app/release.p12")

if os.path.exists(kts_path):
    with open(kts_path, "r", encoding="utf-8") as f:
        s = f.read()
    if has_key_props and "java.util.Properties" not in s:
        s = 'import java.util.Properties\nimport java.io.FileInputStream\n\n' + s
        signing_block = """
val oeKeyProps = Properties()
val oeKeyPropsFile = rootProject.file("key.properties")
if (oeKeyPropsFile.exists()) {
    oeKeyProps.load(FileInputStream(oeKeyPropsFile))
}
"""
        s = s.replace("android {", signing_block + "\nandroid {\n    signingConfigs {\n        create(\"release\") {\n            storeFile = file(oeKeyProps.getProperty(\"storeFile\", \"release.p12\"))\n            storePassword = oeKeyProps.getProperty(\"storePassword\", \"\")\n            keyAlias = oeKeyProps.getProperty(\"keyAlias\", \"\")\n            keyPassword = oeKeyProps.getProperty(\"keyPassword\", \"\")\n        }\n    }", 1)
    s = re.sub(r"minSdk\s*=\s*\S+", "minSdk = 23", s)
    if "isCoreLibraryDesugaringEnabled" not in s:
        s = s.replace("compileOptions {", "compileOptions {\n        isCoreLibraryDesugaringEnabled = true", 1)
    if has_key_props:
        s = re.sub(
            r'signingConfig\s*=\s*signingConfigs\.getByName\("debug"\)',
            'signingConfig = signingConfigs.getByName("release")',
            s,
        )
    signing_line = '\n            signingConfig = signingConfigs.getByName("release")' if has_key_props else ""
    if "isMinifyEnabled" not in s:
        if "signingConfig = signingConfigs.getByName(\"release\")" in s:
            signing_line = ""
        s = re.sub(
            r"(getByName\(\"release\"\)|release)\s*\{",
            f'\\1 {{{signing_line}\n            isMinifyEnabled = true\n            isShrinkResources = true\n            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")',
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

# 4. Write MainActivity.kt into ACTUAL_NS directory (removing any blank flutter-create MainActivity.kt)
for root_dir in ("android/app/src/main/kotlin", "android/app/src/main/java"):
    if os.path.exists(root_dir):
        for dirpath, _, filenames in os.walk(root_dir):
            for fn in filenames:
                if fn in ("MainActivity.kt", "MainActivity.java"):
                    try:
                        os.remove(os.path.join(dirpath, fn))
                    except OSError:
                        pass

pkg_dir = os.path.join("android/app/src/main/kotlin", *ACTUAL_NS.split("."))
os.makedirs(pkg_dir, exist_ok=True)
flag_secure_code = (
    "        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)\n"
    if FLAG_SECURE
    else ""
)

main_activity_kt = f"""package {ACTUAL_NS}

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Debug
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.NetworkInterface
import java.net.URL
import java.security.MessageDigest

class MainActivity : FlutterActivity() {{
    private val SEC_CHANNEL = "cv.onlineearning/security"
    private val OTA_CHANNEL = "cv.onlineearning/ota"
    private val OTA_EVENT_CHANNEL = "cv.onlineearning/ota_progress"
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var otaEventSink: EventChannel.EventSink? = null
    @Volatile private var otaBusy = false

    override fun onCreate(savedInstanceState: Bundle?) {{
        super.onCreate(savedInstanceState)
{flag_secure_code}    }}

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {{
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SEC_CHANNEL)
            .setMethodCallHandler {{ call, result ->
                when (call.method) {{
                    "checkIntegrity" -> {{
                        val expectedPkg = call.argument<String>("expectedPackage") ?: packageName
                        val expectedSig = (call.argument<String>("expectedSig") ?: "").uppercase()
                        result.success(runChecks(expectedPkg, expectedSig))
                    }}
                    "getDeviceTelemetry" -> {{
                        result.success(collectDeviceTelemetry())
                    }}
                    "openAppSettings" -> {{
                        val targetPkg = call.argument<String>("packageName") ?: ""
                        if (targetPkg.isNotEmpty()) {{
                            try {{
                                val i = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                                i.data = Uri.parse("package:$targetPkg")
                                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                startActivity(i)
                                result.success(true)
                            }} catch (_: Exception) {{
                                result.success(false)
                            }}
                        }} else {{
                            result.success(false)
                        }}
                    }}
                    else -> result.notImplemented()
                }}
            }}

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, OTA_EVENT_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {{
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {{
                    otaEventSink = events
                }}
                override fun onCancel(arguments: Any?) {{
                    otaEventSink = null
                }}
            }})

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, OTA_CHANNEL)
            .setMethodCallHandler {{ call, result ->
                when (call.method) {{
                    "canInstallPackages" -> {{
                        val canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()
                        result.success(canInstall)
                    }}
                    "openInstallPermissionSettings" -> {{
                        openUnknownSourcesSettings()
                        result.success(true)
                    }}
                    "startOtaUpdate" -> {{
                        val urlStr = (call.argument<String>("url") ?: "").trim()
                        val fileName = (call.argument<String>("fileName") ?: "update.apk").replace(Regex("[^A-Za-z0-9._-]"), "_")
                        startNativeOta(urlStr, fileName)
                        result.success(true)
                    }}
                    else -> result.notImplemented()
                }}
            }}
    }}

    private fun openUnknownSourcesSettings() {{
        try {{
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {{
                val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(i)
            }}
        }} catch (_: Exception) {{
            try {{
                val fallback = Intent(Settings.ACTION_SECURITY_SETTINGS)
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(fallback)
            }} catch (_: Exception) {{}}
        }}
    }}

    private fun emitOta(status: String, progress: Int = 0, message: String = "") {{
        mainHandler.post {{
            try {{
                otaEventSink?.success(mapOf(
                    "status" to status,
                    "progress" to progress,
                    "message" to message
                ))
            }} catch (_: Exception) {{}}
        }}
    }}

    private fun startNativeOta(urlStr: String, fileName: String) {{
        if (!urlStr.startsWith("https://github.com/onlineearningcv/onlineearning/releases/")) {{
            emitOta("ERROR", 0, "Untrusted update link blocked.")
            return
        }}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {{
            emitOta("PERMISSION_NEEDED", 0, "Please allow Install Unknown Apps for {APP_LABEL}, then tap Retry Update.")
            openUnknownSourcesSettings()
            return
        }}
        if (otaBusy) return
        otaBusy = true
        Thread {{
            try {{
                emitOta("DOWNLOADING", 1, "Connecting to release server...")
                var currentUrl = urlStr
                var conn: HttpURLConnection? = null
                var redirects = 0
                while (redirects < 7) {{
                    val u = URL(currentUrl)
                    conn = (u.openConnection() as HttpURLConnection).apply {{
                        instanceFollowRedirects = false
                        connectTimeout = 20000
                        readTimeout = 30000
                        setRequestProperty("User-Agent", "OnlineEarningUpdater/1.0")
                        setRequestProperty("Accept", "application/octet-stream")
                    }}
                    val code = conn.responseCode
                    if (code in 300..399) {{
                        val loc = conn.getHeaderField("Location") ?: ""
                        conn.disconnect()
                        if (loc.isEmpty()) break
                        currentUrl = if (loc.startsWith("http")) loc else URL(u, loc).toString()
                        redirects++
                    }} else {{
                        break
                    }}
                }}

                if (conn == null || conn.responseCode !in 200..299) {{
                    val errCode = conn?.responseCode ?: 0
                    conn?.disconnect()
                    emitOta("ERROR", 0, "Download failed (HTTP $errCode). Try Browser Fallback.")
                    return@Thread
                }}

                val otaDir = File(cacheDir, "ota")
                if (!otaDir.exists()) otaDir.mkdirs()
                // Clean old cached APKs before downloading fresh update
                otaDir.listFiles()?.forEach {{ f -> try {{ f.delete() }} catch (_: Exception) {{}} }}
                val finalName = if (fileName.endsWith(".apk")) fileName else "$fileName.apk"
                val outFile = File(otaDir, finalName)
                val partFile = File(otaDir, "$finalName.part")
                if (partFile.exists()) partFile.delete()
                if (outFile.exists()) outFile.delete()

                val totalBytes = conn.contentLengthLong
                var downloaded: Long = 0
                var lastPct = -1
                conn.inputStream.use {{ input ->
                    FileOutputStream(partFile).use {{ output ->
                        val buf = ByteArray(16384)
                        while (true) {{
                            val read = input.read(buf)
                            if (read == -1) break
                            output.write(buf, 0, read)
                            downloaded += read
                            if (totalBytes > 0) {{
                                val pct = ((downloaded * 100) / totalBytes).toInt().coerceIn(1, 99)
                                if (pct != lastPct) {{
                                    lastPct = pct
                                    emitOta("DOWNLOADING", pct, "Downloading $pct% (${{downloaded / 1048576}} MB)")
                                }}
                            }} else if (lastPct < 50) {{
                                lastPct += 5
                                emitOta("DOWNLOADING", lastPct, "Downloading ${{downloaded / 1048576}} MB...")
                            }}
                        }}
                        output.flush()
                    }}
                }}
                conn.disconnect()

                // Validate downloaded file is genuinely an APK zip (> 1 MB, starts with PK)
                if (!partFile.exists() || partFile.length() < 1000000L) {{
                    partFile.delete()
                    emitOta("ERROR", 0, "Incomplete APK file downloaded. Tap Retry or Browser Download.")
                    return@Thread
                }}
                val header = ByteArray(2)
                partFile.inputStream().use {{ it.read(header) }}
                if (header[0] != 0x50.toByte() || header[1] != 0x4B.toByte()) {{
                    partFile.delete()
                    emitOta("ERROR", 0, "Invalid APK package received. Use Browser Download.")
                    return@Thread
                }}
                if (!partFile.renameTo(outFile)) {{
                    partFile.copyTo(outFile, overwrite = true)
                    partFile.delete()
                }}

                emitOta("INSTALLING", 100, "Opening Android Installer...")
                mainHandler.post {{
                    try {{
                        val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.oe_fileprovider", outFile)
                        val installIntent = Intent(Intent.ACTION_VIEW).apply {{
                            setDataAndType(uri, "application/vnd.android.package-archive")
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                        }}
                        if (installIntent.resolveActivity(packageManager) != null) {{
                            startActivity(installIntent)
                        }} else {{
                            @Suppress("DEPRECATION")
                            val altIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {{
                                data = uri
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                                putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
                                putExtra(Intent.EXTRA_RETURN_RESULT, false)
                            }}
                            startActivity(altIntent)
                        }}
                    }} catch (e: Exception) {{
                        emitOta("ERROR", 0, "Installer error: ${{e.message ?: "unknown"}}. Use Browser Download.")
                    }}
                }}
            }} catch (e: Exception) {{
                emitOta("ERROR", 0, "Update error: ${{e.message ?: "network error"}}")
            }} finally {{
                otaBusy = false
            }}
        }}.start()
    }}

    @Suppress("DEPRECATION")
    private fun collectDeviceTelemetry(): Map<String, Any> {{
        var vpnActive = false
        val vpnInterfaces = mutableListOf<String>()
        var macLabel = ""

        try {{
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager?
            val net = cm?.activeNetwork
            val caps = if (net != null) cm?.getNetworkCapabilities(net) else null
            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {{
                vpnActive = true
            }}
        }} catch (_: Exception) {{}}

        try {{
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {{
                val ni = ifaces.nextElement()
                val name = (ni.name ?: "").lowercase()
                if (ni.isUp && (name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("pptp") || name.startsWith("wg") || name.startsWith("ipsec") || name.startsWith("utun"))) {{
                    vpnActive = true
                    vpnInterfaces.add(ni.name)
                }}
                if (macLabel.isEmpty() && (name.startsWith("wlan") || name.startsWith("eth"))) {{
                    val hw = ni.hardwareAddress
                    if (hw != null && hw.size >= 6) {{
                        val hex = hw.joinToString(":") {{ "%02X".format(it) }}
                        if (hex != "02:00:00:00:00:00" && hex != "00:00:00:00:00:00") {{
                            macLabel = hex
                        }}
                    }}
                }}
            }}
        }} catch (_: Exception) {{}}

        if (macLabel.isEmpty()) {{
            try {{
                val aid = Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID) ?: "DEVICE"
                val digest = MessageDigest.getInstance("SHA-256").digest(aid.toByteArray())
                macLabel = digest.take(6).joinToString(":") {{ "%02X".format(it) }}
            }} catch (_: Exception) {{
                macLabel = "02:00:00:00:00:01"
            }}
        }}

        val installedVpnApps = mutableListOf<Map<String, String>>()
        val seenPkgs = mutableSetOf<String>()
        try {{
            val pm = packageManager
            val vpnIntent = Intent("android.net.VpnService")
            val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PackageManager.MATCH_ALL else 0
            val list = pm.queryIntentServices(vpnIntent, flags)
            for (ri in list) {{
                val appInfo = ri.serviceInfo?.applicationInfo ?: continue
                val pkg = appInfo.packageName ?: continue
                if (pkg == packageName || seenPkgs.contains(pkg)) continue
                // Skip Android system VPN provider stubs
                if ((appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0 && pkg.startsWith("com.android.")) continue
                seenPkgs.add(pkg)
                val label = try {{ pm.getApplicationLabel(appInfo).toString() }} catch (_: Exception) {{ pkg }}
                installedVpnApps.add(mapOf("name" to label, "packageName" to pkg))
            }}
        }} catch (_: Exception) {{}}

        var gpsCoords = ""
        try {{
            val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager?
            val hasCoarse = checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            val hasFine = checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (lm != null && (hasCoarse || hasFine)) {{
                val loc = (if (hasFine) lm.getLastKnownLocation(LocationManager.GPS_PROVIDER) else null)
                    ?: lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER)
                    ?: lm.getLastKnownLocation(LocationManager.PASSIVE_PROVIDER)
                if (loc != null) {{
                    gpsCoords = "${{String.format("%.4f", loc.latitude)}},${{String.format("%.4f", loc.longitude)}}"
                }}
            }}
        }} catch (_: Exception) {{}}

        return mapOf(
            "vpnActive" to vpnActive,
            "vpnInterfaces" to vpnInterfaces,
            "installedVpnApps" to installedVpnApps,
            "macAddress" to macLabel,
            "gpsCoords" to gpsCoords
        )
    }}

    private fun runChecks(expectedPkg: String, expectedSig: String): Map<String, Any> {{
        val allowedPkgs = setOf(expectedPkg, "{ACTUAL_NS}", "{PACKAGE_ID}")
        if (!allowedPkgs.contains(packageName)) {{
            return mapOf("safe" to false, "reason" to "Package name mismatch")
        }}
        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        if (isDebuggable) {{
            return mapOf("safe" to false, "reason" to "Debug-patched APK detected")
        }}
        if (Debug.isDebuggerConnected() || Debug.waitingForDebugger()) {{
            return mapOf("safe" to false, "reason" to "Debugger attached")
        }}
        try {{
            val maps = File("/proc/self/maps")
            if (maps.exists()) {{
                val content = maps.readText().lowercase()
                if (content.contains("frida") || content.contains("xposed") || content.contains("substrate")) {{
                    return mapOf("safe" to false, "reason" to "Hooking framework detected")
                }}
            }}
        }} catch (_: Exception) {{}}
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

print(f"HARDENED {APP_LABEL} ({PACKAGE_ID}) FLAG_SECURE={FLAG_SECURE} SIGNED={has_key_props}")
