// Copies a file, replacing the value of every environment variable whose name ends in KEY, TOKEN,
// SECRET, PASSWORD or URL (ORDER 36 A1a). Used by run-quiet.sh before any output leaves the step.
import fs from 'node:fs';

const [, , inPath, outPath] = process.argv;
const NAME = /(KEY|TOKEN|SECRET|PASSWORD|URL)$/;
let text = fs.readFileSync(inPath, 'utf8');
for (const [name, value] of Object.entries(process.env)) {
  if (!NAME.test(name) || !value) continue;
  text = text.split(value).join(`[${name} replaced]`);
}
fs.writeFileSync(outPath, text);
