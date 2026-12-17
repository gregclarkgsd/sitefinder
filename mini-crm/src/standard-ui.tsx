import { flexRender, type Table as TableModel } from "@tanstack/react-table";
import type { LucideIcon } from "lucide-react";
import {
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TableHeader,
} from "@/components/ui/table";

export function DataTable<T>({
  table,
  label,
  onRowClick,
  emptyState,
}: {
  table: TableModel<T>;
  label: string;
  onRowClick: (r: T) => void;
  emptyState: React.ReactNode;
}) {
  return (
    <>
      <Table aria-label={label}>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((h) => {
                const sort = h.column.getIsSorted();
                const content = flexRender(
                  h.column.columnDef.header,
                  h.getContext(),
                );
                return (
                  <TableHead
                    key={h.id}
                    aria-sort={
                      sort
                        ? sort === "desc"
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    {content}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((r) => (
            <TableRow
              key={r.id}
              data-state={r.getIsSelected() ? "selected" : undefined}
              onClick={(e) => {
                if (
                  !(e.target as HTMLElement).closest("button,[role=checkbox]")
                )
                  onRowClick(r.original);
              }}
            >
              {r.getVisibleCells().map((c) => (
                <TableCell key={c.id}>
                  {flexRender(c.column.columnDef.cell, c.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {table.getRowModel().rows.length === 0 && emptyState}
    </>
  );
}
export function EmptyState({
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="text-center py-16 muted">
      {title}
      <p>{description}</p>
    </div>
  );
}
export function Stats({
  stats,
  hasHydrated,
}: {
  stats: { label: string; value: string; icon: LucideIcon }[];
  hasHydrated: boolean;
}) {
  return (
    <div className="metrics">
      {stats.map(({ label, value, icon: Icon }) => (
        <div
          key={label}
          className="flex justify-between items-start p-4 border rounded-xl"
        >
          <div className="space-y-2">
            <p className="text-muted-foreground">{label}</p>
            <p className="text-2xl font-semibold">
              {hasHydrated ? value : "—"}
            </p>
          </div>
          <span className="flex items-center justify-center bg-muted text-muted-foreground rounded-lg size-9">
            <Icon size={20} />
          </span>
        </div>
      ))}
    </div>
  );
}

import {
  createContext,
  useContext,
  useState,
  type ReactNode,
  type ComponentProps,
} from "react";
import { PanelLeft } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

export function RecordDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto text-sm">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{subtitle}</SheetDescription>
        </SheetHeader>
        <div className="px-5 pb-5">{children}</div>
      </SheetContent>
    </Sheet>
  );
}

const Navigation = createContext({
  open: true,
  toggleSidebar: () => {},
  openMobile: false,
  setOpenMobile: (_open: boolean) => {},
});
export function SidebarProvider({
  children,
  className,
}: ComponentProps<"div">) {
  const [open, setOpen] = useState(true);
  const [openMobile, setOpenMobile] = useState(false);
  const toggleSidebar = () =>
    matchMedia("(min-width:768px)").matches
      ? setOpen((v) => !v)
      : setOpenMobile((v) => !v);
  return (
    <Navigation.Provider
      value={{ open, openMobile, setOpenMobile, toggleSidebar }}
    >
      <div className={className}>{children}</div>
    </Navigation.Provider>
  );
}
export const useSidebar = () => useContext(Navigation);
export function Sidebar({ children }: { children: ReactNode }) {
  const { open, openMobile, setOpenMobile } = useSidebar();
  return (
    <>
      {open && (
        <div className="sticky top-0 hidden md:flex w-60 h-dvh flex-col">
          {children}
        </div>
      )}
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent side="left">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          {children}
        </SheetContent>
      </Sheet>
    </>
  );
}
export function SidebarTrigger(props: ComponentProps<"button">) {
  const { toggleSidebar } = useSidebar();
  return (
    <button {...props} onClick={toggleSidebar}>
      <PanelLeft size={18} />
    </button>
  );
}
export const SidebarHeader = "div",
  SidebarFooter = "div",
  SidebarContent = "div",
  SidebarMenuButton = "button";
export const canDrag = false;
type Move = {
  activeContainer: string;
  activeIndex: number;
  overContainer: string;
};
export function Kanban<T>({
  children,
}: {
  children: ReactNode;
  value: Record<string, T[]>;
  onValueChange: () => void;
  getItemValue: (item: T) => string;
  onMove: (e: Move) => void;
}) {
  return <>{children}</>;
}
export const KanbanBoard = "div";
export function KanbanColumn({
  value,
  children,
  ...props
}: ComponentProps<"div"> & { value: string; disabled?: boolean }) {
  return <div {...props}>{children}</div>;
}
export const KanbanItem = KanbanColumn,
  KanbanItemHandle = "div";

export const SidebarMenuItem = "li";
export function NavigationGroup({
  groupLabel,
  children,
}: {
  groupLabel: string;
  children: ReactNode;
}) {
  return (
    <>
      <div className="group-label">{groupLabel}</div>
      <ul>{children}</ul>
    </>
  );
}
export function StageColumn({
  label,
  count,
  children,
}: {
  stage: string;
  label: ReactNode;
  count: number;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-muted/50 grid gap-2 p-2">
      <h2>
        {label} {count}
      </h2>
      {children}
    </div>
  );
}
