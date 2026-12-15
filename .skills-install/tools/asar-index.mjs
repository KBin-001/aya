// Parses the asar header (pickle + JSON index) and lists files matching a pattern.
import fs from "node:fs";

const ASAR = "D:\\DSH Desktop\\resources\\app.asar";
const pattern = process.argv[2] ? new RegExp(process.argv[2], "i") : /./;

const fd = fs.openSync(ASAR, "r");
const head = Buffer.alloc(16);
fs.readSync(fd, head, 0, 16, 0);
const jsonSize = head.readUInt32LE(12);
const jsonBuf = Buffer.alloc(jsonSize);
fs.readSync(fd, jsonBuf, 0, jsonSize, 16);
const index = JSON.parse(jsonBuf.toString("utf8"));
fs.closeSync(fd);

const files = [];
function walk(node, prefix) {
  for (const [name, val] of Object.entries(node.files ?? {})) {
    const p = prefix ? `${prefix}/${name}` : name;
    if (val.files) walk(val, p);
    else files.push({ path: p, size: val.size ?? 0, offset: val.offset });
  }
}
walk(index, "");

console.log(`total entries: ${files.length}`);
const matched = files.filter((f) => pattern.test(f.path));
console.log(`matched ${pattern}: ${matched.length}\n`);
for (const f of matched.slice(0, 120)) {
  console.log(`${String(f.size).padStart(10)}  ${f.path}`);
}
