import { readFileSync, writeFileSync, existsSync } from "fs";

const targetVersion = process.env.npm_package_version;
if (!targetVersion) {
  console.error("npm_package_version이 없습니다. npm version으로 실행하세요.");
  process.exit(1);
}

const manifestRaw = readFileSync("manifest.json", "utf8");
const manifest = JSON.parse(manifestRaw);
const { minAppVersion } = manifest;
manifest.version = targetVersion;
writeFileSync("manifest.json", JSON.stringify(manifest, null, "\t"));

let versions = {};
if (existsSync("versions.json")) {
  versions = JSON.parse(readFileSync("versions.json", "utf8"));
}
if (!(targetVersion in versions)) {
  versions[targetVersion] = minAppVersion;
  writeFileSync("versions.json", JSON.stringify(versions, null, "\t"));
}
