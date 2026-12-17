// Adapt only the licensed UI modules used here. No vendor sources go into Git.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const vendor = resolve(process.env.SF_NEXA_SOURCE || resolve(root, ".local/shadcn-nextjs-nexacrm-app-template-1.0.0"));
const target = resolve(root, "src/nexa-local");
const read = (file) => readFileSync(resolve(vendor, file), "utf8");
if (!existsSync(resolve(vendor, "package.json")))
  throw Error("Extract NexaCRM 1.0.0 into mini-crm/.local first. See README.");
const pkg = JSON.parse(read("package.json"));
if (
  pkg.name !== "shadcn-nextjs-nexacrm-admin-template" ||
  pkg.version !== "1.0.0"
)
  throw Error("Unsupported template");
function adapt(source, from, to) {
  if (!source.includes(from))
    throw Error("Unexpected NexaCRM source. Check template version.");
  return source.replace(from, to);
}
const modules = {};
for (const name of [
  "ui/badge",
  "ui/sidebar",
  "ui/kanban",
  "ui/scroll-area",
  "ui/sheet",
  "ui/button",
  "ui/dropdown-menu",
  "ui/input",
  "ui/textarea",
  "ui/tooltip",
  "ui/separator",
  "record/record-sheet",
  "record/editable-title",
  "ui/table",
  "ui/card",
  "ui/skeleton",
  "data-table/data-table",
  "data-table/data-table-empty-state",
  "data-table/data-table-header-cell",
  "data-table/data-table-types",
]) {
  const file =
    name.split("/").pop() + (name.endsWith("types") ? ".ts" : ".tsx");
  modules[file] = read(
    "src/components/" + name + (name.endsWith("types") ? ".ts" : ".tsx"),
  )
    .replaceAll(/@\/components\/(?:ui|record|data-table)\//g, "./")
    .replaceAll("@/hooks/use-mobile", "./use-mobile");
}
modules["use-mobile.ts"] = read("src/hooks/use-mobile.ts");
// Keep drag listeners on the grip, not the card's form controls.
modules["kanban.tsx"] = adapt(
  modules["kanban.tsx"],
  "    ...attributes,\n    ...listeners,\n    className: cn(isSortableDragging",
  "    className: cn(isSortableDragging",
);
modules["record-sheet.tsx"] = adapt(
  modules["record-sheet.tsx"],
  "w-[min(28rem,94vw)]",
  "data-[side=right]:w-[min(28rem,96vw)]",
);
let data = modules["data-table.tsx"];
data = adapt(
  data,
  "emptyLabel?: string",
  "emptyLabel?: string\n  label: string",
);
data = adapt(data, "emptyLabel =", "label, emptyLabel =");
data = adapt(data, "<Table className", "<Table aria-label={label} className");
modules["data-table.tsx"] = data;
modules["data-table-header-cell.tsx"] = adapt(
  modules["data-table-header-cell.tsx"],
  "<TableHead",
  "<TableHead aria-sort={header.column.getIsSorted()==='asc'?'ascending':header.column.getIsSorted()==='desc'?'descending':undefined}",
);
// Use the template's group and fixed-stage column shells without its Next.js
// navigation, demo identities, stage administration or writable mock stores.
function section(path, start, end) {
  const source = read("src/components/" + path + ".tsx");
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw Error("Unexpected NexaCRM block: " + path);
  return source.slice(a, b);
}
const navigation =
  section("layout/Sidebar", "    <SidebarGroup>", "    </SidebarGroup>") +
  "</SidebarGroup>";
const column =
  section("kanban/record-kanban", "    <Card\n", "    </Card>") + "</Card>";
modules["blocks.tsx"] = [
  "import type {ReactNode} from 'react'",
  "import {SidebarGroup,SidebarGroupContent,SidebarMenu,SidebarGroupLabel} from './sidebar'",
  "import {Card,CardHeader,CardContent} from './card'",
  "import {Badge} from './badge'",
  "import {KanbanColumnContent} from './kanban'",
  "import {cn} from '@/lib/utils'",
  "export function NavigationGroup({groupLabel,children}:{groupLabel:string; children:ReactNode}) {return (",
  navigation.replace(
    /\{data\.map[\s\S]*?\n        <\/SidebarMenu>/,
    "{children}</SidebarMenu>",
  ),
  ")}",
  "export function StageColumn({stage,label,count,children}:{stage:string;label:ReactNode;count:number;children:ReactNode}) {const isOverlay=false;return (",
  column
    .replace(/<Badge variant='secondary'[\s\S]*?<\/Badge>/, "{label}")
    .replace(/\{renderColumnMeta[^\n]*/, "")
    .replace(/\{canEdit \?[\s\S]*?<\/CardHeader>/, "</CardHeader>")
    .replaceAll("columns[stage]?.length ?? 0", "count")
    .replace(
      /\{\(columns[\s\S]*?<\/KanbanColumnContent>/,
      "{children}</KanbanColumnContent>",
    )
    .replace(
      /\{canEdit && onAddRecord[\s\S]*?<\/CardContent>/,
      "</CardContent>",
    ),
  ")}",
].join("\n");
const source = read("src/views/apps/opportunities/stats-cards.tsx");
const render = source.slice(
  source.indexOf("  return ("),
  source.indexOf("export default"),
);
if (!render.includes("stats.map")) throw Error("Unexpected stats block");
modules["index.tsx"] = [
  "import {Card,CardContent} from './card'",
  "import {Skeleton} from './skeleton'",
  "import type {LucideIcon} from 'lucide-react'",
  "export * from './sidebar'",
  "export * from './blocks'",
  "export * from './kanban'",
  "export const canDrag=true",
  "export {default as RecordDrawer} from './record-sheet'",
  "export {default as DataTable} from './data-table'",
  "export {default as EmptyState} from './data-table-empty-state'",
  "export function Stats({stats,hasHydrated}:{stats:{label:string;value:string;icon:LucideIcon}[];hasHydrated:boolean}){",
  adapt(
    render,
    "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:gap-6 xl:grid-cols-4",
    "metrics",
  ),
].join("\n");
mkdirSync(target, { recursive: true });
for (const [file, content] of Object.entries(modules))
  writeFileSync(resolve(target, file), content);
console.log(
  "NexaCRM " + pkg.version + " connected. Restart the local dev server.",
);
