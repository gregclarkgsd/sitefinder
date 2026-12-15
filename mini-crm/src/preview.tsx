import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Register } from "./register";
import { previewPackage } from "./preview-package";
import { previewCorrespondence } from "./preview-correspondence";
import { CampaignExample } from "./preview-campaign";
import {
  compareFixture,
  testDomain,
  testEmail,
} from "../../src/attioComparison.js";
import {
  day,
  type Read,
  type Project,
  type Team,
  type Decision,
  type Enquiry,
} from "./projects";
import "./index.css";

const decisions = new Map<string, Decision>();
const reviews = new Map<string, string>();
const teams: Team[] = [
  { id: "alder", name: "Alder Finishes", trade: "painting and decorating" },
  { id: "birch", name: "Birch Roofing", trade: "roofing" },
].map(({ trade, ...team }): Team => {
  // No transport. Only project 42 has a test inbox in each fictional workspace.
  const projectId = "42";
  let inbox: Enquiry | undefined;
  return {
    ...team,
    previewPackage: previewPackage(team.id, trade),
    previewCorrespondence: previewCorrespondence(team.id, "admin"),
    campaignExample: <CampaignExample key={team.id} alder={team.id==="alder"} />,
    async markReviewed(capturedAt, signal) {
      signal.throwIfAborted();
      if (capturedAt !== date(-1) + "T02:00:00Z")
        return new Response(null, { status: 409 });
      reviews.set(team.id, date(-1) + "T02:02:00Z");
      return new Response(null, { status: 204 });
    },
    sample: {
      trade,
      projectId,
      captured: (project) => (project === projectId ? inbox : undefined),
      capture(project, draft) {
        if (project === projectId) inbox ??= draft;
      },
    },
    async review(id, decision, signal) {
      signal.throwIfAborted();
      const key = team.id + ":" + id;
      if (
        !["0", "1"].includes(id) ||
        ["approved", "rejected"].includes(decisions.get(key) || "") ||
        (decision === "approved" && id !== "0")
      )
        return new Response(null, { status: 409 });
      decisions.set(key, decision);
      return Response.json({
        accepted: true,
        decision,
        crmWritebackAuthorized: false,
      });
    },
  };
});
const london = [
  ["Alder Mill", "Greenbank Build", "Southwark"],
  ["Riverside Exchange", "Hartwell & Co", "Greenwich"],
  ["Foundry Court", "Greenbank Build", "Croydon"],
  ["Willow Lane School", "Cedar Construction", "Bromley"],
  ["New Wharf Studios", "Phoenix Projects", "Greenwich"],
  ["The Loom Works", "Hartwell & Co", "Lambeth"],
  ["Rosewood House", "Northgate Works", "Lewisham"],
  ["Station Quarter", "Cedar Construction", "Bromley"],
  ["Harbour Point", "Greenbank Build", "Southwark"],
  ["Market Yard", "Hartwell & Co", "Croydon"],
  ["Old Library", "Phoenix Projects", "Lewisham"],
  ["Park Road Clinic", "Northgate Works", "Greenwich"],
];
const yorkshire = [
  ["Birch Hall", "Northern Structures", "Leeds"],
  ["Canal Wharf", "Dales Build", "Bradford"],
  ["Victoria Mills", "Northern Structures", "Leeds"],
  ["Eastgate College", "Hillside Works", "Wakefield"],
  ["Civic Exchange", "Dales Build", "Bradford"],
];
const date = (n: number) =>
  day(new Date(Date.now() + n * 86400000).toISOString());
