import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check, snapshot } from "../src/snapshot.js";

const BIN = fileURLToPath(new URL("../bin/mcp-token-cost.js", import.meta.url));
const FIXTURE = fileURLToPath(new URL("../fixtures/server.mjs", import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mct-cli-"));
const run = (args, env = {}) => spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8", env: { ...process.env, NO_COLOR: "1", GITHUB_STEP_SUMMARY: "", ...env } });
const stdioArg = `"${process.execPath}" "${FIXTURE}"`;

test("scan a saved tools/list as JSON", () => {
  const f = path.join(tmp, "tools.json");
  fs.writeFileSync(f, JSON.stringify({ tools: [{ name: "a", description: "Alpha." }, { name: "b" }] }));
  const r = run(["scan", "--tools", f, "--format", "json"]);
  assert.equal(r.status, 0, r.stderr);
  const m = JSON.parse(r.stdout);
  assert.equal(m.totals.tools, 2);
  assert.equal(m.totals.tokens, m.servers[0].total);
});

test("scan a stdio server, text report", () => {
  const r = run(["--stdio", stdioArg, "--name", "fx"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /MCP tool definitions: [\d,]+ tokens/);
  assert.match(r.stdout, /fx/);
  assert.match(r.stdout, /REPEATED_TEXT/);
});

test("html and sarif reports", () => {
  const h = path.join(tmp, "r.html");
  assert.equal(run(["--stdio", stdioArg, "--format", "html", "--out", h]).status, 0);
  const page = fs.readFileSync(h, "utf8");
  assert.match(page, /<title>MCP token cost<\/title>/);
  assert.doesNotMatch(page, /<script/);
  const s = run(["--stdio", stdioArg, "--format", "sarif"]);
  const sarif = JSON.parse(s.stdout);
  assert.equal(sarif.version, "2.1.0");
  assert.ok(sarif.runs[0].results.length > 0);
});

test("--fail-on exits 1 when a finding reaches the level", () => {
  assert.equal(run(["--stdio", stdioArg, "--fail-on", "low"]).status, 1);
  assert.equal(run(["--stdio", stdioArg, "--fail-on", "high"]).status, 0);
  assert.equal(run(["--stdio", stdioArg, "--fail-on", "high"], { FIXTURE_MODE: "shuffle" }).status, 1);
});

test("snapshot then check: pass, then fail after the list grows", () => {
  const base = path.join(tmp, "base.json");
  assert.equal(run(["snapshot", "--stdio", stdioArg, "--name", "fx", "-o", base]).status, 0);
  assert.equal(run(["check", "--baseline", base, "--stdio", stdioArg, "--name", "fx"]).status, 0);
  const snap = JSON.parse(fs.readFileSync(base, "utf8"));
  snap.servers.fx.total = Math.round(snap.servers.fx.total / 2);
  fs.writeFileSync(base, JSON.stringify(snap));
  const r = run(["check", "--baseline", base, "--stdio", stdioArg, "--name", "fx"]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /FAILED/);
});

test("check: each measure on its own, noise floor, budget", () => {
  const a = { servers: { s: { total: 1000, parts: { description: 400, inputSchema: 500 }, tools: {} } } };
  const grow = (d, i) => ({ servers: { s: { total: 1000 + d + i, parts: { description: 400 + d, inputSchema: 500 + i }, tools: {} } } });
  assert.equal(check(a, grow(-200, 200)).ok, false); // schemas +40 %, total unchanged
  assert.equal(check(a, grow(0, 40)).ok, true); // under the 50-token floor
  assert.equal(check(a, grow(0, 0), { budget: 900 }).ok, false);
});

test("help and version", () => {
  assert.match(execFileSync(process.execPath, [BIN, "--help"], { encoding: "utf8" }), /Usage/);
  assert.match(execFileSync(process.execPath, [BIN, "--version"], { encoding: "utf8" }), /^\d+\.\d+\.\d+/);
});

test("scan and check keep external labels inside Markdown cells and summaries", () => {
  const tools = path.join(tmp, "labels.json");
  const baseline = path.join(tmp, "labels-baseline.json");
  const summary = path.join(tmp, "labels-summary.md");
  const server = "srv | <mark>label</mark>\n## extra heading";
  const tool = "read ` | [label](location)";
  const args = ["--tools", tools, "--name", server];
  fs.writeFileSync(tools, JSON.stringify({ tools: [{ name: "old" }] }));
  assert.equal(run(["snapshot", ...args, "-o", baseline]).status, 0);
  fs.writeFileSync(tools, JSON.stringify({ tools: [{ name: tool }] }));
  for (const command of [["scan"], ["check", "--baseline", baseline, "--budget", "0"]]) {
    fs.writeFileSync(summary, "");
    const result = run([...command, ...args, "--format", "markdown"], { GITHUB_STEP_SUMMARY: summary });
    assert.equal(result.status, command[0] === "scan" ? 0 : 1, result.stderr);
    const report = fs.readFileSync(summary, "utf8");
    assert.equal(report.trimEnd(), result.stdout.trimEnd());
    assert.doesNotMatch(report, /<mark>|\n## extra heading|\[label\]\(location\)/);
    assert.match(report, /srv &#124; &#60;mark&#62;label/);
    assert.match(report, /<code>read &#96; &#124; &#91;label&#93;/);
    assert.match(report, /<details><summary>/);
  }
});

test("snapshot and check count server and tool names that coincide with object properties", () => {
  const server = "__proto__";
  const current = snapshot([{ server: { name: server }, count: {
    total: 17, perTool: [{ name: "constructor", total: 17 }], parts: {},
  } }]);
  const before = JSON.parse(JSON.stringify(current));
  before.servers[server].tools = {};
  assert.equal(check({ servers: {} }, current).rows[0].status, "new");
  assert.deepEqual(check(before, current).rows[0].added, ["constructor"]);
  assert.equal(check(current, { servers: {} }).rows[0].status, "missing");
  assert.equal(check(before, current, { budget: 10 }).ok, false);
});

// A mistyped threshold became NaN, every comparison with NaN is false, and the check passed with a normal report.
test("a threshold that is not a number is refused, never read as no threshold", () => {
  const small = path.join(tmp, "nan-small.json");
  const big = path.join(tmp, "nan-big.json");
  fs.writeFileSync(small, JSON.stringify({ tools: [{ name: "a", description: "Alpha." }] }));
  fs.writeFileSync(big, JSON.stringify({ tools: [{ name: "a", description: "Alpha. ".repeat(400) }] }));
  const base = path.join(tmp, "nan-base.json");
  assert.equal(run(["snapshot", "--tools", small, "--name", "s", "-o", base]).status, 0);
  const grown = ["check", "--tools", big, "--name", "s", "--baseline", base];
  assert.equal(run(grown).status, 1, "the grown list fails with the defaults");
  for (const bad of [["--noise", "50 tokens"], ["--noise", "abc"], ["--budget", "5k"], ["--budget", ""], ["--noise", "-1"],
    ["--max-increase", "ten"], ["--top", "0"], ["--window", "big"]]) {
    const r = run([...grown, ...bad]);
    assert.equal(r.status, 2, `${bad.join(" ")} -> ${r.status}: ${r.stdout}`);
    assert.match(r.stderr, new RegExp(`${bad[0]} must be a number`));
    assert.equal(r.stdout, "", "nothing is reported as checked");
  }
  assert.equal(run([...grown, "--noise", "50", "--max-increase", "10%"]).status, 1);
  assert.equal(run([...grown, "--noise", "1,000,000"]).status, 0, "a number with thousands separators is a number");
  assert.equal(run([...grown, "--noise", "1000000", "--budget", "10"]).status, 1, "the budget is enforced");
  const two = [path.join(tmp, "nan-a.json"), path.join(tmp, "nan-b.json")];
  assert.equal(run(["snapshot", "--tools", big, "--name", "s", "-o", two[1]]).status, 0);
  fs.copyFileSync(base, two[0]);
  assert.equal(run(["diff", ...two, "--noise", "x"]).status, 2);
});

test("--fail-on takes a known severity in any letter case and refuses anything else", () => {
  const f = path.join(tmp, "failon.json");
  fs.writeFileSync(f, JSON.stringify({ tools: [{ name: "a", description: "x ".repeat(9000) }] }));
  const scan = ["scan", "--tools", f, "--format", "json"];
  const found = JSON.parse(run(scan).stdout).findings.map((x) => x.severity);
  assert.ok(found.length > 0, "the fixture has a finding");
  assert.equal(run([...scan, "--fail-on", "info"]).status, 1);
  assert.equal(run([...scan, "--fail-on", "INFO"]).status, 1);
  for (const bad of ["critical", "hgih", "1", ""]) {
    const r = run([...scan, "--fail-on", bad]);
    assert.equal(r.status, 2, `--fail-on "${bad}" -> ${r.status}`);
    assert.match(r.stderr, /--fail-on must be high, medium, low or info/);
  }
});
