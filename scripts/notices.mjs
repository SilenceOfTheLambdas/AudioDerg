// Lists the third-party software shipped in AudioDerg, with its licence texts.
// Writes THIRD-PARTY-NOTICES (installed with the app) and the About screen's data.
// Run after changing a dependency: `npm run notices`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const TARGET = "x86_64-unknown-linux-gnu";
/** Installed as dependencies, but only type declarations: nothing of them ships. */
const TYPES_ONLY = ["@types/react", "csstype"];
/** Build tools whose own text ends up in the app: Tailwind's base styles. */
const ALSO_SHIPPED = ["tailwindcss"];
/** Licence files of C code that a crate carries and builds in. */
const VENDORED = {
  aotuv_lancer_vorbis_sys: ["vorbis_vendor/COPYING", "ogg_vendor/COPYING"],
  ogg_next_sys: ["ogg_vendor/COPYING"],
};

const cargo = (...args) =>
  execFileSync(process.env.CARGO ?? "cargo", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

const read = (path) =>
  readFileSync(path, "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .trim();

const licenceFiles = (directory) =>
  readdirSync(directory, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(f.name))
    .map((f) => f.name)
    .sort()
    .map((name) => join(directory, name));

/** The crates linked into the app: no build tools, macros or test helpers. */
function crates() {
  const tree = cargo(
    ...["tree", "--locked", "-p", "audioderg", "-e", "normal,no-proc-macro"],
    ...["--target", TARGET, "--prefix", "none", "-f", "{p}"],
  );
  const wanted = new Set(
    tree
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split(" ").slice(0, 2).join(" ")),
  );
  const { packages } = JSON.parse(
    cargo("metadata", "--locked", "--format-version", "1", "--filter-platform", TARGET),
  );
  return packages
    .filter((p) => p.source && wanted.has(`${p.name} v${p.version}`))
    .map((p) => {
      const directory = dirname(p.manifest_path);
      const vendored = (VENDORED[p.name] ?? []).map((file) => join(directory, file));
      return {
        name: p.name,
        version: p.version,
        licence: p.license,
        url: p.repository ?? `https://crates.io/crates/${p.name}`,
        authors: p.authors,
        texts: [...licenceFiles(directory), ...vendored].map(read),
      };
    });
}

/** The packages bundled into the web view. */
function packages() {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  return Object.entries(lock.packages)
    .map(([path, entry]) => ({ path, name: path.split("node_modules/").at(-1), entry }))
    .filter(
      ({ path, name, entry }) =>
        path && !TYPES_ONLY.includes(name) && (!entry.dev || ALSO_SHIPPED.includes(name)),
    )
    .map(({ path, name, entry }) => {
      const directory = join(root, path);
      if (!existsSync(directory)) throw new Error(`Run npm ci first: ${path} is not installed.`);
      const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
      const repository = manifest.repository?.url ?? manifest.repository ?? manifest.homepage;
      return {
        name,
        version: entry.version,
        licence: manifest.license,
        url: repository?.replace(/^git\+/, "").replace(/\.git$/, "") ?? `https://npmjs.com/package/${name}`,
        authors: manifest.author ? [manifest.author.name ?? manifest.author] : [],
        texts: licenceFiles(directory).map(read),
      };
    });
}

/**
 * The text for a crate that publishes none, under a licence it offers. Standard
 * texts are taken from crates that do carry them.
 */
function missingText(component, all) {
  const standard = (start) => {
    const found = all.flatMap((c) => c.texts).filter((t) => t.trimStart().startsWith(start));
    if (!found.length) throw new Error(`No copy of the ${start} licence to reuse.`);
    // The commonest wording.
    const count = (text) => found.filter((t) => t === text).length;
    return found.sort((a, b) => count(b) - count(a) || a.localeCompare(b))[0];
  };
  const { licence, authors, name } = component;
  const holder = authors.join(", ") || `the ${name} authors`;
  if (licence.includes("Apache-2.0")) return standard("Apache License");
  if (licence === "MPL-2.0") return standard("Mozilla Public License Version 2.0");
  if (licence === "MIT") return `MIT License\n\nCopyright (c) ${holder}\n\n${MIT}`;
  if (licence === "BSD-3-Clause") return `Copyright (c) ${holder}\n\n${BSD_3}`;
  throw new Error(`${name} has no licence file, and there is no text here for ${licence}.`);
}

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const BSD_3 = `Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors
   may be used to endorse or promote products derived from this software
   without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.`;

const all = [...crates(), ...packages()];
for (const component of all) {
  if (!component.texts.length) component.texts = [missingText(component, all)];
}

// Parts of other projects that no package lists.
const rust = all.find((c) => c.name === "serde");
all.push(
  {
    name: "Rust standard library",
    version: "",
    licence: "MIT OR Apache-2.0",
    url: "https://github.com/rust-lang/rust",
    texts: rust.texts,
  },
  {
    name: "SQLite",
    version: "",
    licence: "Public domain",
    url: "https://sqlite.org/copyright.html",
    texts: [
      "SQLite is in the public domain. Its authors disclaim copyright to the code. See https://sqlite.org/copyright.html.",
    ],
  },
);
all.sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));

// Each different text is kept once.
const texts = [];
const indexes = new Map();
const components = all.map(({ name, version, licence, url, texts: own }) => ({
  name,
  version,
  licence,
  url,
  texts: [
    ...new Set(
      own.map((text) => {
        const key = text.replace(/\s+/g, " ");
        if (!indexes.has(key)) indexes.set(key, texts.push(text) - 1);
        return indexes.get(key);
      }),
    ),
  ],
}));

const label = (c) => (c.version ? `${c.name} ${c.version}` : c.name);
const rule = "=".repeat(78);
const notices = [
  "AudioDerg includes the third-party software below. Each is listed with its",
  "licence and where its source code can be had. The licence texts follow.",
  "",
  ...components.map((c) => `${label(c)} (${c.licence})\n    ${c.url}`),
  ...texts.map((text, i) => {
    const users = components.filter((c) => c.texts.includes(i)).map(label);
    return `\n${rule}\nApplies to: ${users.join(", ")}\n${rule}\n\n${text}`;
  }),
];

writeFileSync(join(root, "THIRD-PARTY-NOTICES"), `${notices.join("\n")}\n`);
writeFileSync(
  join(root, "src/features/about/notices.json"),
  `${JSON.stringify({ components, texts }, null, 1)}\n`,
);
console.log(`${components.length} components, ${texts.length} licence texts.`);
