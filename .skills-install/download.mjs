// Downloads pinned repo tarballs from codeload.github.com.
// git/curl TLS (schannel) is broken on this box; node fetch works.
// Extraction is done separately with bsdtar (sandbox blocks piped stdio from node).
// Usage: node download.mjs

import { mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

const REPOS = [
  {
    id: "ponytail",
    owner: "DietrichGebert",
    repo: "ponytail",
    sha: "e3ba2aa6f1e6f0bc4d69eb09c9f0d0a93af56156",
    dest: "ponytail",
  },
  {
    id: "mattpocock-skills",
    owner: "mattpocock",
    repo: "skills",
    sha: "c55ee46073ed923f86ce59a5eb3b6d895095d1b7",
    dest: "mattpocock-skills",
  },
];

async function downloadOnce(url, out) {
  const res = await fetch(url, { headers: { "User-Agent": "dsh-skills-installer" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(out));
}

async function download(url, out) {
  let lastErr;
  for (let i = 1; i <= 4; i++) {
    try {
      await downloadOnce(url, out);
      return;
    } catch (e) {
      lastErr = e;
      console.log(`  attempt ${i} failed: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
  throw lastErr;
}

await mkdir(here, { recursive: true });

for (const r of REPOS) {
  const tarball = path.join(here, `${r.dest}.tar.gz`);
  console.log(`\n== ${r.owner}/${r.repo} @ ${r.sha.slice(0, 7)}`);

  const url = `https://codeload.github.com/${r.owner}/${r.repo}/tar.gz/${r.sha}`;
  console.log(`  GET ${url}`);
  await download(url, tarball);
  const { size } = await stat(tarball);
  console.log(`  downloaded ${(size / 1024).toFixed(0)} KiB -> ${tarball}`);
}

console.log("\nDONE");
