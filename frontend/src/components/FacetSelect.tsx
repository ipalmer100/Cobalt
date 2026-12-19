import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

export interface FacetOption {
  /** "" is the unfiltered choice. */
  value: string;
  label: string;
  count?: number;
  /** A second line, for what choosing this option implies. */
  hint?: string;
  /** Extra class on the option and on the button when it is the one chosen. */
  tone?: string;
}

interface Props {
  /** The facet's name, shown on the left of the row and never changing. */
  name: string;
  value: string;
  options: FacetOption[];
  onChange: (value: string) => void;
  /** Adds a filter box above the list. Worth it past a dozen options. */
  searchable?: boolean;
  searchPlaceholder?: string;
}

/**
 * One row of the spec navigator: a name, the value currently chosen, and a
 * list to choose from.
 *
 * Three of these replace a native `<select>`, a segmented button group and
 * a pair of toggles -- three idioms for one job, each with its own
 * interaction rules and its own way of showing a count. One idiom, repeated,
 * is the whole point: having learned the first row you have learned all of
 * them, and the row always reads as a sentence -- "Customer: all customers"
 * -- so the current state is legible without opening anything.
 *
 * Built rather than reached for, because a native `<select>` cannot show a
 * count or a second line against an option, and the counts are what make
 * the filter safe to use: you can see that nothing has gone missing, it has
 * only moved.
 */
export default function FacetSelect({
  name,
  value,
  options,
  onChange,
  searchable = false,
  searchPlaceholder,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Which option the keyboard is on. Separate from `value`: moving through
  // a list is not the same as choosing from it, and conflating them means
  // arrowing past an option applies it.
  const [cursor, setCursor] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const baseId = useId();

  const chosen = options.find((option) => option.value === value) ?? options[0];

  // The unfiltered option is pinned, never searched. It is the way back to
  // the whole list, so it has to be in the same place whatever is typed --
  // and matching it on its own label is an accident anyway: searching "a"
  // was turning up "All customers" as though it were a customer.
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return options;
    return options.filter(
      (option) => option.value === "" || option.label.toLowerCase().includes(term),
    );
  }, [options, search]);

  // Reopening lands on what is currently chosen rather than at the top, so
  // the list opens where you left it.
  useLayoutEffect(() => {
    if (!open) return;
    const index = visible.findIndex((option) => option.value === value);
    setCursor(index < 0 ? 0 : index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (searchable) searchRef.current?.focus();
    else listRef.current?.focus();
  }, [open, searchable]);

  // Pointer-down rather than click: a click that starts inside and ends
  // outside should not close the list out from under the drag.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  // Keep the cursor in view when it moves by keyboard.
  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-cursor="true"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, cursor]);

  function close(returnFocus = true) {
    setOpen(false);
    setSearch("");
    if (returnFocus) buttonRef.current?.focus();
  }

  function choose(option: FacetOption) {
    onChange(option.value);
    close();
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Tab") {
      close(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (visible.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setCursor((prev) => (prev + step + visible.length) % visible.length);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setCursor(event.key === "Home" ? 0 : visible.length - 1);
      return;
    }
    if (event.key === "Enter" || (event.key === " " && !searchable)) {
      event.preventDefault();
      const option = visible[cursor];
      if (option) choose(option);
    }
  }

  const summary = chosen?.label ?? "";

  return (
    <div className="facet" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`facet-row ${value ? "set" : ""} ${open ? "open" : ""} ${chosen?.tone ?? ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        // The row reads as "Customer, all customers" to a screen reader,
        // which is the same sentence it reads as on screen.
        aria-label={`${name}, ${summary}`}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="facet-name">{name}</span>
        <span className="facet-value" title={summary}>
          {summary}
        </span>
        <svg className="facet-chevron" viewBox="0 0 10 6" aria-hidden="true" focusable="false">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div className="facet-menu">
          {searchable && (
            <input
              ref={searchRef}
              className="facet-search"
              placeholder={searchPlaceholder ?? `Search ${name.toLowerCase()}…`}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setCursor(0);
              }}
              onKeyDown={onKeyDown}
              aria-label={searchPlaceholder ?? `Search ${name.toLowerCase()}`}
            />
          )}
          <div
            ref={listRef}
            className="facet-options"
            role="listbox"
            tabIndex={searchable ? -1 : 0}
            aria-label={name}
            aria-activedescendant={visible[cursor] ? `${baseId}-${cursor}` : undefined}
            onKeyDown={onKeyDown}
          >
            {visible.map((option, index) => (
              <div
                key={option.value}
                id={`${baseId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                data-cursor={index === cursor}
                className={`facet-option ${option.value === value ? "chosen" : ""} ${
                  index === cursor ? "cursor" : ""
                } ${option.tone ?? ""}`}
                onMouseEnter={() => setCursor(index)}
                onClick={() => choose(option)}
              >
                <span className="facet-option-text">
                  <span className="facet-option-label" title={option.label}>
                    {option.label}
                  </span>
                  {option.hint && <span className="facet-option-hint">{option.hint}</span>}
                </span>
                {option.count != null && (
                  <span className="facet-option-count">{option.count.toLocaleString()}</span>
                )}
              </div>
            ))}
            {/* The pinned option is always there, so "nothing matched"
                means nothing but it matched. */}
            {search.trim() !== "" && visible.every((option) => option.value === "") && (
              <div className="facet-empty">No {name.toLowerCase()} matches “{search.trim()}”.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
