import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
const targetName = `fuzen-ui-${pkg.version}.tgz`;

const packedName = execSync("npm pack --silent", { encoding: "utf8" }).trim().split(/\r?\n/).pop();
if (!packedName || !fs.existsSync(packedName)) {
  throw new Error(`Expected npm pack to produce a tarball, got: ${packedName ?? "(empty)"}`);
}

if (packedName !== targetName) {
  if (fs.existsSync(targetName)) {
    fs.rmSync(targetName, { force: true });
  }
  fs.renameSync(packedName, targetName);
}

console.log(`Packed release asset: ${path.resolve(targetName)}`);
