import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { SpecCategory, VaultEntry } from "../types";
import { isInactive, type StatusFilter } from "../specStatus";
import { CATEGORY_LABELS, isMassEditable, type CategoryFilter } from "../specCategory";
import FacetSelect, { type FacetOption } from "./FacetSelect";

interface Props {
  root: string;
  entries: VaultEntry[];
  selectedPath: string | null;
  status: StatusFilter;
  onStatusChange: (next: StatusFilter) => void;
  category: CategoryFilter;
  onCategoryChange: (next: CategoryFilter) => void;
  onSelect: (path: string) => void;
  onNewSpec: () => void;
  onChangeFolder: () => void;
}

const ROW_HEIGHT_ESTIMATE = 52;
// Matches vault.py's _CONVERTING_MESSAGE -- a legacy .doc file is
// auto-converted to .docx in the background as soon as the vault sees it
// (no click needed), and shows this transient status until then.
const CONVERTING_MESSAGE = "Converting to .docx…";

const MAX_STATUS_LENGTH = 60;

/**
 * Active/Inactive used to be two independent toggles, which is four states
 * for a question that has three answers -- and the fourth, both off, is an
 * empty list with nothing on screen to say why. One of three choices
 * cannot express it, so it cannot be reached. The stored shape is
 * unchanged, because it is what Mass Edit reads.
 */
type StatusChoice = "" | "active" | "inactive";

function statusChoice(status: StatusFilter): StatusChoice {
  if (status.showActive && !status.showInactive) return "active";
  if (!status.showActive && status.showInactive) return "inactive";
  return "";
}

function statusFilterFor(choice: string): StatusFilter {
  if (choice === "active") return { showActive: true, showInactive: false };
  if (choice === "inactive") return { showActive: false, showInactive: true };
  return { showActive: true, showInactive: true };
}

