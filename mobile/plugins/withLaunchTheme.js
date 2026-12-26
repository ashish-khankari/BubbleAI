const { withAndroidStyles } = require("@expo/config-plugins");

// Android can draw the post-splash window before the first React frame.
module.exports = config => withAndroidStyles(config, mod => {
  const theme = mod.modResults.resources.style.find(style => style.$.name === "AppTheme");
  if (!theme) throw new Error("Missing Android AppTheme");
  theme.item = (theme.item || []).filter(item => item.$.name !== "android:windowBackground");
  theme.item.push({ $: { name: "android:windowBackground" }, _: "#FFE5B7" });
  return mod;
});
