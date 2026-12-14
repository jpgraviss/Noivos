-- Fixes a real RLS gap in `partnerships_update_member` (0002_rls.sql),
-- found during a 2026-12 audit sweep of migrations never re-checked
-- against the was_partnership_member()-vs-partnership_is_active() pattern
-- that 0009/0010/0012/0015/0017/0025 each fixed on a different table.
--
-- The policy only checked `was_partnership_member(id)`, with no `with
-- check` (Postgres defaults an UPDATE policy's WITH CHECK to its USING
-- expression when none is given) and no `partnership_is_active(id)` call.
-- That directly violates this same file's own stated invariant, written
-- right above these functions: "a disconnected Partnership's shared data
-- is readable by former members indefinitely, but never mutable by
-- anyone — the workspace is frozen" (0002_rls.sql's own header comment).
-- was_partnership_member() doesn't filter on left_at/partnership status,
-- so a former member of a disconnected partnership still satisfied this
-- policy and could, via any future write path (or a raw query against the
-- noivos_app role), flip `partnerships.status` back to 'active', clear
-- disconnected_at, or toggle wedding_mode_active directly.
--
-- Not reachable through today's UI: the only app code path that updates
-- `partnerships` is /api/partnership/disconnect/route.ts, which already
-- gates via findActiveMembership (an *active*-membership check) before
-- it ever runs the UPDATE. Same posture as the 0009 categories_write fix
-- was justified on, though: the database is supposed to be the actual
-- enforcement boundary here (Database Architecture §1/§11), not just the
-- app layer, so this closes the gap at its source rather than leaving it
-- correct by accident of what the current UI happens to call.
drop policy if exists partnerships_update_member on partnerships;
create policy partnerships_update_member on partnerships for update
  using (was_partnership_member(id) and partnership_is_active(id))
  with check (was_partnership_member(id) and partnership_is_active(id));
