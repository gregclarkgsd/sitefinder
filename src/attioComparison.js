// One fixed, non-deliverable contact for both synthetic workspaces.
// Never substitute an address from a URL, a form or a project record.
export const testDomain = "example.test";
export const testEmail = "same@" + testDomain;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function requireValid(ok) {
  if (!ok) throw Error("Unable to verify Attio evidence");
}

function recordId(value) {
  requireValid(typeof value === "string" && uuid.test(value));
  return value.toLowerCase();
}

function current(values) {
  requireValid(Array.isArray(values));
  return values.filter((value) => {
    requireValid(
      value?.active_until === null ||
        (typeof value?.active_until === "string" &&
          Date.parse(value.active_until) <= Date.now()),
    );
    return value.active_until === null;
  });
}

function match(records, workspace, field, property, target) {
  requireValid(Array.isArray(records) && records.length <= 2);
  const ids = new Set();
  for (const row of records) {
    requireValid(row?.id?.workspace_id === workspace);
    const id = recordId(row.id.record_id);
    requireValid(!ids.has(id));
    ids.add(id);
    requireValid(
      current(row.values[field]).some(
        (v) =>
          typeof v[property] === "string" &&
          v[property].toLowerCase() === target,
      ),
    );
  }
  return records.length === 0
    ? "none"
    : records.length === 1
      ? "exact"
      : "multiple";
}

export function matchCompanies(workspace, companies) {
  requireValid(typeof workspace === "string" && uuid.test(workspace));
  return match(companies, workspace, "domains", "domain", testDomain);
}

// Return only bounded categories. An exact email match alone doesn't
// establish the employer, package buyer, consent or permission to write.
export function compareFixture(workspace, companies, people) {
  const company = matchCompanies(workspace, companies);
  const person = match(
    people,
    workspace,
    "email_addresses",
    "email_address",
    testEmail,
  );
  let employer = "unknown";
  if (person === "exact") {
    const refs = current(people[0].values.company ?? []).map((ref) => {
      requireValid(ref.target_object === "companies");
      return recordId(ref.target_record_id);
    });
    if (!refs.length) employer = "unconfirmed";
    else if (company !== "multiple") {
      employer =
        company === "exact" && refs.length === 1 &&
        refs[0] === recordId(companies[0].id.record_id)
          ? "linked"
          : "conflict";
    }
  }
  return { company, person, employer };
}