function truncate(text: string): string {
  return text.length > MAX_STATUS_LENGTH ? text.slice(0, MAX_STATUS_LENGTH - 1) + "…" : text;
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

// The folder a spec sits in, relative to the vault root. Shown because a
// library organised by customer routinely holds same-named files in
// different folders -- without this, two specs look identical in the list.
function relativeFolder(root: string, path: string): string {
  const normRoot = root.replace(/[\\/]+$/, "");
  const rest = path.startsWith(normRoot) ? path.slice(normRoot.length) : path;
  const parts = rest.split(/[\\/]/).filter(Boolean);
  parts.pop(); // drop the filename
  return parts.join(" / ");
}

export default function Sidebar({
  root,
  entries,
  selectedPath,
  status,
  onStatusChange,
  category,
  onCategoryChange,
  onSelect,
  onNewSpec,
  onChangeFolder,
}: Props) {
  // A vault can have thousands of entries -- sorting with localeCompare on
  // every render (not just when entries actually change) was measurable at
  // that scale, on top of rendering every single one as a real DOM node
  // unconditionally (fixed below via virtualization, the bigger cost of
  // the two: thousands of always-mounted buttons made the sidebar visibly
  // slow to render and scroll).
  const [query, setQuery] = useState("");
  // Most people looking for a spec know the customer before they know
  // anything else, and a library organised by customer folder makes it the
  // natural first cut. Typing it into the search box works, but only if you
  // remember exactly how it is spelled -- "LIQUIPAK CORPORATION" is not
  // something anyone wants to type, and "3M COMPANY" is easy to get wrong.
  const [customer, setCustomer] = useState("");
  // The Active/Inactive state lives in the app, not here: it filters the
  // mass-edit grid too, so a spec hidden in one place is hidden in both.
  const { showActive, showInactive } = status;

  const sorted = useMemo(
    () => [...entries].sort((a, b) => fileName(a.path).localeCompare(fileName(b.path))),
    [entries],
  );

  const inactiveCount = useMemo(
    () => sorted.filter((entry) => isInactive(root, entry.path)).length,
    [sorted, root],
  );

  // Counted once, so each choice can say how many specs it holds -- the
  // number is what makes the filter safe to use: you can see nothing has
  // gone missing, it has just moved.
  const categoryCounts = useMemo(() => {
    const counts = new Map<SpecCategory, number>();
    for (const entry of sorted) {
      if (!entry.category) continue;
      counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
    }
    return counts;
  }, [sorted]);

  // Every customer in the vault, with how many specs each has. Sorted by
  // name rather than count: this is a list people scan for one they already
  // have in mind, not a ranking.
  const customers = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of sorted) {
      const name = (entry.customer ?? "").trim();
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [sorted]);

  // A selected customer can stop existing -- their last spec gets renamed,
  // refiled, or the vault is reopened somewhere else. Falling back to "all"
  // beats showing an empty list with a blank dropdown and no clue why.
  // Derived rather than reset in an effect, so if that customer comes back
  // the selection comes back with them.
  const activeCustomer = customers.some(([name]) => name === customer) ? customer : "";

  // Offered only when the vault actually holds more than one kind of spec.
  // A control that cannot change anything is noise in a narrow sidebar.
  const categories = useMemo(
    () => (Object.keys(CATEGORY_LABELS) as SpecCategory[]).filter((c) => (categoryCounts.get(c) ?? 0) > 0),
    [categoryCounts],
  );

  // Search spec number, customer, file name and folder together: people look
  // for a spec by whichever of those they happen to know.
  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return sorted.filter((entry) => {
      if (category !== "all" && entry.category !== category) return false;
      if (activeCustomer && (entry.customer ?? "").trim() !== activeCustomer) return false;
      if (!(isInactive(root, entry.path) ? showInactive : showActive)) return false;
      if (!term) return true;
      return [entry.spec_number, entry.customer, fileName(entry.path), relativeFolder(root, entry.path)]
        .some((field) => (field ?? "").toLowerCase().includes(term));
    });
  }, [sorted, query, root, showActive, showInactive, category, activeCustomer]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Each facet's choices, with how many specs each holds. The count is what
  // makes a filter safe to pick: it is visible before you commit to it, so
  // narrowing to nothing is a decision rather than a surprise.
  const customerOptions = useMemo<FacetOption[]>(
    () => [
      { value: "", label: "All customers", count: sorted.length },
      ...customers.map(([name, count]) => ({ value: name, label: name, count })),
    ],
    [customers, sorted.length],
  );

  const categoryOptions = useMemo<FacetOption[]>(
    () => [
      { value: "", label: "All categories", count: sorted.length },
      ...categories.map((name) => ({
        value: name,
        label: CATEGORY_LABELS[name],
        count: categoryCounts.get(name),
        // Said where the choice is made rather than in a note underneath
        // it, which is the moment it is worth knowing.
        hint: isMassEditable(name) ? undefined : "Spec Detail only — not in Mass Edit",
        tone: `category-${name}`,
      })),
    ],
    [categories, categoryCounts, sorted.length],
  );

  const statusOptions = useMemo<FacetOption[]>(
    () => [
      { value: "", label: "Any status", count: sorted.length },
      { value: "active", label: "Active only", count: sorted.length - inactiveCount },
      {
        value: "inactive",
        label: "Inactive only",
        count: inactiveCount,
        hint: "Filed under an Inactive or Obsolete folder",
      },
    ],
    [sorted.length, inactiveCount],
  );

  const chosenStatus = statusChoice(status);
  const filtering =
    query.trim() !== "" || activeCustomer !== "" || category !== "all" || chosenStatus !== "";

  function clearFilters() {
    setQuery("");
    setCustomer("");
    onCategoryChange("all");
    onStatusChange({ showActive: true, showInactive: true });
  }

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT_ESTIMATE,
    overscan: 12,
  });

  return (
    <div className="sidebar">
      <div className="sidebar-root">
        <span className="sidebar-root-path" title={root}>
          {root}
        </span>
        <button className="change-folder-button" onClick={onChangeFolder} title="Open a different folder">
          Change
        </button>
      </div>
      {/* One object, not four controls stacked on top of each other: a
          search box, a row per facet, and one line saying what is left.
          Each row reads as a sentence and carries its own current value,
          so the state of the filter is readable without opening anything
          -- and there is one way to change any of it, learned once. */}
      <div className="navigator" role="search">
        <div className="navigator-search">
          <svg className="navigator-search-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            className="sidebar-search"
            placeholder="Search spec #, customer, file…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search specs"
          />
          {query !== "" && (
            <button
              type="button"
              className="navigator-search-clear"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              title="Clear search"
            >
              ×
            </button>
          )}
        </div>

        {/* A facet that cannot change anything is noise in a narrow
            sidebar, so each appears only once the vault has something for
            it to choose between. */}
        {customers.length > 1 && (
          <FacetSelect
            name="Customer"
            value={activeCustomer}
            options={customerOptions}
            onChange={setCustomer}
            searchable={customers.length > 12}
            searchPlaceholder="Search customers…"
          />
        )}
        {categories.length > 1 && (
          <FacetSelect
            name="Category"
            value={category === "all" ? "" : category}
            options={categoryOptions}
            onChange={(next) => onCategoryChange((next || "all") as CategoryFilter)}
          />
        )}
        {inactiveCount > 0 && (
          <FacetSelect
            name="Status"
            value={chosenStatus}
            options={statusOptions}
            onChange={(next) => onStatusChange(statusFilterFor(next))}
          />
        )}

        {/* Always rendered, filtering or not. It is the one authoritative
            count -- the per-option counts exist to choose by, this one to
            check against -- and a line that comes and goes would move
            every row below it each time you typed. */}
        <div className="navigator-summary">
          <span className="navigator-count" aria-live="polite">
            {filtering ? (
              <>
                <strong>{filtered.length.toLocaleString()}</strong> of {sorted.length.toLocaleString()} specs
              </>
            ) : (
              <>
                <strong>{sorted.length.toLocaleString()}</strong> specs
              </>
            )}
          </span>
          {filtering && (
            <button type="button" className="navigator-clear" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
      </div>

      <button className="new-spec-button" onClick={onNewSpec}>
        <span aria-hidden="true">+</span> New Spec
      </button>
      <div className="sidebar-list" ref={scrollRef}>
        <div style={{ position: "relative", height: virtualizer.getTotalSize(), width: "100%" }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const entry = filtered[vi.index];
            const isPending = entry.error === CONVERTING_MESSAGE;
            const folder = relativeFolder(root, entry.path);
            return (
              <button
                key={entry.path}
                ref={virtualizer.measureElement}
                data-index={vi.index}
                className={`sidebar-item ${entry.path === selectedPath ? "selected" : ""} ${
                  !entry.supported ? "unsupported" : ""
                }`}
                style={{ transform: `translateY(${vi.start}px)` }}
                onClick={() => onSelect(entry.path)}
                title={entry.error ?? entry.path}
              >
                <span className="sidebar-item-name">
                  {fileName(entry.path)}
                  {/* Marked on the row itself, not only in the filter: in a
                      mixed list you have to be able to tell which specs
                      Mass Edit will not cover without selecting them. */}
                  {entry.category && !isMassEditable(entry.category) && (
                    <span className={`category-tag category-${entry.category}`}>
                      {CATEGORY_LABELS[entry.category]}
                    </span>
                  )}
                </span>
                {folder && (
                  <span className="sidebar-item-folder" title={entry.path}>
                    {folder}
                  </span>
                )}
                {entry.supported ? (
                  <span className="sidebar-item-meta">
                    {entry.spec_number} · Rev {entry.revision_number}
                  </span>
                ) : (
                  <span className={`sidebar-item-meta ${isPending ? "pending" : "error"}`}>
                    {entry.error ? truncate(entry.error) : "unreadable"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {sorted.length === 0 && <div className="sidebar-empty">No spec files found in this folder.</div>}
      </div>
    </div>
  );
}
