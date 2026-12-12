import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";

test("allows unused optional credentials to be blank", () => {
  const config = loadConfig({
    RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/gsd-research-data",
    ATTIO_API_TOKEN: "attio-token",
    PIPEDRIVE_API_TOKEN: "",
    COMPANIES_HOUSE_API_KEY: "   ",
    APOLLO_API_KEY: "",
  });

  assert.equal(
    config.privateDataDirectory,
    "/private/gsd-research-data",
  );
  assert.equal(config.attioToken, "attio-token");
  assert.equal(config.pipedriveToken, undefined);
  assert.equal(config.companiesHouseApiKey, undefined);
  assert.equal(config.apolloApiKey, undefined);
  assert.equal(config.researchQueueInputManifest, undefined);
  assert.equal(config.researchWorkerId, "gsd-local-worker");
});

test("accepts a private queue manifest and non-sensitive worker ID", () => {
  const config = loadConfig({
    RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/gsd-research-data",
    RESEARCH_QUEUE_INPUT_MANIFEST: "queue/worker-inputs.json",
    RESEARCH_WORKER_ID: "worker-01",
  });
  assert.equal(
    config.researchQueueInputManifest,
    "queue/worker-inputs.json",
  );
  assert.equal(config.researchWorkerId, "worker-01");
  assert.throws(() => loadConfig({
    RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/gsd-research-data",
    RESEARCH_WORKER_ID: "Greg’s MacBook /Users/greg",
  }));
});

test("requires an absolute private-data directory", () => {
  assert.throws(
    () => loadConfig({ RESEARCH_PRIVATE_DATA_DIRECTORY: "private-data" }),
    /RESEARCH_PRIVATE_DATA_DIRECTORY must be an absolute path/u,
  );
  assert.throws(
    () => loadConfig({}),
    /RESEARCH_PRIVATE_DATA_DIRECTORY/u,
  );
});

test("accepts only trusted HTTPS Pipedrive API origins", () => {
  const trusted = loadConfig({
    RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/gsd-research-data",
    PIPEDRIVE_API_DOMAIN: "https://tenant-name.pipedrive.com/",
  });
  assert.equal(
    trusted.pipedriveApiDomain,
    "https://tenant-name.pipedrive.com",
  );

  for (const value of [
    "http://api.pipedrive.com",
    "https://api.pipedrive.com.evil.test",
    "https://localhost:3000",
  ]) {
    assert.throws(
      () =>
        loadConfig({
          RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/gsd-research-data",
          PIPEDRIVE_API_DOMAIN: value,
        }),
      /credential-free HTTPS origin on pipedrive\.com/u,
    );
  }
});

test("partitions private queue files by a validated workspace UUID", () => {
  const root = {
    RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/research",
    CRAWLER_CONTACT_URL: "https://alder.example/research",
  };
  const id = "11111111-1111-4111-8111-111111111111";
  const scoped = loadConfig({...root, RESEARCH_WORKSPACE_ID: id});
  assert.equal(scoped.privateDataDirectory, "/private/research/" + id);
  assert.throws(() => loadConfig({...root, RESEARCH_WORKSPACE_ID: "../other"}));
});

test("workspace workers never default to GSD's crawler identity", () => {
  for (const [tenant, id] of [
    ["alder", "20000000-0000-4000-8000-000000000001"],
    ["birch", "20000000-0000-4000-8000-000000000002"],
  ] as const) {
    const env = {
      RESEARCH_WORKSPACE_ID: id,
      RESEARCH_PRIVATE_DATA_DIRECTORY: "/private/research",
    };
    for (const url of [undefined, "http://example.test/", "https://user@example.test/",
      "https://example.test/?secret=x", "https://example.test/#fragment"]) {
      assert.throws(() => loadConfig({ ...env, CRAWLER_CONTACT_URL: url }), /CRAWLER_CONTACT_URL/u);
    }
    const page = `https://${tenant}.example/research`;
    const config = loadConfig({ ...env, CRAWLER_CONTACT_URL: page });
    assert.equal(config.crawler.userAgent, `SiteFinder-Research/0.1 (+${page})`);
    assert.equal(config.researchWorkerId, "sitefinder-worker");
  }
});
