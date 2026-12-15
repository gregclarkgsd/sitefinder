import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Register } from "./register";
import { demoDetail, demoRegister, demoResearch } from "../../src/demoRegister.js";
import { previewPackage } from "./preview-package";
import { previewCorrespondence } from "./preview-correspondence";
import { correspondencePractice } from "../../src/teamFocus.js";
import { PreviewMail } from "./preview-mail";
import { CampaignExample } from "./preview-campaign";
import type { Channels } from "./team-focus";
import {
  compareFixture,
  testDomain,
  testEmail,
} from "../../src/attioComparison.js";
import type { Read, Team, Decision, Enquiry } from "./projects";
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
    previewPackage: previewPackage(team.id),
    previewCorrespondence: previewCorrespondence(team.id, "admin"),
    campaignExample: <CampaignExample key={team.id} alder={team.id==="alder"}
      channels={demoRegister(team.id,"admin").shortlistProfile.focus.channels as Channels} />,
    async markReviewed(capturedAt, signal) {
      signal.throwIfAborted();
      const { lastImport } = demoRegister(team.id, "admin");
      if (capturedAt !== lastImport.capturedAt)
        return new Response(null, { status: 409 });
      reviews.set(team.id, lastImport.importedAt);
      return new Response(null, { status: 204 });
    },
    sample: {
      trade,
      projectId,
      ...(team.id==="alder" && {personalMail:(project, draft) =>
        <PreviewMail project={project} draft={draft} />}),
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
const notes = new Map<string, string>();
function previewReader(role: "admin" | "viewer"): Read {
  const admin = role === "admin";
  return async (id, path, signal, edit) => {
    signal.throwIfAborted();
    if ((edit && !admin) || !teams.some((t) => t.id === id))
      return new Response(null, { status: 403 });
    if (path === "access") return Response.json({ workspace: id, role });
    if (path === "connections") return Response.json({ workspace:id,role,admin,available:[] });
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
        workspace:id,role,
        verified: true,
        comparison: compareFixture(workspace, companies, people),
      });
    }
    if (path === "research")
      return Response.json({
        canReview: admin,
        results: demoResearch(id).map(row => ({
          ...row,
          decision: decisions.get(id + ":" + row.id) ?? row.decision,
        })),
      });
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
        if (!("previous" in edit) || edit.previous !== current)
          return new Response(null, { status: 409 });
        notes.set(key, edit.note);
        return new Response(null, { status: 204 });
      }
      return Response.json({ note: current, canEdit: admin });
    }
    const feed = demoRegister(id, role);
    if (path === "projects") {
      const reviewed = admin && reviews.get(id);
      return Response.json(reviewed
        ? { ...feed, lastImport: { ...feed.lastImport, reviewedThrough: reviewed } }
        : feed);
    }
    const project = feed.projects.find(p => path === "projects/" + p.Id);
    if (!project) return new Response(null, { status: 404 });
    const {focus}=feed.shortlistProfile;
    return Response.json({...demoDetail(project),contactChannels:focus.channels,correspondencePractice:correspondencePractice(focus)});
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
