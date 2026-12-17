#!/usr/bin/env node
/**
 * MyCo Action-Parity PR Context Collector
 * Mirrors Myco-backend's pre-LLM context pipeline locally so pre-push reviews
 * inspect the EXACT same cumulative PR diff, line-numbered patches, 2-hop imports,
 * reverse callers, sibling tests, and static signals as GitHub Actions.
 *
 * Usage:
 *   node collect_pr_context.mjs [--repo <dir>] [--base <ref>] [--max-hops 2] [--max-chars 160000] [--out <file>]
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";

const LOCKFILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "composer.lock",
  "gemfile.lock",
  "cargo.lock",
  "poetry.lock",
]);

const IGNORE_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  ".next",
  ".git",
  "coverage",
  ".nyc_output",
  "target",
  "out",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".java", ".sql", ".py", ".go"]);
const TEST_MARKERS = [".test.", ".spec.", "-test.", "-spec.", "_test.", "_spec."];

function parseArgs(argv) {
  const opts = {
    repo: process.cwd(),
    base: "",
    maxHops: 2,
    maxChars: 160_000,
    out: "",
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--repo" && argv[i + 1]) opts.repo = argv[++i];
    else if (a === "--base" && argv[i + 1]) opts.base = argv[++i];
    else if (a === "--max-hops" && argv[i + 1]) opts.maxHops = Math.max(1, parseInt(argv[++i], 10) || 2);
    else if (a === "--max-chars" && argv[i + 1]) opts.maxChars = Math.max(20_000, parseInt(argv[++i], 10) || 160_000);
    else if (a === "--out" && argv[i + 1]) opts.out = argv[++i];
  }
  return opts;
}

function runGit(repoRoot, args, allowFail = false) {
  try {
    return execFileSync("git", ["-C", repoRoot, ...args], {
      encoding: "utf-8",
      maxBuffer: 50 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (allowFail) return null;
    throw err;
  }
}

function tryGhPrInfo(repoRoot) {
  try {
    const raw = execFileSync(
      "gh",
      ["pr", "view", "--json", "number,title,body,baseRefName,headRefName,url,state,files,reviews,comments"],
      { cwd: repoRoot, encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], timeout: 6000 }
    );
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function resolveBaseRef(repoRoot, explicitBase, prInfo) {
  const candidates = [
    explicitBase,
    prInfo?.baseRefName ? `origin/${prInfo.baseRefName}` : "",
    prInfo?.baseRefName || "",
    "origin/main",
    "origin/master",
    "upstream/main",
    "main",
    "master",
  ].filter(Boolean);

  for (const ref of candidates) {
    const verified = runGit(repoRoot, ["rev-parse", "--verify", "--quiet", ref], true);
    if (verified !== null) return ref;
  }
  return "HEAD~1";
}

function annotatePatchWithLineNumbers(patch) {
  const lines = patch.split("\n");
  const annotated = [];
  let newLine = 0;
  let oldLine = 0;

  for (const line of lines) {
    const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      oldLine = parseInt(hunkMatch[1], 10);
      newLine = parseInt(hunkMatch[2], 10);
      annotated.push(line);
      continue;
    }
    if (line === "\\ No newline at end of file") {
      annotated.push(line);
      continue;
    }
    if (line.startsWith("+")) {
      annotated.push(`+${newLine}: ${line.slice(1)}`);
      newLine++;
    } else if (line.startsWith("-")) {
      annotated.push(`-${oldLine}: ${line.slice(1)}`);
      oldLine++;
    } else {
      const content = line.length > 0 ? line.slice(1) : "";
      annotated.push(` ${newLine}: ${content}`);
      newLine++;
      oldLine++;
    }
  }
  return annotated.join("\n");
}

function splitDiffByFile(rawDiff) {
  const files = [];
  const chunks = rawDiff.split(/^diff --git /m).filter(Boolean);
  for (const chunk of chunks) {
    const lines = chunk.split("\n");
    const headerMatch = lines[0]?.match(/^a\/(.+?) b\/(.+)$/);
    const filename = headerMatch ? headerMatch[2] : "";
    if (!filename) continue;
    const hunkStart = lines.findIndex((l) => l.startsWith("@@ ") || l.startsWith("Binary files "));
    const patch = hunkStart >= 0 ? lines.slice(hunkStart).join("\n") : "";
    let status = "modified";
    if (chunk.includes("\nnew file mode ")) status = "added";
    else if (chunk.includes("\ndeleted file mode ")) status = "removed";
    else if (chunk.includes("\nrename from ")) status = "renamed";
    files.push({ filename, status, patch });
  }
  return files;
}

function extractRelativeImports(content, ext) {
  const specs = new Set();
  if (ext === ".java") {
    const re = /^\s*import\s+(?:static\s+)?([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\s*;/gm;
    let m;
    while ((m = re.exec(content)) !== null) specs.add(m[1]);
    return Array.from(specs);
  }
  const re = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*)['"](\.[^'"]+)['"]/g;
  let m;
  while ((m = re.exec(content)) !== null) specs.add(m[1]);
  // Also match TypeScript Next.js `@/` alias imports relative to repo root
  const aliasRe = /(?:import\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*)['"]@\/([^'"]+)['"]/g;
  while ((m = aliasRe.exec(content)) !== null) specs.add(`@/${m[1]}`);
  return Array.from(specs);
}

function resolveImportFile(repoRoot, fromAbs, spec) {
  let base;
  if (spec.startsWith("@/")) {
    base = path.resolve(repoRoot, spec.slice(2));
  } else if (spec.startsWith(".")) {
    base = path.resolve(path.dirname(fromAbs), spec);
  } else {
    return null;
  }

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    `${base}.mjs`,
    `${base}.json`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    path.join(base, "index.js"),
  ];
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {}
  }
  return null;
}

function collectImportsAndSiblings(repoRoot, changedFiles, maxHops, maxChars) {
  const visited = new Set();
  const included = [];
  const skippedForBudget = [];
  const discoveredTests = new Set();
  let totalChars = 0;

  function findTestSiblings(absPath) {
    const dir = path.dirname(absPath);
    const ext = path.extname(absPath);
    const base = path.basename(absPath, ext);
    const candidates = [
      path.join(dir, `${base}.test.ts`),
      path.join(dir, `${base}.test.tsx`),
      path.join(dir, `${base}.spec.ts`),
      path.join(repoRoot, "tests", `${base}.test.ts`),
      path.join(repoRoot, "tests", `${base}.spec.ts`),
      path.join(dir, "__tests__", `${base}.test.ts`),
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) discoveredTests.add(path.relative(repoRoot, c));
    }
  }

  // Breadth-first traversal so every changed file (hop 0) and direct import (hop 1)
  // is prioritized ahead of deeper transitive files (hop 2).
  const queue = [];
  for (const cf of changedFiles) {
    if (cf.status === "removed") continue;
    const abs = path.resolve(repoRoot, cf.filename);
    if (TEST_MARKERS.some((m) => path.basename(abs).includes(m))) {
      discoveredTests.add(cf.filename);
      continue;
    }
    queue.push({ absPath: abs, depth: 0 });
  }

  while (queue.length > 0) {
    const { absPath, depth } = queue.shift();
    if (depth > maxHops) continue;
    if (visited.has(absPath) || !fs.existsSync(absPath)) continue;
    const rel = path.relative(repoRoot, absPath);
    if (rel.startsWith("..") || rel.split(path.sep).some((seg) => IGNORE_DIRS.has(seg))) continue;
    const ext = path.extname(absPath);
    if (!CODE_EXTS.has(ext) && ext !== ".json") continue;

    visited.add(absPath);
    if (TEST_MARKERS.some((m) => path.basename(absPath).includes(m))) {
      discoveredTests.add(rel);
      continue;
    }

    let content = "";
    try {
      content = fs.readFileSync(absPath, "utf-8");
    } catch {
      continue;
    }
    if (totalChars + content.length <= maxChars) {
      totalChars += content.length;
      included.push({ path: rel, hop: depth, chars: content.length });
    } else {
      skippedForBudget.push({ path: rel, hop: depth, chars: content.length });
    }
    findTestSiblings(absPath);

    if (depth < maxHops) {
      for (const spec of extractRelativeImports(content, ext)) {
        const next = resolveImportFile(repoRoot, absPath, spec);
        if (next && !visited.has(next)) queue.push({ absPath: next, depth: depth + 1 });
      }
    }
  }

  return { included, skippedForBudget, discoveredTests: Array.from(discoveredTests) };
}

function extractExportedSymbols(content) {
  const symbols = new Set();
  const re = /export\s+(?:async\s+)?(?:function|class|const|let|type|interface|enum)\s+([A-Za-z_$][\w$]{3,})/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    symbols.add(m[1]);
    if (symbols.size >= 12) break;
  }
  return Array.from(symbols);
}

function findReverseCallers(repoRoot, changedFiles) {
  const callers = new Map();
  for (const cf of changedFiles) {
    const terms = new Set();
    const stem = path.basename(cf.filename, path.extname(cf.filename));
    if (stem && stem !== "index" && stem !== "route" && stem !== "page" && stem.length >= 4) {
      terms.add(stem);
    }
    const apiRouteMatch = cf.filename.match(/^(?:src\/)?app(\/api\/.+)\/route\.(?:ts|js|tsx|jsx)$/);
    if (apiRouteMatch) {
      terms.add(apiRouteMatch[1]);
    }
    try {
      const abs = path.resolve(repoRoot, cf.filename);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
        const content = fs.readFileSync(abs, "utf-8");
        for (const sym of extractExportedSymbols(content)) terms.add(sym);
      }
    } catch {}

    const fileHits = new Set();
    for (const term of Array.from(terms).slice(0, 6)) {
      try {
        const out = execFileSync(
          "git",
          ["-C", repoRoot, "grep", "-l", "--fixed-strings", term, "--", "src/", "app/", "lib/", "tests/", "supabase/"],
          { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 5 * 1024 * 1024 }
        );
        for (const line of out.split("\n")) {
          const hit = line.trim();
          if (hit && hit !== cf.filename) fileHits.add(hit);
          if (fileHits.size >= 18) break;
        }
      } catch {}
    }
    if (fileHits.size > 0) callers.set(cf.filename, Array.from(fileHits));
  }
  return callers;
}

function collectSchemaAndContractSignals(repoRoot, changedFiles) {
  const signals = [];
  try {
    // A. SQLite vs Supabase SQL migration column parity for overlapping tables
    const schemaPath = path.join(repoRoot, "src/dashboard/db/schema.ts");
    const dbPath = path.join(repoRoot, "src/dashboard/db/database.ts");
    const supaDir = path.join(repoRoot, "supabase");
    if (fs.existsSync(schemaPath) && fs.existsSync(supaDir)) {
      const sqCols = new Map();
      for (const p of [schemaPath, dbPath]) {
        if (!fs.existsSync(p)) continue;
        const src = fs.readFileSync(p, "utf-8");
        for (const m of src.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\);/gi)) {
          const tbl = m[1];
          if (!sqCols.has(tbl)) sqCols.set(tbl, new Set());
          for (const rawLine of m[2].split("\n")) {
            const line = rawLine.trim().replace(/,$/, "");
            if (!line || line.startsWith("--") || /^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT)\b/i.test(line)) continue;
            const col = line.split(/\s+/)[0].replace(/"/g, "");
            if (col) sqCols.get(tbl).add(col);
          }
        }
        for (const m of src.matchAll(/ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+(?:IF NOT EXISTS\s+)?(\w+)/gi)) {
          if (!sqCols.has(m[1])) sqCols.set(m[1], new Set());
          sqCols.get(m[1]).add(m[2]);
        }
      }

      const pgCols = new Map();
      const sqlFiles = [];
      const walkSql = (dir) => {
        if (!fs.existsSync(dir)) return;
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) walkSql(full);
          else if (ent.name.endsWith(".sql")) sqlFiles.push(full);
        }
      };
      walkSql(supaDir);
      for (const sf of sqlFiles) {
        const sql = fs.readFileSync(sf, "utf-8");
        for (const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(?:(?:public|myco)\.)?(\w+)\s*\(([\s\S]*?)\);/gi)) {
          const tbl = m[1];
          if (!pgCols.has(tbl)) pgCols.set(tbl, new Set());
          for (const rawLine of m[2].split("\n")) {
            const line = rawLine.trim().replace(/,$/, "");
            if (!line || line.startsWith("--") || /^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT)\b/i.test(line)) continue;
            const col = line.split(/\s+/)[0].replace(/"/g, "");
            if (col) pgCols.get(tbl).add(col);
          }
        }
        for (const m of sql.matchAll(/ALTER TABLE\s+(?:IF EXISTS\s+)?(?:(?:public|myco)\.)?(\w+)\s+ADD COLUMN\s+(?:IF NOT EXISTS\s+)?(\w+)/gi)) {
          if (!pgCols.has(m[1])) pgCols.set(m[1], new Set());
          pgCols.get(m[1]).add(m[2]);
        }
      }

      const INTENTIONAL_LOCAL_ONLY = new Set(["raw_password"]);
      for (const [tbl, sCols] of sqCols.entries()) {
        if (!pgCols.has(tbl)) continue;
        const pCols = pgCols.get(tbl);
        const missing = Array.from(sCols).filter((c) => !pCols.has(c) && !INTENTIONAL_LOCAL_ONLY.has(c)).sort();
        if (missing.length > 0) {
          signals.push(`[SCHEMA-PARITY] Table "${tbl}": SQLite columns missing from supabase SQL migrations/schema: ${missing.join(", ")}`);
        }
      }
    }

    // B. Edge Function single-file index.dashboard.ts sync check
    const edgeRoot = path.join(repoRoot, "supabase/functions");
    if (fs.existsSync(edgeRoot)) {
      for (const ent of fs.readdirSync(edgeRoot, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const fnDir = path.join(edgeRoot, ent.name);
        const hPath = path.join(fnDir, "handler.ts");
        const iPath = path.join(fnDir, "index.ts");
        const dPath = path.join(fnDir, "index.dashboard.ts");
        if (fs.existsSync(hPath) && fs.existsSync(iPath) && fs.existsSync(dPath)) {
          const hSrc = fs.readFileSync(hPath, "utf-8");
          const iSrc = fs.readFileSync(iPath, "utf-8").replace('import { validateAuth, validatePayload, toRow } from "./handler.ts";\n', "");
          const dSrc = fs.readFileSync(dPath, "utf-8");
          if (!dSrc.includes(hSrc.trim()) || !dSrc.includes(iSrc.trim())) {
            signals.push(`[EDGE-SYNC] supabase/functions/${ent.name}/index.dashboard.ts is out of sync with handler.ts + index.ts.`);
          }
        }
      }
    }

    // C. Metrics emitter <-> Edge Function handler <-> Supabase pr_review_metrics contract parity
    const reporterPath = path.join(repoRoot, "src/output/metricsReporter.ts");
    const ingestHandlerPath = path.join(repoRoot, "supabase/functions/ingest-metrics/handler.ts");
    if (fs.existsSync(reporterPath) && fs.existsSync(ingestHandlerPath)) {
      const repSrc = fs.readFileSync(reporterPath, "utf-8");
      const hSrc = fs.readFileSync(ingestHandlerPath, "utf-8");
      for (const field of ["credential_source", "llm_verification"]) {
        if (repSrc.includes(field) && !hSrc.includes(field)) {
          signals.push(`[CONTRACT-DRIFT] src/output/metricsReporter.ts emits "${field}" but supabase/functions/ingest-metrics/handler.ts omits it.`);
        }
      }
    }

    // D. Changed validator/security helpers with unused object-param properties (e.g., baseUrl)
    for (const cf of changedFiles) {
      if (cf.status === "removed" || !/\.(?:ts|js)$/.test(cf.filename)) continue;
      const abs = path.resolve(repoRoot, cf.filename);
      if (!fs.existsSync(abs)) continue;
      const src = fs.readFileSync(abs, "utf-8");
      for (const m of src.matchAll(/(?:export\s+)?(?:async\s+)?function\s+(default\w*Validator\w*|validate\w+)\s*\(\s*params\s*:\s*\{([\s\S]{0,240}?)\}/g)) {
        const fnName = m[1];
        const paramsBody = m[2];
        if (/\bbaseUrl\??\s*:/.test(paramsBody)) {
          const fnStart = m.index ?? 0;
          const fnWindow = src.slice(fnStart, Math.min(src.length, fnStart + 4000));
          const bodyAfterSig = fnWindow.slice(m[0].length);
          if (!bodyAfterSig.includes("baseUrl")) {
            signals.push(`[PARAM-IGNORED] ${cf.filename}: ${fnName}() accepts "baseUrl" in params but never reads params.baseUrl.`);
          }
        }
      }
    }

    // E. Identity uniqueness constraint parity (SQLite + Supabase)
    if (fs.existsSync(schemaPath) && fs.existsSync(supaDir)) {
      const sqliteText =
        fs.readFileSync(schemaPath, "utf-8") +
        "\n" +
        (fs.existsSync(dbPath) ? fs.readFileSync(dbPath, "utf-8") : "");
      if (!sqliteText.includes("uq_users_github_user_id")) {
        signals.push(`[UNIQUE-INDEX-PARITY] SQLite schema/database is missing UNIQUE index uq_users_github_user_id on users(github_user_id).`);
      }
    }

    // F. Supported GitHub secret name parity across workflow template, repo status detector, runner, and CLI doctor
    const wfPath = path.join(repoRoot, "src/github-app/repositoryWorkflow.ts");
    const statusSvcPath = path.join(repoRoot, "src/dashboard/services/repoLlmStatusService.ts");
    const runnerPath = path.join(repoRoot, "src/customer-runner/reviewRunner.ts");
    const cliInitPath = path.join(repoRoot, "src/cli/init.ts");
    if (fs.existsSync(wfPath) && fs.existsSync(statusSvcPath) && fs.existsSync(runnerPath)) {
      const wfSrc = fs.readFileSync(wfPath, "utf-8");
      const statusSrc = fs.readFileSync(statusSvcPath, "utf-8");
      const runnerSrc = fs.readFileSync(runnerPath, "utf-8");
      const cliInitSrc = fs.existsSync(cliInitPath) ? fs.readFileSync(cliInitPath, "utf-8") : "";
      const wfSecrets = new Set(Array.from(wfSrc.matchAll(/secrets\.([A-Z0-9_]+)/g), (m) => m[1]));
      const statusSecretsBlock = statusSrc.match(/SUPPORTED_GITHUB_LLM_SECRET_NAMES\s*=\s*\[([\s\S]*?)\]/)?.[1] || "";
      const statusSecrets = new Set(Array.from(statusSecretsBlock.matchAll(/"([A-Z0-9_]+)"/g), (m) => m[1]));
      const runnerSecrets = new Set(
        Array.from(runnerSrc.matchAll(/process\.env\.([A-Z0-9_]+_KEY)/g), (m) => m[1]).filter(
          (k) => k !== "METRICS_API_KEY" && k !== "MYCO_VAULT_API_KEY"
        )
      );
      const cliInitSecrets = new Set(
        Array.from(cliInitSrc.matchAll(/process\.env\.([A-Z0-9_]+_KEY)/g), (m) => m[1]).filter(
          (k) => k !== "METRICS_API_KEY" && k !== "MYCO_VAULT_API_KEY"
        )
      );
      const acceptedSecrets = new Set([...runnerSecrets, ...cliInitSecrets]);
      for (const sec of acceptedSecrets) {
        const sourceLabel = runnerSecrets.has(sec) ? "reviewRunner.ts" : "cli/init.ts";
        if (!wfSecrets.has(sec)) {
          signals.push(`[SECRET-NAME-PARITY] ${sec} is supported in ${sourceLabel} but missing from getWorkflowTemplate() in repositoryWorkflow.ts.`);
        }
        if (!statusSecrets.has(sec)) {
          signals.push(`[SECRET-NAME-PARITY] ${sec} is supported in ${sourceLabel} but missing from SUPPORTED_GITHUB_LLM_SECRET_NAMES in repoLlmStatusService.ts.`);
        }
      }
    }

    // G. Vault provider parity across llmClientFactory, llmVaultService, types.ts, and frontend UI
    const factoryPath = path.join(repoRoot, "src/llm/llmClientFactory.ts");
    const vaultSvcPath = path.join(repoRoot, "src/dashboard/services/llmVaultService.ts");
    const appJsPath = path.join(repoRoot, "src/dashboard/frontend/app.js");
    if (fs.existsSync(factoryPath) && fs.existsSync(vaultSvcPath)) {
      const factorySrc = fs.readFileSync(factoryPath, "utf-8");
      const vaultSrc = fs.readFileSync(vaultSvcPath, "utf-8");
      const appSrc = fs.existsSync(appJsPath) ? fs.readFileSync(appJsPath, "utf-8") : "";
      const vaultBlock = vaultSrc.match(/SUPPORTED_LLM_VAULT_PROVIDERS[^=]*=\s*\[([\s\S]*?)\]/)?.[1] || "";
      const vaultProviders = new Set(Array.from(vaultBlock.matchAll(/"([a-z0-9_-]+)"/g), (m) => m[1]));
      for (const p of ["openai", "anthropic", "grok", "groq"]) {
        if (factorySrc.includes(`"${p}"`) && !vaultProviders.has(p)) {
          signals.push(`[VAULT-PROVIDER-PARITY] Provider "${p}" is supported in llmClientFactory.ts but missing from SUPPORTED_LLM_VAULT_PROVIDERS in llmVaultService.ts.`);
        }
        if (vaultProviders.has(p) && !vaultSrc.includes(`params.provider === "${p}"`)) {
          signals.push(`[VAULT-PROVIDER-PARITY] Provider "${p}" is in SUPPORTED_LLM_VAULT_PROVIDERS but missing endpoint handler in defaultProviderKeyValidator().`);
        }
        if (appSrc && vaultProviders.has(p) && !appSrc.includes(`"${p}"`)) {
          signals.push(`[VAULT-PROVIDER-PARITY] Provider "${p}" is in SUPPORTED_LLM_VAULT_PROVIDERS but missing in src/dashboard/frontend/app.js.`);
        }
      }
    }
  } catch {}
  return signals;
}

function runDeterministicStaticChecks(repoRoot, changedFiles) {
  const alerts = [];
  const resolvedRoot = path.resolve(repoRoot) + path.sep;
  for (const cf of changedFiles) {
    if (cf.status === "removed") continue;
    const abs = path.resolve(repoRoot, cf.filename);
    if (!abs.startsWith(resolvedRoot) || !fs.existsSync(abs)) continue;

    // 1. Java removed import still referenced (mirrors src/static/javaImportCheck.ts)
    if (cf.filename.endsWith(".java") && cf.patch) {
      try {
        const source = fs.readFileSync(abs, "utf-8");
        const noImports = source.replace(/^\s*import\s+[^;]+;\s*$/gm, "");
        for (const m of cf.patch.matchAll(/^[-]\s*import\s+([\w.]+)\.([A-Za-z_$][\w$]*)\s*;/gm)) {
          const simple = m[2];
          if (new RegExp(`\\b${simple.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(noImports)) {
            alerts.push(`[STATIC/Java] ${cf.filename}: Removed import ${m[1]}.${simple} is still referenced in file.`);
          }
        }
      } catch {}
    }

    // 2. SQL function return-type replace & security definer search_path sanity
    if (cf.filename.endsWith(".sql")) {
      try {
        const sql = fs.readFileSync(abs, "utf-8");
        if (/security\s+definer/i.test(sql) && !/set\s+search_path\s*=/i.test(sql)) {
          alerts.push(`[STATIC/SQL] ${cf.filename}: SECURITY DEFINER function missing explicit SET search_path.`);
        }
      } catch {}
    }
  }

  for (const sig of collectSchemaAndContractSignals(repoRoot, changedFiles)) {
    alerts.push(sig);
  }

  // Check multi-repo config presence
  const projectJson = path.join(repoRoot, ".myco", "project.json");
  if (fs.existsSync(projectJson)) {
    alerts.push(`[MULTI-REPO] .myco/project.json detected — check cross-repo consumer/exporter contracts.`);
  }
  return alerts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const repoRoot = (runGit(opts.repo, ["rev-parse", "--show-toplevel"]) || opts.repo).trim();
  const branch = (runGit(repoRoot, ["branch", "--show-current"], true) || "").trim();
  const prInfo = tryGhPrInfo(repoRoot);
  const baseRef = resolveBaseRef(repoRoot, opts.base, prInfo);
  const mergeBase = (runGit(repoRoot, ["merge-base", baseRef, "HEAD"], true) || baseRef).trim();

  // Cumulative PR diff (mergeBase -> HEAD + working tree uncommitted changes)
  const committedDiff = runGit(repoRoot, ["diff", "--unified=5", `${mergeBase}..HEAD`], true) || "";
  const workingDiff = runGit(repoRoot, ["diff", "--unified=5", "HEAD"], true) || "";
  const untracked = (runGit(repoRoot, ["ls-files", "--others", "--exclude-standard"], true) || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const commits = (runGit(repoRoot, ["log", "--oneline", `${mergeBase}..HEAD`], true) || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  // Use cumulative `git diff mergeBase` (compares mergeBase directly against current working tree + staged!)
  // Wait: git diff <mergeBase> without HEAD includes committed + staged + unstaged tracked modifications!
  const cumulativeRaw = runGit(repoRoot, ["diff", "--unified=5", mergeBase], true) || committedDiff || workingDiff;
  const changedFiles = splitDiffByFile(cumulativeRaw);
  for (const uf of untracked) {
    if (!changedFiles.some((f) => f.filename === uf)) {
      let body = "";
      try {
        const raw = fs.readFileSync(path.resolve(repoRoot, uf), "utf-8");
        const numbered = raw.split("\n").map((l, idx) => `+${idx + 1}: ${l}`).join("\n");
        body = numbered;
      } catch {}
      changedFiles.push({ filename: uf, status: "added", patch: body, isUntracked: true });
    }
  }

  const graph = collectImportsAndSiblings(repoRoot, changedFiles, opts.maxHops, opts.maxChars);
  const reverseCallers = findReverseCallers(repoRoot, changedFiles);
  const staticAlerts = runDeterministicStaticChecks(repoRoot, changedFiles);

  const out = [];
  out.push(`# MyCo Action-Parity Context`);
  out.push(`- **Repo:** ${repoRoot}`);
  out.push(`- **Branch:** ${branch || "(detached)"} -> **Base:** ${baseRef} (merge-base \`${mergeBase.slice(0, 8)}\`)`);
  if (prInfo) {
    out.push(`- **Open PR:** #${prInfo.number} — ${prInfo.title} (${prInfo.url})`);
    out.push(`- **PR Description:**\n${prInfo.body?.trim() ? prInfo.body.trim() : "_Empty_"}`);
    const existingFeedback = [
      ...(prInfo.reviews || []).filter((r) => r.body?.trim()).map((r) => `  - Review (${r.state}): ${r.body.split("\n")[0].slice(0, 140)}`),
      ...(prInfo.comments || []).filter((c) => c.body?.trim()).map((c) => `  - Comment: ${c.body.split("\n")[0].slice(0, 140)}`),
    ];
    if (existingFeedback.length > 0) {
      out.push(`- **Existing PR Review/Comment Threads:**\n${existingFeedback.slice(0, 15).join("\n")}`);
    }
  } else if (commits.length > 0) {
    out.push(`- **Commits in PR/Branch (${commits.length}):**\n${commits.slice(0, 25).map((c) => `  - ${c}`).join("\n")}`);
  }

  out.push(`\n## 1. Changed Files (${changedFiles.length})`);
  for (const f of changedFiles) {
    const isLock = LOCKFILES.has(path.basename(f.filename).toLowerCase());
    out.push(`- \`${f.filename}\` (${f.status})${isLock ? " [lockfile omitted]" : ""}`);
  }

  out.push(`\n## 2. Import Graph (${graph.included.length} files included, depth <= ${opts.maxHops})`);
  for (const item of graph.included) {
    out.push(`- \`${item.path}\` (hop ${item.hop}, ${item.chars} chars)`);
  }
  if (graph.skippedForBudget.length > 0) {
    out.push(`\n### Deferred Beyond Context Char Budget (${graph.skippedForBudget.length} — inspect directly with read_file)`);
    for (const item of graph.skippedForBudget.slice(0, 40)) {
      out.push(`- \`${item.path}\` (hop ${item.hop}, ${item.chars} chars)`);
    }
  }

  out.push(`\n## 3. Reverse Callers / Dependents`);
  if (reverseCallers.size === 0) {
    out.push(`_None matched by file stem grep._`);
  } else {
    for (const [src, hits] of reverseCallers.entries()) {
      out.push(`- \`${src}\` referenced in: ${hits.map((h) => `\`${h}\``).join(", ")}`);
    }
  }

  out.push(`\n## 4. Discovered Related Tests (${graph.discoveredTests.length})`);
  if (graph.discoveredTests.length === 0) {
    out.push(`_No co-located or matching test files found._`);
  } else {
    for (const t of graph.discoveredTests) out.push(`- \`${t}\``);
  }

  if (staticAlerts.length > 0) {
    out.push(`\n## 4b. Static & Config Signals (${staticAlerts.length})`);
    for (const alert of staticAlerts) out.push(`- ${alert}`);
  }

  out.push(`\n## 5. Line-Numbered Cumulative Diff`);
  let budget = opts.maxChars;
  const omittedDiffFiles = [];
  for (const f of changedFiles) {
    if (LOCKFILES.has(path.basename(f.filename).toLowerCase())) continue;
    out.push(`\n### ${f.status.toUpperCase()}: ${f.filename}`);
    if (!f.patch) continue;
    const annotated = f.isUntracked ? f.patch : annotatePatchWithLineNumbers(f.patch);
    const slice = annotated.length > 14_000 ? `${annotated.slice(0, 14_000)}\n... (truncated — inspect full file directly)` : annotated;
    if (budget <= 0) {
      omittedDiffFiles.push(f.filename);
      out.push(`*(Omitted for budget — inspect directly with read_file)*`);
      continue;
    }
    budget -= slice.length;
    out.push("```diff\n" + slice + "\n```");
  }
  if (omittedDiffFiles.length > 0) {
    out.splice(
      out.indexOf("\n## 5. Line-Numbered Cumulative Diff"),
      0,
      `\n### Omitted-Diff Changed Files (${omittedDiffFiles.length} — inspect directly with read_file or read-only subagents)\n` +
        omittedDiffFiles.map((p) => `- \`${p}\``).join("\n")
    );
  }

  const finalOutput = out.join("\n");
  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, finalOutput, "utf-8");
    console.log(`Wrote MyCo context (${changedFiles.length} files, ${graph.included.length} graph files) to ${opts.out}`);
  } else {
    process.stdout.write(finalOutput + "\n");
  }
}

main();
