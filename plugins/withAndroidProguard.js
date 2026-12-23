const { withGradleProperties, withDangerousMod } = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const PROGUARD_MARKER = "# --- Lucid_Mobile Custom ProGuard Rules ---";
const CUSTOM_PROGUARD_RULES = `
${PROGUARD_MARKER}
# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# React Native JNI & reflection
-keepclassmembers class * {
    @com.facebook.react.uimanager.annotations.ReactProp <methods>;
    @com.facebook.react.uimanager.annotations.ReactPropGroup <methods>;
}
-keep class com.facebook.react.bridge.** { *; }
-dontwarn com.facebook.react.**
-dontwarn javax.annotation.**

# AsyncStorage & NetInfo
-keep class com.reactnativecommunity.asyncstorage.** { *; }
-keep class com.reactnativecommunity.netinfo.** { *; }

# @react-native-firebase (R8 release safety)
-keep class io.invertase.firebase.** { *; }
-dontwarn io.invertase.firebase.**
-keepattributes *Annotation*
`;

/**
 * Preserves R8 minification, resource shrinking, and custom ProGuard keep rules
 * across `expo prebuild --clean` when using pure CNG for Android.
 */
module.exports = function withAndroidProguard(config) {
  config = withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const setProp = (key, value) => {
      const existing = props.find((p) => p.type === "property" && p.key === key);
      if (existing) {
        existing.value = value;
      } else {
        props.push({ type: "property", key, value });
      }
    };

    setProp("android.enableMinifyInReleaseBuilds", "true");
    setProp("android.enableShrinkResourcesInReleaseBuilds", "true");
    return cfg;
  });

  config = withDangerousMod(config, [
    "android",
    async (cfg) => {
      const proguardPath = path.join(
        cfg.modRequest.platformProjectRoot,
        "app",
        "proguard-rules.pro"
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, "utf8");
        if (!current.includes(PROGUARD_MARKER)) {
          fs.writeFileSync(proguardPath, `${current.trimEnd()}\n${CUSTOM_PROGUARD_RULES}`, "utf8");
        }
      }
      return cfg;
    },
  ]);

  return config;
};
