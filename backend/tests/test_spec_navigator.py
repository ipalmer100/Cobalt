"""Guards on the spec navigator -- the sidebar's one filter control.

Read from the source, because there is no browser in this suite. That
makes them a weak test of behaviour and a strong test of intent: each one
pins a decision that is invisible in a diff and that a later tidy-up would
undo without noticing.

Every one was verified in a real browser first, against vaults built to
trip it: many customers, both categories, a large retired population,
names far too long for the row, a vault with nothing to filter by at all,
and an empty folder.
"""

from __future__ import annotations

import pathlib
import re

FRONTEND = pathlib.Path(__file__).resolve().parents[2] / "frontend" / "src"
SIDEBAR = (FRONTEND / "components" / "Sidebar.tsx").read_text()
FACET = (FRONTEND / "components" / "FacetSelect.tsx").read_text()
CSS = (FRONTEND / "App.css").read_text()
TSX = "\n".join(path.read_text() for path in FRONTEND.rglob("*.tsx"))


def test_one_idiom_does_the_filtering():
    """A text input, a native select, a segmented button group and a pair
    of toggles used to stack down the sidebar -- four ways to narrow one
    list, each with its own interaction rules and its own way of showing a
    count. Learning the first taught you nothing about the next."""
    assert SIDEBAR.count("<FacetSelect") == 3, "every facet goes through the same control"
    for gone in ("sidebar-customer", "category-segmented", "status-toggle", "sidebar-status-filter"):
        assert gone not in TSX, f"{gone} is back"
        assert gone not in CSS, f"{gone} still has styles"
    assert "<select" not in SIDEBAR, "a native select cannot carry a count or a hint"


def test_a_facet_shows_its_own_value_without_being_opened():
    """The row reads as a sentence -- "Customer: Aurora Foods" -- so the
    state of the filter can be read rather than remembered, and a filter
    that is hiding things says so on its face."""
    assert ".facet-value" in CSS and ".facet-name" in CSS
    assert re.search(r"\.facet-row\.set \.facet-value\s*{[^}]*color:\s*var\(--accent\)", CSS), (
        "a facet that is narrowing the list has to look different from one that is not"
    )


def test_the_menu_does_not_cover_the_other_facets():
    """Anchored under its own row, an open menu sat on top of the rows
    below it: they could not be clicked while it was open, and on a facet
    with no search box the click landed on an *option* of the open menu --
    aiming at Status and silently picking a customer instead."""
    menu = CSS[CSS.index(".facet-menu {") : CSS.index("}", CSS.index(".facet-menu {"))]
    assert "position: absolute" in menu
    navigator = CSS[CSS.index(".navigator {") : CSS.index("}", CSS.index(".navigator {"))]
    assert "position: relative" in navigator, "the menu anchors to the card, so the card must be the origin"
    facet = CSS[CSS.index("\n.facet {") : CSS.index("}", CSS.index("\n.facet {"))]
    assert "position: relative" not in facet, "a positioned row would re-anchor the menu back onto it"
    assert "overflow: hidden" not in navigator, "that would clip the menu the card is the origin of"


def test_the_way_back_is_always_offered():
    """The unfiltered option is pinned and never searched. It matched its
    own label otherwise: typing "a" turned up "All customers" as though it
    were a customer, and typing a name that matched nothing took away the
    only way back."""
    assert 'option.value === "" || option.label.toLowerCase().includes(term)' in FACET
    assert "navigator-clear" in SIDEBAR, "and one control clears every facet at once"
    assert "function clearFilters()" in SIDEBAR


def test_status_has_three_answers_rather_than_four_states():
    """Two independent toggles is four states for a three-answer question,
    and the fourth -- both off -- is an empty list with nothing on screen
    to say why. The stored shape is untouched, because Mass Edit reads
    it."""
    assert "function statusFilterFor" in SIDEBAR
    assert SIDEBAR.count("showActive") >= 2 and "showInactive" in SIDEBAR
    options = SIDEBAR[SIDEBAR.index("const statusOptions") : SIDEBAR.index("const chosenStatus")]
    assert options.count('value:') == 3, "exactly three choices"
    assert '{ showActive: true, showInactive: true }' in SIDEBAR


def test_a_facet_with_one_answer_is_not_shown():
    """A control that cannot change anything is noise in a narrow
    sidebar."""
    assert "customers.length > 1 &&" in SIDEBAR
    assert "categories.length > 1 &&" in SIDEBAR
    assert "inactiveCount > 0 &&" in SIDEBAR


def test_counts_appear_where_each_one_is_for():
    """Per-option counts are chosen by; the summary count is checked
    against. The summary is always rendered, filtering or not -- a line
    that comes and goes moves every row below it on each keystroke."""
    assert "navigator-summary" in SIDEBAR and "navigator-count" in SIDEBAR
    assert 'aria-live="polite"' in SIDEBAR, "the count changes without the focus moving to it"
    assert "count: option.count" not in FACET  # counts come from the caller, not invented here
    assert "facet-option-count" in FACET and "tabular-nums" in CSS


def test_the_control_can_be_driven_from_the_keyboard():
    for key in ("ArrowDown", "ArrowUp", "Home", "End", "Escape", "Enter", "Tab"):
        assert f'"{key}"' in FACET, f"{key} does nothing"
    assert "buttonRef.current?.focus()" in FACET, "focus has to come back to the row it left"
    assert 'aria-haspopup="listbox"' in FACET
    assert 'role="listbox"' in FACET and 'role="option"' in FACET
    assert "aria-activedescendant" in FACET
    assert "aria-expanded={open}" in FACET
    assert "aria-selected={option.value === value}" in FACET


def test_the_whole_interface_shows_keyboard_focus():
    """There was exactly one focus rule in this stylesheet, so tabbing
    through the app meant losing track of where you were. `:where()` keeps
    it at zero specificity, which makes it a floor that any component can
    still override rather than a blanket."""
    assert ":focus-visible" in CSS
    floor = re.search(r":where\(([^)]*)\):focus-visible\s*{([^}]*)}", CSS)
    assert floor, "the app-wide focus floor is gone"
    assert "button" in floor.group(1) and "input" in floor.group(1)
    assert "outline" in floor.group(2)


def test_motion_is_optional():
    assert "prefers-reduced-motion" in CSS


def test_no_rule_is_left_behind_with_nothing_to_style():
    """Dead CSS is how a stylesheet stops being readable: the next person
    cannot tell which rules still matter."""
    ignore = {"category-standard", "category-blown-film"}
    declared = {name for name in re.findall(r"\.([a-z][a-z0-9-]{3,})", CSS)}
    orphans = sorted(name for name in declared if name not in TSX and name not in ignore)
    assert orphans == [], f"styles with nothing to apply to: {orphans}"
