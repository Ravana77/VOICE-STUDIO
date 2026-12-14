// Expo config plugin: Android release packaging for Voice Studio.
// - One APK per processor type (arm64-v8a for modern phones, armeabi-v7a for 32-bit phones,
//   x86_64 for emulators and Chromebooks) plus a universal APK that runs on all of them.
// - Each per-processor APK gets its own versionCode (base * 10 + n), so Android always installs
//   the right one and upgrades work.
// - Release signing: if VOICE_STUDIO_KEYSTORE (path) and its passwords are set in the
//   environment, the release is signed with that key. Otherwise it is signed with the standard
//   Android debug key, which is fine for installing on your own phone. No key is ever stored in
//   the repository.
const { withAndroidManifest, withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

const ABIS = "armeabi-v7a,arm64-v8a,x86_64";

const MARK = "// voice-studio: release packaging";

function patch(src) {
  if (src.includes(MARK)) return src;
  const splits = `
    ${MARK}
    splits {
        abi {
            enable true
            reset()
            include "arm64-v8a", "armeabi-v7a", "x86_64"
            universalApk true
        }
    }
    // Some prebuilt libraries also carry 32-bit x86 code; no x86 build is shipped, so leave it out.
    packagingOptions {
        jniLibs {
            excludes += ["/lib/x86/**", "lib/x86/**", "**/x86/*.so"]
        }
    }
`;
  src = src.replace(/(\n\s*packagingOptions \{)/, `${splits}$1`);

  const signing = `
        release {
            if (System.getenv("VOICE_STUDIO_KEYSTORE")) {
                storeFile file(System.getenv("VOICE_STUDIO_KEYSTORE"))
                storePassword System.getenv("VOICE_STUDIO_KEYSTORE_PASSWORD")
                keyAlias System.getenv("VOICE_STUDIO_KEY_ALIAS")
                keyPassword System.getenv("VOICE_STUDIO_KEY_PASSWORD")
            } else {
                storeFile file('debug.keystore')
                storePassword 'android'
                keyAlias 'androiddebugkey'
                keyPassword 'android'
            }
        }`;
  src = src.replace(/(signingConfigs \{\n\s*debug \{[\s\S]*?\n\s*\})/, `$1${signing}`);
  src = src.replace(
    /(release \{\n\s*\/\/ Caution![^\n]*\n\s*\/\/ see[^\n]*\n\s*)signingConfig signingConfigs\.debug/,
    "$1signingConfig signingConfigs.release",
  );

  src += `
${MARK}: a distinct versionCode for each processor type
def vsAbiCodes = ["armeabi-v7a": 1, "arm64-v8a": 2, "x86_64": 4]
androidComponents {
    onVariants(selector().all()) { variant ->
        variant.outputs.each { output ->
            def abiFilter = output.filters.find { it.filterType.name() == "ABI" }
            if (abiFilter != null) {
                def base = output.versionCode.get() ?: 1
                output.versionCode.set(base * 10 + vsAbiCodes.get(abiFilter.identifier, 0))
            }
        }
    }
}
`;
  return src;
}

// The camera only scans the pairing code and the microphone only records a voice, so phones,
// tablets and Chromebooks without one can still install the app.
const OPTIONAL_FEATURES = ["android.hardware.camera", "android.hardware.camera.autofocus", "android.hardware.microphone"];

module.exports = function withAndroidRelease(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const features = (manifest["uses-feature"] = manifest["uses-feature"] ?? []);
    for (const name of OPTIONAL_FEATURES) {
      const existing = features.find((f) => f.$["android:name"] === name);
      if (existing) existing.$["android:required"] = "false";
      else features.push({ $: { "android:name": name, "android:required": "false" } });
    }
    return cfg;
  });
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patch(cfg.modResults.contents);
    return cfg;
  });
  // Build native code only for the processor types that are shipped (32-bit x86 is dropped).
  return withGradleProperties(config, (cfg) => {
    const item = cfg.modResults.find((p) => p.type === "property" && p.key === "reactNativeArchitectures");
    if (item) item.value = ABIS;
    else cfg.modResults.push({ type: "property", key: "reactNativeArchitectures", value: ABIS });
    // A release build for three processor types needs more than Gradle's 2 GB default.
    const jvm = cfg.modResults.find((p) => p.type === "property" && p.key === "org.gradle.jvmargs");
    if (jvm) jvm.value = "-Xmx4096m -XX:MaxMetaspaceSize=1024m";
    return cfg;
  });
};
module.exports.patch = patch;
