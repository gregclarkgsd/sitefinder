import { londonDay, registerCoverage } from "./projectInbox.js";

// Fictional inputs shared by the offline register and the read-only demo agent.
// Browser-only review edits and notes never enter this module.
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
const roles = [
  "Site manager",
  "Quantity surveyor",
  "Commercial manager",
  "Project manager",
];

function sitesFor(id) {
  if (id === "alder") return london;
  if (id === "birch") return yorkshire;
  throw Error("Unknown demo workspace");
}

function datesFrom(now) {
  // Anchor offsets to the UK calendar, even near a clock change.
  const start = Date.parse(londonDay(now) + "T12:00:00Z");
  return offset => londonDay(new Date(start + offset * 86400000).toISOString());
}

export function demoResearch(id, now = Date.now()) {
  const sites = sitesFor(id);
  const date = datesFrom(now);
  const findings=["pending", "investigate", "approved", "rejected"].map(
    (decision, i) => ({
      id: String(i),
      decision,
      confidence: i === 1 ? 0.6 : 0.9,
      company: sites[i][1],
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
  );
  if (id==="alder") findings.push({
    ...findings[1], id:"4",company:"Westmere Build",domain:"westmere.test",source:"https://westmere.test/team",
    name:"Morgan Vale",title:"Quantity surveyor",foundAt:date(-3),
    excerpt:"Fictional staff listing. Check involvement at Old Library and responsibility for decorating.",
  });
  // Same off-register company, with independent team records.
  const offRegister={company:"Kitebridge Construction",domain:"kitebridge.test",
    source:"https://kitebridge.test/team",excerpt:"Fictional listing. No project or package authority confirmed."};
  if (id==="alder") findings.push({...findings[0],...offRegister,id:"5",name:"Casey Bell",title:"Commercial manager"});
  else findings.push(
    {...findings[3],...offRegister,id:"5",name:"Sam Vale",title:"Buyer"},
    {...findings[1],...offRegister,id:"6",name:"Alex Vale",title:"Site manager"},
  );
  return findings;
}

export function demoRegister(id, role, now = Date.now()) {
  const sites = sitesFor(id);
  if (role !== "admin" && role !== "viewer") throw Error("Unknown demo role");
  const admin = role === "admin";
  const date = datesFrom(now);

  // Create independent contact evidence even where several jobs use the
  // same example or a different workspace reuses the site number.
  const sent = () => ({ at: date(-5), label: "Email sent" });
  function contact(i) {
    if (i === 3) return { group: "review", label: "Check site status" };
    if ([4, 7, 9, 10].includes(i)) {
      return {
        group: "review",
        queued: i === 9,
        label: i === 9 ? "Do not contact"
          : i === 7 ? "Check history"
          : i === 4 ? (id === "alder" ? "Check reply" : "Check send")
          : "Reply received · Review",
        contacted: i === 4 || i === 10,
        ...(i===4 && id==="birch" && {projectTasks:"open",projectTaskDay:date(0)}),
        ...(i === 4 && { last: sent(), bounceReview: true }),
        ...(i === 10 && { last: { at: date(-2), label: "Reply received" } }),
        quoteReview: { at: i === 7 ? null : date(i === 10 ? -2 : i === 4 ? 0 : 3) },
      };
    }
    if (i === 1) return { group: "queued", label: "In queue", assignment: { status: "verify" } };
    if (i === 2 || i === 8) return {
      group: "contacted", label: "Call logged",
      last: { at: date(-4), label: "Call logged" },
      next: { at: date(-1), label: "Team action" },
      ...(i === 2 && {
        queued: true,
        ...(id==="alder" ? {projectTasks:"open",projectTaskDay:date(-2)} : {projectTasks:"verify"}),
        assignment: {
          status: admin && id === "alder" ? "mine" : "other",
          trackingUpdatedAt: date(-2) + "T09:00:00Z",
        },
      }),
    };
    if (i === 5 || i === 11) return {
      group: "contacted", label: "Email sent", last: sent(),
      next: { at: date(i===5 ? -1 : 0), label: "Review follow-up" },
      additionalAction:{at:date(i===5 ? 0 : 3),label:"Team action"},
    };
    return { group: "none", label: "No contact logged" };
  }

  function packageEvidence(i) {
    const standard={
      trade:id==="alder"?"Decorating":"Roofing", stage:"Tender",
      stage_source:"Fictional package schedule",awarded_to:null,
      quote_status:null,priced_for:null,quote_source:null,trade_start_quarter:null,
      programme_source:null,buyer:null,buyer_source:null,check_contractor:false,
    };
    if (i===0) return standard;
    if (id==="alder" && i===10) return {
      ...standard,stage:"Live",awarded_to:"Westmere Build",stage_source:"Client award notice · 10 Dec 2026",
      priced_for:"Phoenix Projects",quote_status:"Returned",quote_source:"Returned quote · 18 Nov 2026",
      check_contractor:true,
    };
    if (i!==4) return null;
    return id==="alder" ? {
      ...standard,stage_source:"Tender invitation · 4 Dec 2026",quote_status:"Pricing",
      priced_for:"Fernwick Construction",quote_source:"Estimating log · 9 Dec 2026",
    } : {
      ...standard,stage:"Live",awarded_to:"Dales Build",stage_source:"Client award notice · 1 Dec 2026",
      priced_for:"Dales Build",quote_status:"Returned",quote_source:"Returned quote · 8 Dec 2026",
      trade_start_quarter:"2027-Q1",programme_source:"Roofing programme · 9 Dec 2026",
      buyer:"Alex Bell · Project QS",buyer_source:"Dales buying team · 9 Dec 2026",
    };
  }

  const projects = sites.map(
    ([Name, MainContractor, LaId], i) => ({
      Id: String(42 + i),
      Package: packageEvidence(i),
      Name,
      MainContractor,
      MainContractorId: 100 + sites.findIndex(([, name]) => name === MainContractor),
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
      // One ID with differing labels, and one label on two distinct IDs.
      ClientId: i%3===0 ? 701 : i%3===1 ? (i===1 ? 705 : 706) : undefined,
      Client: i===3 ? "Water Lane Developments" : ["Water Lane Estates", "Redbridge Homes", "Moorland Trust"][
        i % 3
      ],
      Contact: contact(i),
      // Fictional marker values deliberately published in a different order.
      PublicationDate: i === 0 ? date(-20) : i === 2 ? date(-8) : undefined,
      ProjectType: i === 0 || i === 2
        ? (id === "alder" ? "Residential" : "Industrial")
        : i === 3 ? "Education" : undefined,
      DiscoveredAfterBaseline: i < 10,
      FirstSeenAt: date(i < 2 ? -1 : -i * 3),
      LastChangedAt: i < (id === "alder" ? 5 : 3)
        ? date(-1) + "T02:02:00Z" : date(i === 11 ? -5 : -i * 3) + "T00:00:00Z",
      ...(i===2 && {LastChangeEvidence:{at:date(-1)+"T02:02:00Z",
        kinds:id==="alder"?["contractor","programme"]:["contact"]}}),
      ...(i===3 && id==="alder" && {LastChangeEvidence:{at:date(-1)+"T02:02:00Z",kinds:["details_unavailable"]}}),
      ...(i===4 && id==="alder" && {LastContractorChangeAt:date(-8)+"T11:00:00Z"}),
      ...(i===11 && {LastChangeEvidence:{at:date(-5)+"T00:00:00Z",kinds:["returned"]}}),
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
  const capturedAt = date(-1) + "T02:00:00Z";
  return {
    projects,
    total:projects.length,coverage:registerCoverage(projects),
    workspace: id,
    role,
    shortlistProfile: {
      workspace_id: id,
      focus: id === "alder" ? {
        locations:["Southwark","Greenwich"],project_types:["Residential"],contractor_ids:[],
        research_companies:["Kitebridge Construction","Northwick Build"],
        packages:[{trade:"Decorating",roles:["Senior quantity surveyor","Commercial manager"]}],
        time_zone:"Europe/London",crm:"external",mail:"external",
        channels:{phone:"owner_review",personal_email:"manager_review",campaign:"disabled"},
        qualification:{before_invitation:"linked_task",value_rule:"private_minimum",reviewer:"commercial"},
      } : {
        locations:["Leeds","Bradford"],project_types:["Industrial"],contractor_ids:["100"],
        research_companies:["Kitebridge Construction","Moorfield Works"],
        packages:[{trade:"Roofing",roles:["Buyer","Site manager"]}],
        time_zone:"Europe/London",crm:"not_configured",mail:"external",
        channels:{phone:"manager_review",personal_email:"disabled",campaign:"unknown"},
        qualification:{before_invitation:"watch",value_rule:"none",reviewer:"account_owner"},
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
        ? { reviewedThrough: date(-4) + "T02:02:00Z" }
        : {}),
      capturedAt,
      importedAt: date(-1) + "T02:02:00Z",
      baseline: false,
      accepted: projects.length,
      added: 2,
      changed: id === "alder" ? 3 : 1,
    },
  };
}

export function demoDetail(project) {
  const row = structuredClone(project);
  if (!row.SiteDetailsCheckedAt) return { ...row, SiteDetailsAvailable: false };
  return {
    ...row,
    SiteDetailsAvailable: true,
    Address: "24 Example Street, " + row.LaId,
    Summary: row.Name + " is a phased refurbishment for " + row.Client + ".",
    SiteManagerFirstName: row.SiteContact?.name.split(" ")[0],
    SiteManagerLastName: row.SiteContact?.name.split(" ")[1],
    SiteManagerJobTitle: row.SiteContact?.role,
    SiteManagerPhone: row.SiteContact ? "020 7946 0100" : undefined,
  };
}
