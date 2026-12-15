// Extracts one file from the asar by path.
// Usage: node extract-asar.mjs <path-inside-asar> [outFile]
import fs from "node:fs";

const ASAR = "D:\\DSH Desktop\\resources\\app.asar";
const target = process.argv[2];
const out = process.argv[3];

const fd = fs.openSync(ASAR, "r");
const head = Buffer.alloc(16);
fs.readSync(fd, head, 0, 16, 0);
const jsonSize = head.readUInt32LE(12);
const jsonBuf = Buffer.alloc(jsonSize);
fs.readSync(fd, jsonBuf, 0, jsonSize, 16);
const index = JSON.parse(jsonBuf.toString("utf8"));

const dataOffsetBase = 16 + jsonSize;
let node = index;
for (const part of target.split("/")) {
  node = node.files?.[part];
  if (!node) {
    console.error("not found:", target);
    process.exit(1);
  }
}

const buf = Buffer.alloc(node.size);
fs.readSync(fd, buf, 0, node.size, dataOffsetBase + Number(node.offset));
fs.closeSync(fd);

const text = buf.toString("utf8");
if (out) {
  fs.writeFileSync(out, text, "utf8");
  console.log(`wrote ${out} (${text.length} chars)`);
} else {
  console.log(text);
}
