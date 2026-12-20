import fs from "node:fs";
import path from "node:path";

const sourceCss = path.resolve("src/styles/styles.css");
const targetCss = path.resolve("dist/styles.css");

fs.mkdirSync(path.dirname(targetCss), { recursive: true });
fs.copyFileSync(sourceCss, targetCss);
