import { useMemo, useRef, useState } from "react";

/** What a replace would do, counted before anything is staged. */
export interface ReplacePreview {
  /** Rows the current selection matches, every *other* filter applied. */
  matched: number;
  /** Of those, the cells that would actually change. */
  cells: number;
  /** How many documents those cells live in. */
  specs: number;
  /** Matched rows whose own table has no such cell -- left alone. */
  skipped: number;
  /** Matched rows that already hold the new value. */
  unchanged: number;
}

export interface ReplaceSupport {
  /** The column being replaced in, for the wording. */
  column: string;
  /** Why replace can't run yet (the grid is read-only), or null when it can. */
  locked: string | null;
  preview: (values: string[], newValue: string) => ReplacePreview;
  onReplace: (values: string[], newValue: string) => void;
}

interface Props {
  distinctValues: string[];
  selected: Set<string> | null; // null = no filter (everything shown)
  formatLabel?: (value: string) => string;
  /** Omitted for a column no document actually stores (File Path, Customer…). */
  replace?: ReplaceSupport;
  onApply: (selected: Set<string> | null) => void;
  onClose: () => void;
}

/**
 * Excel's AutoFilter menu, including the part people actually use: type in
 * the search box and press OK, and you get what you searched for.
 *
 * That case used to fail. Every value starts checked, so searching without
 * unchecking anything left everything checked, which was read as "no filter"
 * and cleared it -- searching for one customer showed all of them. Now a
 * search term narrows what Apply commits, exactly as Excel does: the
 * matching values become the filter, whether or not you touched a checkbox.
 *
 * The menu is also where a mass change starts. Having narrowed a column to
 * the four ways one supplier's name got typed, the obvious next thing to
 * want is all four to read the same -- and dragging a fill handle down
 * sixteen thousand rows is not a way to get it. CHANGE TO does it to the
 * selection and to nothing else: the rows this menu is choosing among have
 * already had every other filter, and the Active/Inactive scope, applied to
 * them, so a value that is out of view cannot be reached from here.
 */
