const fs = require("node:fs");
const path = require("node:path");
fs.mkdirSync("vendor", { recursive: true });
fs.copyFileSync(path.join("node_modules", "pdf-lib", "dist", "pdf-lib.esm.min.js"), path.join("vendor", "pdf-lib.js"));
for (const name of ["pdf-lib", "@pdf-lib/standard-fonts", "@pdf-lib/upng", "pako", "tslib"]) {
  const directory = path.dirname(require.resolve(`${name}/package.json`));
  for (const file of fs.readdirSync(directory).filter(file => /^(?:LICENSE|LICENCE|COPYING|NOTICE)/i.test(file))) {
    fs.copyFileSync(path.join(directory, file), path.join("vendor", `${name.replaceAll("/", "-")}-${file}`));
  }
}
