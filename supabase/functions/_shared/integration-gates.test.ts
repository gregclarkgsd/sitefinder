// Boot the actual handlers without a listener, credentials or network access.
Deno.test("workspace mode denies legacy entry points before reading secrets", async () => {
  type Handler = (request: Request) => Promise<Response>;
  const handlers: Handler[] = [];
  const original = globalThis.Deno;
  const accesses: string[] = [];
  try {
    const runtime = Object.create(original, {
      serve: {value: (handler: Handler) => handlers.push(handler)},
      env: {value: {get: (key: string) => {
        accesses.push(key);
        return "workspace";
      }}},
    });
    Object.defineProperty(globalThis, "Deno", {value:runtime, configurable:true});
    await import("../connect-gmail-watch/index.ts");
    await import("../gmail-mailboxes/index.ts");
    await import("../gmail-outreach-webhook/index.ts");
    await import("../process-outreach-followups/index.ts");
    await import("../renew-gmail-watches/index.ts");
    await import("../send-approved-outreach/index.ts");
    await import("../sync-approved-leads-to-attio/index.ts");
    await import("../sync-ccs-projects-to-attio/index.ts");
    await import("../sync-ccs-projects/index.ts");
    if (handlers.length !== 9) throw new Error("Missing handler");
    for (const handler of handlers) {
      for (const method of ["GET", "POST"]) {
        const result = await handler(new Request("https://fixture.invalid/", {method}));
        if (result.status !== 503) throw new Error("Expected hard stop");
      }
    }
    if (accesses.length !== 18 || accesses.some(key => key !== "SITEFINDER_ACCESS_MODE")) {
      throw new Error("Unexpected credential access");
    }
  } finally {
    Object.defineProperty(globalThis, "Deno", {value:original, configurable:true});
  }
});