const contacts: Project["Contact"][] = [
  { group: "none", label: "No contact logged" },
  { group: "queued", label: "In queue" },
  {
    group: "contacted",
    label: "Call logged",
    last: { at: date(-4)!, label: "Call logged" },
    next: { at: date(-1)!, label: "Team action" },
  },
  { group: "review", label: "Do not contact" },
  {
    group: "contacted",
    label: "Reply received",
    last: { at: date(-2)!, label: "Reply received" },
  },
  {
    group: "contacted",
    label: "Email sent",
    last: { at: date(-5)!, label: "Email sent" },
    next: { at: date(0)!, label: "Review follow-up" },
  },
];
const roles = [
  "Site manager",
  "Quantity surveyor",
  "Commercial manager",
  "Project manager",
];
const notes = new Map<string, string>();
function previewReader(role: "admin" | "viewer"): Read {
  const admin = role === "admin";
  return async (id, path, signal, edit) => {
    signal.throwIfAborted();
    if ((edit && !admin) || !teams.some((t) => t.id === id))
      return new Response(null, { status: 403 });
    if (path === "access") return Response.json({ workspace: id, role });
    if (path === "connections") return Response.json({ admin, available: [] });
    if (path === "connections/attio/compare" && admin) {
      const workspace =
        id === "alder"
          ? "10000000-0000-4000-8000-000000000001"
          : "10000000-0000-4000-8000-000000000002";
      const company = "30000000-0000-4000-8000-000000000042";
      const linked = id === "alder";
      const companies = [
        {
          id: { workspace_id: workspace, record_id: company },
          values: { domains: [{ active_until: null, domain: testDomain }] },
        },
      ];
      const people = [
        {
          id: {
            workspace_id: workspace,
            record_id: "40000000-0000-4000-8000-000000000042",
          },
          values: {
            email_addresses: [{ active_until: null, email_address: testEmail }],
            company: [
              {
                active_until: null,
                target_object: "companies",
                target_record_id: linked
                  ? company
                  : "30000000-0000-4000-8000-000000000043",
              },
            ],
          },
        },
      ];
      return Response.json({
        provider: "attio",
        verified: true,
        comparison: compareFixture(workspace, companies, people),
      });
    }
    if (path === "research")
      return Response.json({
        canReview: admin,
        results: ["pending", "investigate", "approved", "rejected"].map(
          (decision, i) => ({
            id: String(i),
            decision: decisions.get(id + ":" + i) ?? decision,
            confidence: i === 1 ? 0.6 : 0.9,
            company: (id === "alder" ? london : yorkshire)[i][1],
            name: (id === "alder"
              ? ["Ella Frost", "Nina Baker", "Ray Patel", "Jordan Tan"]
              : ["Sid Brown", "Fran Cook", "Sara Fry", "Leo Chen"])[i],
            title: [
              "Commercial manager",
              "Senior quantity surveyor",
              "Buyer",
              "Senior estimator",
            ][i],
            source: "https://" + id + ".test/team",
            domain: id + ".test",
            kind: "website",
            excerpt:
              "Fictional team page listing this role. No project assignment confirmed.",
            comparison:
              i % 2 === 0 ? "missing_from_both" : "unverifiable_no_email",
            emailStatus:
              i % 2 === 0 ? "public_email_found" : "not_publicly_found",
            foundAt: date(-i - 1),
          }),
        ),
      });
    const projects: Project[] = (id === "alder" ? london : yorkshire).map(
      ([Name, MainContractor, LaId], i) => ({
        Id: String(42 + i),
        ...(i===0 && {Package:{
          trade:id==="alder"?"Decorating":"Roofing",stage:"Tender" as const,
          stage_source:"Fictional package schedule",awarded_to:null,
          quote_status:null,priced_for:null,quote_source:null,trade_start_quarter:null,
          programme_source:null,buyer:null,buyer_source:null,check_contractor:false,
        }}),
        Name,
        MainContractor,
        MainContractorId:
          100 +
          (id === "alder" ? london : yorkshire).findIndex(
            ([, name]) => name === MainContractor,
          ),
        SiteContact:
          i % 4 === 3 || i === 6
            ? undefined
            : {
                name: (id === "alder"
                  ? [
                      "Sam Green",
                      "Nora Singh",
                      "Dan Reed",
                      "",
                      "Jo Li",
                      "Ian Chen",
                      "",
                      "",
                      "Eli Lane",
                      "Max Fox",
                      "Liz Boyd",
                    ]
                  : ["Sam Wood", "Anna Park", "Dean Ford", "", "Jo Tate"])[i],
                role: roles[i % roles.length],
              },
        LaId,
        Client: ["Water Lane Estates", "Redbridge Homes", "Moorland Trust"][
          i % 3
        ],
        Contact:
          i === 3
            ? { group: "review", label: "Check site status" }
            : [4, 7, 9, 10].includes(i)
              ? {
                  group: "review",
                  queued: i === 9,
                  label:
                    i === 9
                      ? "Do not contact"
                      : i === 7
                        ? "Check history"
                        : i === 4 ? (id === "alder" ? "Check reply" : "Check send")
                        : "Reply received · Review",
                  contacted: i === 4 || i === 10,
                  last: i === 4 ? contacts[5]?.last : contacts[i % contacts.length]?.last,
                  quoteReview: {
                    at: i === 7 ? null : date(i === 10 ? -2 : i === 4 ? 0 : 3)!,
                  },
                }
              : i === 2
                ? { ...contacts[2]!, queued: true }
                : contacts[i % contacts.length],
        // Fictional marker values deliberately published in a different order.
        PublicationDate: i === 0 ? date(-20) : i === 2 ? date(-8) : undefined,
        ProjectType: i === 0 || i === 2
          ? (id === "alder" ? "Residential" : "Industrial")
          : i === 3 ? "Education" : undefined,
        DiscoveredAfterBaseline: i < 10,
        FirstSeenAt: date(i < 2 ? -1 : -i * 3),
        LastChangedAt: i < (id === "alder" ? 5 : 3)
          ? date(-1) + "T02:02:00Z" : date(-i * 3) + "T00:00:00Z",
        SiteClosed: i === 3 ? null : false,
        SiteDetailsCheckedAt: i === 3 ? null : date(-1) + "T02:00:00Z",
        SiteStartDate:
          i === 3 ? undefined : date(i % 4 === 1 ? 15 : -60 - i * 14),
        SiteEndDate:
          i === 3
            ? undefined
            : date([83, 274, 175, 0, 42, 166, 76, 36, -10, 315, 121, 55][i]),
      }),
    );
    // Same site number across tenants, with independent tracking evidence.
    const tracked = projects[2]?.Contact;
    if (tracked) projects[2]!.Contact = {
      ...tracked,
      assignment: {status: admin && id === "alder" ? "mine" : "other", trackingUpdatedAt: date(-2)! + "T09:00:00Z"},
    };
    const ambiguous = projects[1]?.Contact;
    if (ambiguous) projects[1]!.Contact = {...ambiguous, assignment:{status:"verify"}};
    if (path === "projects") {
      const capturedAt = date(-1) + "T02:00:00Z";
      return Response.json({
        projects,
        workspace: id,
        role,
        shortlistProfile: {
          workspace_id: id,
          focus: id === "alder" ? {
            locations:["Southwark","Greenwich"],project_types:["Residential"],contractor_ids:[],
            packages:[{trade:"Decorating",roles:["Senior quantity surveyor","Commercial manager"]}],
            time_zone:"Europe/London",crm:"external",mail:"external",
          } : {
            locations:["Leeds","Bradford"],project_types:["Industrial"],contractor_ids:["100"],
            packages:[{trade:"Roofing",roles:["Buyer","Site manager"]}],
            time_zone:"Europe/London",crm:"not_configured",mail:"external",
          },
          morning: id === "alder"
            ? { order: ["tasks","tenders","discovery"], task_source: "external" }
            : { order: ["discovery","tenders","tasks"], task_source: "not_configured" },
          views: [
            { name: id === "alder" ? "Residential finishes" : "Industrial roofs",
              new_since: "30", priorities: [{ project_type: id === "alder" ? "Residential" : "Industrial" }] },
            { name: "Scored opportunities", new_since: "30", priorities: [
              { location: id === "alder" ? "Southwark" : "Leeds", points:id === "alder" ? 3 : 6 },
              { project_type: id === "alder" ? "Residential" : "Industrial", points:id === "alder" ? 5 : 4 },
            ] },
            { name: "Local arrivals", new_since: "review", priorities: [{ location: id === "alder" ? "Southwark" : "Leeds" }] },
          ],
        },
        lastImport: {
          ...(admin
            ? { reviewedThrough: reviews.get(id) ?? date(-4) + "T02:02:00Z" }
            : {}),
          capturedAt,
          importedAt: date(-1) + "T02:02:00Z",
          baseline: false,
          accepted: projects.length,
          added: 2,
          changed: id === "alder" ? 3 : 1,
        },
      });
    }
    if (path.startsWith("notes/")) {
      const note =
        path === "notes/42"
          ? id === "alder"
            ? "Ask the commercial team who is buying the finishes package. Confirm the site quarter before chasing."
            : "Check the roof access programme with the site manager before booking a survey."
          : null;
      const key = id + ":" + path;
      const current = notes.get(key) ?? note;
      if (edit) {
        if (edit.previous !== current)
          return new Response(null, { status: 409 });
        notes.set(key, edit.note);
        return new Response(null, { status: 204 });
      }
      return Response.json({ note: current, canEdit: admin });
    }
    const project = projects.find((p) => path === "projects/" + p.Id);
    if (!project) return new Response(null, { status: 404 });
    if (!project.SiteDetailsCheckedAt)
      return Response.json({ ...project, SiteDetailsAvailable: false });
    return Response.json({
      ...project,
      SiteDetailsAvailable: true,
      SiteDetailsCheckedAt: project.SiteDetailsCheckedAt,
      SiteClosed: project.SiteClosed,
      Address: "24 Example Street, " + project.LaId,
      Summary:
        project.Name + " is a phased refurbishment for " + project.Client + ".",
      SiteManagerFirstName: project.SiteContact?.name.split(" ")[0],
      SiteManagerLastName: project.SiteContact?.name.split(" ")[1],
      SiteManagerJobTitle: project.SiteContact?.role,
      SiteManagerPhone: project.SiteContact ? "020 7946 0100" : undefined,
    });
  };
}
const readers = {
  admin: previewReader("admin"),
  viewer: previewReader("viewer"),
};
const viewerTeams = teams.map(({ id, name, previewPackage }) => ({
  id, name, previewPackage, previewCorrespondence: previewCorrespondence(id, "viewer"),
}));

function Demo() {
  const [viewer, setViewer] = useState(false);
  return (
    <Register
      teams={viewer ? viewerTeams : teams}
      read={viewer ? readers.viewer : readers.admin}
      preview
      previewControls={
        <>
          <fieldset className="flex gap-5 text-sm">
            <legend className="mb-2 font-medium">Explore as</legend>
            {["Admin", "Viewer"].map((label) => (
              <label
                key={label}
                className="flex gap-2 items-center cursor-pointer"
              >
                <input
                  type="radio"
                  name="role"
                  checked={viewer === (label === "Viewer")}
                  onChange={() => setViewer(label === "Viewer")}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p className="text-sm muted">
            {viewer
              ? "Read team notes and research without editing."
              : "Edit a team note or review a potential buyer."}{" "}
            Nothing is sent. Reload to reset.
          </p>
        </>
      }
      logout={() => {}}
    />
  );
}
createRoot(document.getElementById("root")!).render(<Demo />);
