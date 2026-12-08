/**
 * Build manuale Windows: crea WayFold-Relay-offline.zip con Relay e ponte TAK.
 * Durata tipica: qualche minuto. Richiede npm, PowerShell e rete solo in build.
 * --dry-run descrive il pacchetto senza compilare, scrivere o scaricare nulla.
 */
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { PORTABLE_FILENAME, writePortableHtml } from "./build-portable.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetZip = path.join(root, "WayFold-Relay-offline.zip");
const staging = path.join(root, ".offline-staging");
const takFiles = ["cot-sink.mjs", "mesh-cot.mjs", "nffi-sink.mjs", "allowlist.ts", "validate.ts", "nffi.ts"];
const NODE_VERSION = "v22.14.0";
const NODE_URL = `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-win-x64.zip`;

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, name.name);
    const d = path.join(dest, name.name);
    if (name.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download fallito: ${url} (${res.status})`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

function extractNodeRuntime(zipPath, destDir) {
  const quote = (value) => `'${value.replace(/'/g, "''")}'`;
  const script = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead(${quote(zipPath)})
    try {
      foreach ($name in @('node.exe', 'LICENSE')) {
        $entry = $archive.GetEntry("node-${NODE_VERSION}-win-x64/$name")
        if ($null -eq $entry) { throw "File Node mancante: $name" }
        $output = if ($name -eq 'LICENSE') { 'NODE-LICENSE.txt' } else { $name }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path ${quote(destDir)} $output))
      }
    } finally { $archive.Dispose() }
  `;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
    stdio: "inherit",
  });
}

function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--dry-run") {
    console.log(`Archivio previsto: ${targetZip}`);
    console.log(`Contenuto: ${PORTABLE_FILENAME}, Avvia-Relay.bat e runtime/ (Relay, ponte TAK, Node ${NODE_VERSION} x64).`);
    console.log("HTML: trasferimento file senza server. Per collegare due WinTAK, avvia il BAT su entrambi.");
    return;
  }
  if (args.length) throw new Error("Opzione non riconosciuta. Usa --dry-run per l'anteprima.");
  if (process.platform !== "win32") throw new Error("La build dello ZIP offline richiede Windows e PowerShell.");
  console.log("Build app (uscita locale: certificati intranet accettati)…");
  execSync("npm run build:offline", { cwd: root, stdio: "inherit" });

  console.log("Certificati HTTPS…");
  execSync("node offline/gen-cert.mjs", { cwd: root, stdio: "inherit", env: { ...process.env, NODE_PATH: path.join(root, "node_modules") } });

  rmrf(staging);
  const pkg = path.join(staging, "WayFold-Relay-offline");
  const runtime = path.join(pkg, "runtime");
  fs.mkdirSync(runtime, { recursive: true });

  console.log("Creo l'HTML autonomo…");
  writePortableHtml(path.join(pkg, PORTABLE_FILENAME));

  console.log("Copia dist e offline…");
  copyDir(path.join(root, "dist"), path.join(runtime, "dist"));
  const offlinePkg = path.join(runtime, "offline");
  fs.mkdirSync(offlinePkg, { recursive: true });
  fs.copyFileSync(path.join(root, "offline", "serve.mjs"), path.join(offlinePkg, "serve.mjs"));
  console.log("Includo il ponte TAK locale, avviato da Relay…");
  fs.mkdirSync(path.join(runtime, "tak"));
  for (const name of takFiles) {
    fs.copyFileSync(path.join(root, "tak", name), path.join(runtime, "tak", name));
  }
  console.log("Uscita Rete (wisp-js)…");
  for (const name of ["package.json", "package-lock.json"]) {
    fs.copyFileSync(path.join(root, "server", "wisp", name), path.join(offlinePkg, name));
  }
  execSync("npm ci --omit=dev --no-audit --no-fund", { cwd: offlinePkg, stdio: "inherit" });
  copyDir(path.join(root, "offline", "certs"), path.join(offlinePkg, "certs"));
  fs.copyFileSync(path.join(root, "offline", "LEGGIMI.txt"), path.join(runtime, "LEGGIMI.txt"));
  fs.copyFileSync(path.join(root, "offline", "Avvia-Relay.bat"), path.join(pkg, "Avvia-Relay.bat"));
  const nodeZip = path.join(staging, "node.zip");
  console.log(`Scarico Node portatile ${NODE_VERSION}…`);
  return download(NODE_URL, nodeZip)
    .then(() => extractNodeRuntime(nodeZip, runtime))
    .then(() => {
      console.log("Crea zip…");
      const outZip = path.join(staging, path.basename(targetZip));
      const quote = (value) => `'${value.replace(/'/g, "''")}'`;
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Add-Type -AssemblyName System.IO.Compression.FileSystem; if (Test-Path -LiteralPath ${quote(outZip)}) { Remove-Item -LiteralPath ${quote(outZip)} -Force }; [IO.Compression.ZipFile]::CreateFromDirectory(${quote(pkg)}, ${quote(outZip)})`,
        ],
        { stdio: "inherit" },
      );
      fs.renameSync(outZip, targetZip);
      rmrf(staging);
      const mb = (fs.statSync(targetZip).size / 1024 / 1024).toFixed(1);
      console.log(`\nFatto: ${targetZip} (${mb} MiB)`);
    });
}

Promise.resolve().then(main).catch((err) => {
  console.error(err);
  process.exit(1);
});
