import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { writeCompletionManifest } from "../src/io/completion-manifest.js";
import { resolvePrivateOutputDirectory } from "../src/io/private-data-boundary.js";
import { writePrivateJson } from "../src/io/private-files.js";

const exec = promisify(execFile);
const alder = "20000000-0000-4000-8000-000000000001";
const birch = "20000000-0000-4000-8000-000000000002";
const ledger = JSON.stringify({
  schemaVersion: 1, decisionId: "review-1", status: "approved",
  classification: "junk_sender", directive: "do_not_reimport",
  subject: { kind: "email", email: "same@company.test" },
  reason: "Synthetic test sender", reviewedBy: "reviewer@example.test",
  decidedAt: "2026-07-29T10:00:00.000Z",
}) + "\n";

async function fixture(root: string, workspaceId: string) {
  const folder = join(root, workspaceId);
  await mkdir(folder, { mode: 0o700 });
  for (const source of ["attio", "pipedrive"] as const) {
    const output = await resolvePrivateOutputDirectory({
      privateDataDirectory: folder, requestedDirectory: source,
    });
    await writePrivateJson(output, "people.json", []);
    await writeCompletionManifest(output, ["people.json"], {
      kind: "operational_read_only_snapshot", source, workspaceId,
      notice: "Synthetic snapshot", deletionSafety: "Not a backup",
      counts: { people: 0 },
    });
  }
  await writeFile(join(folder, "decisions.jsonl"), ledger, { mode: 0o600 });
  const queue = (id?: string) => writeFile(join(folder, "queue.json"), JSON.stringify({
    schemaVersion: 1, workspaceId: id,
    cleanupDecisions: "decisions.jsonl", cleanupManifest: "approval.json",
    attioPeople: "attio/people.json", attioSnapshotManifest: "attio/completion-manifest.json",
    pipedrivePeople: "pipedrive/people.json", pipedriveSnapshotManifest: "pipedrive/completion-manifest.json",
  }), { mode: 0o600 });
  const approve = (id?: string, approvedBy = "reviewer@example.test") => writeFile(join(folder, "approval.json"), JSON.stringify({
    schemaVersion: 1, workspaceId: id, kind: "cleanup_approval_manifest", status: "approved",
    approvedBy, approvedAt: "2026-07-29T10:01:00.000Z",
    ledger: { sha256: createHash("sha256").update(ledger).digest("hex"), decisionCount: 1 },
  }), { mode: 0o600 });
  return { queue, approve };
}

test("real CLI checks queue and cleanup workspace before a claim, even for identical ledgers", async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "sitefinder-queue-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls: unknown[] = [];
  let changeApproval: (() => Promise<void>) | undefined;
  const server = createServer(async (req,res) => {
    calls.push([req.method, req.url, req.headers["x-sitefinder-workspace"]]);
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/research/ingest") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const message = JSON.parse(body);
      assert.equal(message.type, "run.status");
      assert.equal(message.run.status, "failed");
      assert.equal(message.run.id, "1ad1603c-5a3f-4bf5-8e23-8b18d1414287");
      res.statusCode = 202;
      res.end(JSON.stringify({accepted:true,type:message.type}));
      return;
    }
    if (changeApproval && req.url === "/api/research/worker/claim") {
      await changeApproval();
      res.end(JSON.stringify({
        claimed: true,
        run: {
          id: "1ad1603c-5a3f-4bf5-8e23-8b18d1414287",
          name: "Synthetic queue",
          requestedSources: ["website"],
          apolloMaxPeople: 1,
          procurementDays: 0,
          companies: [{
            companyId: "same", companyName: "Synthetic", domain: "company.test",
          }],
        },
      }));
      return;
    }
    res.end(JSON.stringify({ claimed: false }));
  });
  await new Promise<void>((resolve,reject) => {
    server.once("error",reject).listen(0,"127.0.0.1",resolve);
  });
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  for (const [id, other] of [[alder,birch],[birch,alder]] as const) {
    const {queue,approve} = await fixture(root,id);
    const run = (): Promise<{ stdout: string }> => exec(process.execPath, ["--import","tsx","src/cli.ts","run-queue"], {
      timeout: 20000,
      env: {
        PATH: process.env.PATH,
        DOTENV_CONFIG_PATH: join(root,"absent.env"),
        RESEARCH_WORKSPACE_ID: id,
        CRAWLER_CONTACT_URL: id === alder ? "https://alder.example/" : "https://birch.example/",
        RESEARCH_PRIVATE_DATA_DIRECTORY: root,
        RESEARCH_AGENT_INGEST_URL: "http://127.0.0.1:" + address.port + "/api/research/ingest",
        RESEARCH_AGENT_INGEST_TOKEN: "local-fixture",
        RESEARCH_QUEUE_INPUT_MANIFEST: "queue.json",
      },
    });
    for (const bad of [other, undefined]) {
      await approve(id);
      await queue(bad);
      await assert.rejects(run(), /Queue workspace mismatch/u);
      await queue(id);
      await approve(bad);
      await assert.rejects(run(), /Cleanup approval workspace mismatch/u);
    }
    assert.equal(calls.length,0);
    await approve(id);
    const {stdout} = await run();
    assert.deepEqual(JSON.parse(stdout), {claimed:false});
    assert.deepEqual(calls.splice(0), [["POST","/api/research/worker/claim",id]]);
    changeApproval = () => approve(id, "replacement@example.test");
    await assert.rejects(run(), /Queue approval or snapshot changed after preflight/u);
    changeApproval = undefined;
    assert.deepEqual(calls.splice(0), [
      ["POST", "/api/research/worker/claim", id],
      ["POST", "/api/research/ingest", id],
    ]);
  }
});
