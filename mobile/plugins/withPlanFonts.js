const { withDangerousMod } = require("@expo/config-plugins");
const { cp } = require("node:fs/promises");
const path = require("node:path");

// Android resolves individual font faces by filename. Keep the licenses with them.
module.exports = config => withDangerousMod(config, ["android", async mod => {
  const { projectRoot, platformProjectRoot } = mod.modRequest;
  await cp(path.join(projectRoot, "assets/fonts/plans"),
    path.join(platformProjectRoot, "app/src/main/assets/fonts"), { recursive: true });
  return mod;
}]);
