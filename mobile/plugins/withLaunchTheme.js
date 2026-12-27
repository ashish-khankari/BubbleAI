const { withAndroidStyles, withFinalizedMod } = require("@expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");

// Android can draw the post-splash window before the first React frame.
const withWindowBackground = config => withAndroidStyles(config, mod => {
  const theme = mod.modResults.resources.style.find(style => style.$.name === "AppTheme");
  if (!theme) throw new Error("Missing Android AppTheme");
  theme.item = (theme.item || []).filter(item => item.$.name !== "android:windowBackground");
  theme.item.push({ $: { name: "android:windowBackground" }, _: mod.backgroundColor });
  return mod;
});

// The pointed scarf tip is 34.8dp from centre on Android's 108dp artboard.
// Inset the two launcher layers to keep it within the 33dp safe radius.
module.exports = config => withFinalizedMod(withWindowBackground(config), ["android", async mod => {
  const folder = path.join(mod.modRequest.platformProjectRoot, "app/src/main/res/mipmap-anydpi-v26");
  for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
    const file = path.join(folder, name);
    const xml = await fs.readFile(file, "utf8");
    const inset = xml.replace(/<(foreground|monochrome) android:drawable="([^"]+)"\s*\/>/g,
      '<$1><inset android:inset="4%" android:drawable="$2"/></$1>');
    if (inset !== xml) await fs.writeFile(file, inset);
  }
  return mod;
}]);
