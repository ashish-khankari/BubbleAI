const {
  AndroidConfig,
  withAndroidManifest,
  withProjectBuildGradle,
  withAppBuildGradle,
} = require("@expo/config-plugins");

const googleServices = "com.google.gms:google-services:4.6.0";
const crashPlugin = "com.google.firebase:firebase-crashlytics-gradle:3.0.8";
const firebaseBom = "com.google.firebase:firebase-bom:35.3.0";

function addDependency(source, entry) {
  const block = /^([ \t]*)dependencies\s*\{/m;
  if (!block.test(source)) throw new Error("Missing Android Gradle dependencies block");
  return source.replace(block, (header, indent) => header + "\n" + indent + "    " + entry);
}

module.exports = function withFirebaseAnalytics(config) {
  // Bubble uses Analytics for app usage metrics, without advertising identifiers.
  config = withAndroidManifest(config, (mod) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    for (const name of [
      "firebase_crashlytics_collection_enabled",
      "firebase_analytics_collection_enabled",
      "google_analytics_adid_collection_enabled",
      "google_analytics_default_allow_ad_personalization_signals",
    ]) {
      AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, name, "false");
    }
    return mod;
  });

  // Expo copies google-services.json and applies the app plugin. Pin its default
  // classpath regardless of whether Expo's GoogleServices mod has already run.
  config = withProjectBuildGradle(config, (mod) => {
    const source = mod.modResults.contents;
    const plugin = /com\.google\.gms:google-services:[^'"\s)]+/;
    mod.modResults.contents = plugin.test(source)
      ? source.replace(plugin, googleServices)
      : addDependency(source, "classpath('" + googleServices + "')");
    const crash = /com\.google\.firebase:firebase-crashlytics-gradle:[^\x27"\s)]+/;
    const gradle = mod.modResults.contents;
    mod.modResults.contents = crash.test(gradle) ? gradle.replace(crash, crashPlugin) : addDependency(gradle, "classpath(\x27"+crashPlugin+"\x27)");
    return mod;
  });
  return withAppBuildGradle(config, (mod) => {
    let source = mod.modResults.contents;
    if(!/apply plugin:\s*["\x27]com\.google\.firebase\.crashlytics/.test(source)){
      source += "\napply plugin: \"com.google.firebase.crashlytics\"\n";
    }
    // The SDK initializes via FirebaseInitProvider. React Native 0.76 needs
    // the Kotlin 2.0 plugin API, while Measurement publishes 2.4 metadata.
    // Package automatic Analytics without compiling app code against Measurement.
    const analytics = "runtimeOnly 'com.google.firebase:firebase-analytics'";
    const existing = /(?:implementation|runtimeOnly)\s*\(?["']com\.google\.firebase:firebase-analytics["']\)?/;
    source = existing.test(source)
      ? source.replace(existing, analytics)
      : addDependency(source, analytics);
    const bom = /com\.google\.firebase:firebase-bom:[^'"\s)]+/;
    mod.modResults.contents = bom.test(source)
      ? source.replace(bom, firebaseBom)
      : addDependency(source, "implementation platform('" + firebaseBom + "')");
    return mod;
  });
};