export default function ColumnFilterMenu({
  distinctValues,
  selected,
  formatLabel,
  replace,
  onApply,
  onClose,
}: Props) {
  // Held in a ref so the memo below does not re-run on every render just
  // because the parent passed a fresh arrow function.
  const labelRef = useRef(formatLabel);
  labelRef.current = formatLabel;
  const label = (v: string) => (labelRef.current ? labelRef.current(v) : v);
  const replaceRef = useRef(replace);
  replaceRef.current = replace;
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(() => new Set(selected ?? distinctValues));
  const [replacement, setReplacement] = useState("");

  const searching = search.trim() !== "";
  // Trimmed deliberately. The whole point of a mass change is to turn four
  // spellings of a supplier into one, and "Polyplex " with a trailing space
  // is a fifth spelling that looks identical on screen.
  const wanted = replacement.trim();

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return distinctValues;
    return distinctValues.filter((v) => label(v).toLowerCase().includes(term));
  }, [distinctValues, search]);

  // What Apply would commit right now. While searching, only the matches
  // count -- searching *is* the selection, which is why typing a term and
  // pressing Apply just works.
  const effective = useMemo(
    () => (searching ? visible.filter((v) => checked.has(v)) : distinctValues.filter((v) => checked.has(v))),
    [searching, visible, distinctValues, checked],
  );

  // Counted from the live rows, not from the value list: two rows can share
  // a supplier name and only one of them have a Supplier cell to write it
  // into. Recomputed when the selection or the typed value changes; the
  // click recomputes it again from scratch, so a stale count can mislead
  // but can never mis-target a write.
  const preview = useMemo(() => {
    const support = replaceRef.current;
    if (!support || support.locked || !wanted || effective.length === 0) return null;
    return support.preview(effective, wanted);
  }, [effective, wanted]);

  const allVisibleChecked = visible.length > 0 && visible.every((v) => checked.has(v));
  const canReplace = replace != null && !replace.locked && wanted !== "" && preview != null && preview.cells > 0;

  function toggle(value: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  }

  function toggleAllVisible() {
    setChecked((prev) => {
      const next = new Set(prev);
      if (allVisibleChecked) for (const v of visible) next.delete(v);
      else for (const v of visible) next.add(v);
      return next;
    });
  }

  function apply() {
    if (effective.length === 0) return; // Excel won't let you hide every row
    // "Everything, with nothing searched" is genuinely no filter -- store
    // null so a value that appears later (a spec added after this filter
    // was set) isn't retroactively hidden by a frozen list.
    const isEverything = !searching && effective.length === distinctValues.length;
    onApply(isEverything ? null : new Set(effective));
    onClose();
  }

  function runReplace() {
    if (!canReplace || !replace) return;
    replace.onReplace(effective, wanted);
    onClose();
  }

  function replaceNote(): string {
    if (!replace) return "";
    if (replace.locked) return replace.locked;
    if (effective.length === 0) return "Tick at least one value above.";
    if (!wanted) return "Type what those rows should say instead.";
    if (!preview) return "";
    if (preview.cells === 0) {
      if (preview.unchanged === preview.matched) {
        return `All ${preview.matched} already read “${wanted}”.`;
      }
      if (preview.skipped === preview.matched) {
        return `No spec in this selection has a “${replace.column}” cell to write.`;
      }
      return "Nothing left to change.";
    }
    const parts = [
      `Changes ${preview.cells} ${preview.cells === 1 ? "cell" : "cells"}` +
        ` in ${preview.specs} ${preview.specs === 1 ? "spec" : "specs"}.`,
    ];
    if (preview.unchanged > 0) parts.push(`${preview.unchanged} already match.`);
    if (preview.skipped > 0) {
      parts.push(`${preview.skipped} skipped — no “${replace.column}” cell in those specs.`);
    }
    parts.push("Nothing is written until you save.");
    return parts.join(" ");
  }

  return (
    <div className={`filter-menu ${replace ? "has-replace" : ""}`} onClick={(e) => e.stopPropagation()}>
      <input
        className="filter-menu-search"
        placeholder="Search…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
        autoFocus
      />

      <label className="filter-menu-item filter-menu-all">
        <input type="checkbox" checked={allVisibleChecked} onChange={toggleAllVisible} />
        <span>{searching ? "Select all search results" : "Select all"}</span>
      </label>

      <div className="filter-menu-list">
        {visible.map((value) => (
          <label key={value} className="filter-menu-item">
            <input type="checkbox" checked={checked.has(value)} onChange={() => toggle(value)} />
            <span>{label(value) || "(blank)"}</span>
          </label>
        ))}
        {visible.length === 0 && <div className="filter-menu-empty">No matching values.</div>}
      </div>

      <div className="filter-menu-count">
        {effective.length} of {distinctValues.length} shown
      </div>

      {replace && (
        <div className="filter-menu-replace">
          <label className="filter-menu-replace-row">
            <span className="filter-menu-replace-label">CHANGE TO:</span>
            <input
              className="filter-menu-replace-input"
              value={replacement}
              disabled={replace.locked !== null}
              placeholder={replace.locked ? "" : "New value"}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  runReplace();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  onClose();
                }
              }}
            />
          </label>
          <div className="filter-menu-replace-note">{replaceNote()}</div>
          <button
            className="primary filter-menu-replace-btn"
            onClick={runReplace}
            disabled={!canReplace}
            title={canReplace ? `Stage this change for ${preview!.cells} cells` : undefined}
          >
            {canReplace
              ? `Change ${preview!.cells} ${preview!.cells === 1 ? "cell" : "cells"}`
              : "Change"}
          </button>
        </div>
      )}

      <div className="filter-menu-footer">
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          onClick={apply}
          disabled={effective.length === 0}
          title={effective.length === 0 ? "Select at least one value" : undefined}
        >
          Apply
        </button>
      </div>
    </div>
  );
}
