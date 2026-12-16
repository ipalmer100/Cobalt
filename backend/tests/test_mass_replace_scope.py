"""Guards on what a Mass Edit "CHANGE TO" is allowed to reach.

The grid is TypeScript and there is no browser in this suite, so these read
the source. That is a weak test of behaviour and a strong test of intent:
each one pins a decision that is invisible in a diff and expensive to get
wrong, because getting it wrong means writing into customer specs the
person filtering never saw.

Every one of these was verified in a real browser against a vault built to
trip it -- a non-selected value, a customer another filter excluded, a spec
filed under Inactive, a table with no such column, a blank cell. Breaking
any of them on purpose made that run fail. These tests are here so the next
change to the grid has to break them on purpose too.
"""

from __future__ import annotations

import pathlib
import re

FRONTEND = pathlib.Path(__file__).resolve().parents[2] / "frontend" / "src" / "components"
GRID = (FRONTEND / "MassEditGrid.tsx").read_text()
MENU = (FRONTEND / "ColumnFilterMenu.tsx").read_text()


def _body(source: str, signature: str) -> str:
    """The text of one function, from its signature to the next top-level one."""
    start = source.index(signature)
    rest = source[start + len(signature):]
    end = re.search(r"\n  (?:function|const|async function) ", rest)
    return rest[: end.start()] if end else rest


def test_a_replace_reads_the_rows_the_open_menu_is_choosing_among():
    """Not every row in the vault, and not every row in scope: the ones the
    menu itself drew its values from. That set already has every *other*
    column's filter and the Active/Inactive scope applied to it, which is
    the whole reason a replace cannot reach a row that is filtered out."""
    assert "rowsPassingAllBut(openFilterColumn)" in GRID
    candidates = _body(GRID, "const replaceCandidates = useMemo(")
    assert "rowsPassingAllBut(openFilterColumn)" in candidates

    plan = _body(GRID, "function planReplace(")
    assert "for (const row of replaceCandidates)" in plan, (
        "planReplace must iterate the candidate set, not re-derive its own"
    )
    for wider in ("of rows)", "of inScopeRows)", "of sortedRows)", "of filteredRows)"):
        assert wider not in plan, f"planReplace reaches past the open menu's rows: {wider}"


def test_a_replace_only_touches_the_values_that_are_selected():
    plan = _body(GRID, "function planReplace(")
    assert "if (!wanted.has(current)) continue;" in plan


def test_a_replace_matches_on_the_stored_value_exactly_as_the_filters_do():
    """A filter tests `cellText`. If a replace tested anything else -- a
    staged draft, a trimmed or lower-cased copy -- the rows it changed and
    the rows the grid showed would be two different sets."""
    plan = _body(GRID, "function planReplace(")
    assert "const current = cellText(row, column, columnIndex);" in plan


def test_a_row_with_no_such_cell_is_skipped_and_counted():
    """Two specs can agree on a supplier and only one of them have a
    Supplier column. Writing to the other is impossible; pretending it
    worked is worse than saying so."""
    plan = _body(GRID, "function planReplace(")
    assert "!refFor(columnIndex, row, column) || !hasCell(row, column, columnIndex)" in plan
    assert "skipped += 1;" in plan
    assert "skipped" in _body(MENU, "function replaceNote()")


def test_nothing_is_written_until_the_revision_is():
    """A replace stages drafts down the same path as a typed cell and a
    fill-handle drag. It must not grow a write path of its own."""
    apply_replace = _body(GRID, "function applyReplace(")
    assert "stageMany(" in apply_replace
    assert "commitEdits" not in apply_replace
    # One commit path in the whole grid, and it is the one the revision
    # prompt calls.
    assert GRID.count("await commitEdits(") == 1
    assert "await commitEdits(pendingEdits, whoName, revisionText);" in GRID


def test_the_box_is_not_offered_where_a_write_could_not_land():
    """Read-only views, read-only columns, and the columns that are read out
    of the document rather than stored in it."""
    assert "editable && !readonlyColumns.includes(col) && !NON_WRITABLE_COLUMNS.has(col)" in GRID
    assert re.search(r"NON_WRITABLE_COLUMNS = new Set\(\[\.\.\.META_PREFIX, (.+)\]\)", GRID)
    for column in ('"File Path"', '"Variant"', '"Material Type"'):
        assert column in GRID[GRID.index("NON_WRITABLE_COLUMNS") : GRID.index("NON_WRITABLE_COLUMNS") + 400]


def test_the_box_will_not_act_until_edit_mode_is_on():
    """The grid is a report until Edit is pressed. The box says so rather
    than disappearing, because a control that is missing reads as a feature
    that isn't there."""
    assert "locked: editing" in GRID
    assert "Press Edit, above the grid, to change these values." in GRID
    assert "replace.locked !== null" in MENU, "the field has to be disabled while locked"
    assert "!replace.locked" in MENU, "and the button with it"


def test_the_count_is_shown_before_the_change_is_made():
    """Nothing about a mass change should be a surprise, and a collapsed
    group hides rows without excluding them -- so the number of cells is
    stated up front, on the button as well as under the field."""
    assert "Nothing is written until you save." in MENU
    assert re.search(r"`Change \$\{preview!\.cells\}", MENU)


def test_the_replace_keeps_its_own_work_in_view():
    """Before the save the documents hold the old values and after it they
    hold the new one. A filter that allowed only one of the two would make
    the edited rows vanish at one end or the other."""
    apply_replace = _body(GRID, "function applyReplace(")
    assert "new Set([...values, newValue])" in apply_replace


def test_staging_a_batch_is_one_state_update():
    """`setDrafts` copies the map it is handed. Staging n cells one at a
    time copies a growing map n times, and a replace stages thousands."""
    stage_many = _body(GRID, "function stageMany(")
    assert stage_many.count("setDrafts(") == 1
    assert "for (const { row, column, value } of entries)" in stage_many
    # And the three callers all go through it rather than round it.
    assert GRID.count("setDrafts(") == 3, "expected stageMany, cancelEditing and commitDrafts only"
