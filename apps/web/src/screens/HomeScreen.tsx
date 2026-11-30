import { useEffect, useState } from "react";
import { View, Pressable } from "react-native";
import { Activity as ActivityIcon, BarChart3, CreditCard, PiggyBank, Receipt, Heart, PieChart, Target, Sparkles, Ellipsis } from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import { Card, Text, Skeleton, useTheme, spacing, palette, getTextColorFor } from "@noivos/ui";
import { budgetSnapshot, goals as mockGoals, activityFeed, upcomingBills, moneyMeeting, currentUser } from "../data/mockData";
import { AvatarStack } from "../components/AvatarStack";
import { StatTile } from "../components/StatTile";
import { TrendChart } from "../components/TrendChart";
import { ScreenGrid, ScreenGridWide } from "../components/ScreenLayout";
import { formatRelativeTime } from "../lib/formatRelativeTime";
import {
  buildInsights,
  type BudgetCategoryFact,
  type GoalProgressFact,
  type RecurringChangeFact,
  type CategorySpendTrendFact,
  type UnusualPurchaseFact,
  type NewRecurringCandidateFact,
} from "../lib/insights";

interface ApiGoal {
  id: string;
  name: string;
  goalType: string;
  targetAmount: number;
  targetDate: string | null;
  contributions: { amount: number }[];
}

interface ApiBudget {
  month: string;
  planned: number;
  spent: number;
  categories: { id: string; name: string; shared: boolean; planned: number; spent: number }[];
}

// Mock 8-week combined-savings trend, ending at the current total across all
// goals — there's no real time-series backend yet (no daily balance
// snapshots wired), so this is shaped to land on today's real total (mock
// or live) rather than an arbitrary number.
function useSavingsTrend(total: number) {
  const weeks = ["7wk ago", "6wk ago", "5wk ago", "4wk ago", "3wk ago", "2wk ago", "Last wk", "This wk"];
  const shape = [0.78, 0.8, 0.83, 0.85, 0.89, 0.93, 0.97, 1];
  return weeks.map((label, i) => ({ label, value: Math.round(total * shape[i]) }));
}

// Local wall-clock greeting, not derived from any wedding-specific or
// backend data, so it has no fallback/mock split like the cards below.
function timeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  if (hour < 21) return "Good evening";
  return "Good night";
}

// Placeholder standing in for a <StatTile> before its underlying fetch has
// resolved — same rough shape (label + hero number), never any actual
// digits, so nothing here can be mistaken for a real (or fake) number.
function StatTileSkeleton({ glass }: { glass?: boolean } = {}) {
  return (
    <Card glass={glass} style={{ gap: spacing.xs }}>
      <Skeleton width="50%" height={11} />
      <Skeleton width="70%" height={26} style={{ marginTop: spacing.xs }} />
    </Card>
  );
}

export interface HomeScreenProps {
  userName?: string;
  // Both supplied by AppShell.tsx (the only real caller — same posture as
  // onSignOut being passed only on the More tab) so the Quick Actions grid
  // below can jump to another real tab instead of duplicating AppShell's
  // own tab-switching state. goalsLabel mirrors AppShell's already-fetched
  // Wedding-Mode-aware label ("Wedding" vs "Goals") rather than
  // re-deriving it here from scratch.
  onNavigate?: (tab: "Budget" | "Goals" | "AI Coach" | "More") => void;
  goalsLabel?: string;
}

interface QuickAction {
  label: string;
  icon: LucideIcon;
  target: "Budget" | "Goals" | "AI Coach" | "More";
}

// userName is the real signed-in person's name (see AppShell/
// AuthenticatedAppShell) — the greeting and avatar chip use it instead of
// the mock persona's name. Goals-derived numbers (Total saved, Wedding
// progress, the trend chart, the wedding card) pull from real /api/goals
// data as of 2026-08-03 — same posture as GoalsScreen itself, and for the
// same reason: those two screens showing different numbers for the same
// underlying goals would be a real, confusing bug once goals are real.
// The avatar chip's second name pulls the real connected partner's name
// from /api/partnership the same way, instead of the mock "Marcus". Upcoming
// Bills pulls from /api/bills (2026-08-05), which reads the same real
// wedding_vendors balances Wedding Mode already wired — not a separate mock
// "bills" concept. The Money Meeting card pulls from /api/money-meeting
// (2026-08-05) once a real Partnership exists — its agenda is derived from
// real Budget/Wedding data via plain rule-based checks (lib/moneyMeeting.ts),
// not an AI call, and "Mark as done" persists to the real money_meetings
// row. Activity pulls from /api/activity (2026-08-05), populated by
// lib/activity.ts's logActivityEvent() calls scattered across the other
// real-data routes — requires migration
// 0005_add_activity_feed_insert_policy.sql to actually persist events; see
// packages/database/README.md. Falls back to the mock goals/partner/bills/
// agenda/activity data independently if a given backend isn't reachable.
// The Budget card pulls from /api/budget (2026-08-08) — the same real
// budget-categories data BudgetScreen.tsx already wired 2026-08-05, just
// consumed here too, so the two screens can't show conflicting numbers for
// the same month the way the pre-fix Goals numbers used to. AI Insights
// (2026-08-08) is real "basic insights" per PRD §13's free tier — plain
// rule-based checks derived from that same Budget data plus real goal
// totals (lib/insights.ts), same posture as Money Meeting's agenda: not an
// AI call, so it doesn't need the AI Coach provider decision. SE-78
// (2026-11-06) added the 4 trend-based examples from PRD §12.11's full
// list, fed by GET /api/insights/trends plus the `candidates` field GET
// /api/recurring-expenses already returned — still rule-based, still no
// AI call. Falls back to
// the mock budget/goals data independently if a given backend isn't
// reachable, same as every other card on this screen.
export function HomeScreen({ userName, onNavigate, goalsLabel }: HomeScreenProps = {}) {
  const { colors } = useTheme();
  const displayName = userName || currentUser.name;

  // Real tabs only (Budget, Goals/Wedding, AI Coach, More) — no "Scan"/"Net
  // Worth"/"Pay"-style tiles for features this app doesn't have. Icons match
  // AppShell.tsx's own bottom-nav icons for the same tab, so this grid reads
  // as a shortcut to those tabs rather than a separate feature set.
  const quickActions: QuickAction[] = [
    { label: "Budget", icon: PieChart, target: "Budget" },
    { label: goalsLabel ?? "Wedding", icon: Target, target: "Goals" },
    { label: "AI Coach", icon: Sparkles, target: "AI Coach" },
    { label: "More", icon: Ellipsis, target: "More" },
  ];

  const [backendAvailable, setBackendAvailable] = useState(false);
  const [apiGoals, setApiGoals] = useState<ApiGoal[]>([]);
  const [apiBudget, setApiBudget] = useState<ApiBudget | null>(null);
  const [recurringChanges, setRecurringChanges] = useState<RecurringChangeFact[]>([]);
  const [newRecurringCandidates, setNewRecurringCandidates] = useState<NewRecurringCandidateFact[]>([]);
  // Each defaults to [] independently — same "degrade quietly, never block
  // the rest of the screen" posture as every other fetch here: a failed
  // GET /api/insights/trends just means these 3 SE-78 fact types stay
  // empty, buildInsights() falls back to whatever else it has.
  const [categoryTrends, setCategoryTrends] = useState<CategorySpendTrendFact[]>([]);
  const [unusualPurchases, setUnusualPurchases] = useState<UnusualPurchaseFact[]>([]);
  const [savingsStreakMonthlyTotals, setSavingsStreakMonthlyTotals] = useState<number[]>([]);
  const [partnerName, setPartnerName] = useState<string | null>(null);
  // Each *Resolved flag below flips true once its own fetch has genuinely
  // settled — succeeded or failed, doesn't matter which — and gates that
  // section's render between a neutral <Skeleton> and real content (see
  // Skeleton.tsx). Added 2026-08-13: this screen's mock fallback data
  // (budgetSnapshot/mockGoals/upcomingBills/etc.) used to render
  // immediately on first paint, before any of these six independent
  // fetches had resolved — for a real, signed-in user with a working
  // backend, that meant a real, visible flash of wrong numbers before the
  // correct ones replaced them a moment later on every load, not a rare
  // edge case (confirmed via production runtime logs: the fetches
  // genuinely succeed, they just aren't instant). Gating on "resolved"
  // rather than reintroducing a single whole-page loading gate keeps each
  // card upgrading independently the moment its own fetch settles, same
  // as the mock-fallback split that already exists here per-section.
  const [goalsResolved, setGoalsResolved] = useState(false);
  const [budgetResolved, setBudgetResolved] = useState(false);
  const [billsResolved, setBillsResolved] = useState(false);
  const [meetingResolved, setMeetingResolved] = useState(false);
  const [activityResolved, setActivityResolved] = useState(false);
  // True once /api/partnership has genuinely answered (connected or not) —
  // distinct from `partnerName` being null, which is also true while still
  // loading *and* when the backend is unreachable. Needed so a genuinely
  // solo real user (PRD §10.3's "Unpartnered... a valid, supported,
  // permanent state") doesn't see a fabricated "& Marcus" avatar chip —
  // found 2026-08-08 by checking PartnershipSettings.tsx's own partner-name
  // fetch, which already correctly distinguishes "connected: false" from
  // "unreachable" (`setPartnerName(data.partnerName ?? null)` on success vs.
  // the mock only in `.catch()`) — this screen's fetch below never made
  // that distinction, so `partnerName || currentUser.partnerName` fell back
  // to the mock name in both cases.
  const [partnershipChecked, setPartnershipChecked] = useState(false);
  // Distinct from partnershipChecked above: that one only flips true on a
  // successful, connected answer, so a genuine fetch *failure* leaves it
  // false forever — indistinguishable from "still loading" by design, so
  // the AvatarStack's *mock-name* fallback logic keeps working when the
  // backend is genuinely unreachable. This flag flips true on failure too,
  // purely to gate the skeleton vs. real-or-mock render decision below.
  const [partnershipResolved, setPartnershipResolved] = useState(false);
  const [apiBills, setApiBills] = useState<{ id: string; name: string; amount: number; due: string }[] | null>(null);
  const [apiMeeting, setApiMeeting] = useState<{
    id: string;
    weekOf: string;
    topics: string[];
    status: string;
  } | null>(null);
  // null = still loading or backend unreachable (falls back to the mock
  // card below, same posture as every other card); only `false` — a real,
  // confirmed "this user has no Partnership" answer — hides the card
  // entirely. Money Meetings are inherently a couple's ritual (money_meetings
  // requires a non-null partnership_id; there's no solo concept at all), so
  // unlike Activity's empty-list state, there's no meaningful "0 meetings"
  // card to show instead — omitting it is the honest move, same as
  // AvatarStack's fix a few entries ago.
  const [meetingHasPartnership, setMeetingHasPartnership] = useState<boolean | null>(null);
  const [completingMeeting, setCompletingMeeting] = useState(false);
  const [apiActivity, setApiActivity] = useState<{ id: string; text: string; time: string }[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/goals")
      .then(async (res) => {
        if (!res.ok) throw new Error("goals fetch failed");
        return res.json() as Promise<{ goals: ApiGoal[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        setBackendAvailable(true);
        setApiGoals(data.goals);
      })
      .catch(() => {
        // No database/Clerk reachable — fall back to the mock goals below.
      })
      .finally(() => {
        if (!cancelled) setGoalsResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/budget")
      .then(async (res) => {
        if (!res.ok) throw new Error("budget fetch failed");
        return res.json() as Promise<ApiBudget>;
      })
      .then((data) => {
        if (cancelled) return;
        setApiBudget(data);
      })
      .catch(() => {
        // No database/Clerk reachable — fall back to the mock budget below.
      })
      .finally(() => {
        if (!cancelled) setBudgetResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // SE-77: GET /api/recurring-expenses reconciles on every load and hands
  // back any amount changes it just detected — fed into buildInsights()
  // below the same way budget/goal facts are, no separate UI surface.
  // Also hands back `candidates` (SE-78's "new subscription detected" —
  // a merchant detectRecurringCandidates() just noticed recurring but
  // isn't yet a confirmed recurring_expenses row), previously fetched
  // here and discarded. Silently stays empty on any failure, same
  // graceful-degradation posture as every other fetch on this screen.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/recurring-expenses")
      .then(async (res) => {
        if (!res.ok) throw new Error("recurring expenses fetch failed");
        return res.json() as Promise<{ amountChanges: RecurringChangeFact[]; candidates: NewRecurringCandidateFact[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        setRecurringChanges(data.amountChanges ?? []);
        setNewRecurringCandidates(data.candidates ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // SE-78: the other 3 trend-based fact types (rising category spend,
  // large/unusual purchase, savings streak) — see lib/trendInsights.ts's
  // header comment for why these didn't need new daily-snapshot infra.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/insights/trends")
      .then(async (res) => {
        if (!res.ok) throw new Error("insight trends fetch failed");
        return res.json() as Promise<{
          categoryTrends: CategorySpendTrendFact[];
          unusualPurchases: UnusualPurchaseFact[];
          savingsStreakMonthlyTotals: number[];
        }>;
      })
      .then((data) => {
        if (cancelled) return;
        setCategoryTrends(data.categoryTrends ?? []);
        setUnusualPurchases(data.unusualPurchases ?? []);
        setSavingsStreakMonthlyTotals(data.savingsStreakMonthlyTotals ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // The avatar chip showed the mock "Marcus" persona even once a real
  // Partnership was connected (PartnershipSettings already pulls the real
  // name from this same endpoint) — same class of stale-mock-data bug as
  // the goals numbers above, so it gets the same fetch-then-fallback fix.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/partnership")
      .then(async (res) => {
        if (!res.ok) throw new Error("partnership fetch failed");
        return res.json() as Promise<{ connected: boolean; partnerName?: string }>;
      })
      .then((data) => {
        if (cancelled) return;
        setPartnershipChecked(true);
        if (data.connected && data.partnerName) {
          setPartnerName(data.partnerName);
        }
      })
      .catch(() => {
        // No database/Clerk reachable — stays unchecked, falls back to the
        // mock partner name/avatar-chip below (partnershipChecked never
        // flips true, so this is indistinguishable from "still loading" —
        // matches every other card's illustrative-mock-when-unreachable
        // posture on this screen).
      })
      .finally(() => {
        if (!cancelled) setPartnershipResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/bills")
      .then(async (res) => {
        if (!res.ok) throw new Error("bills fetch failed");
        return res.json() as Promise<{ bills: { id: string; name: string; amount: number; due: string }[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        setApiBills(data.bills);
      })
      .catch(() => {
        // No database/Clerk reachable — fall back to the mock bills below.
      })
      .finally(() => {
        if (!cancelled) setBillsResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/money-meeting")
      .then(async (res) => {
        if (!res.ok) throw new Error("money-meeting fetch failed");
        return res.json() as Promise<
          { hasPartnership: false } | { hasPartnership: true; id: string; weekOf: string; topics: string[]; status: string }
        >;
      })
      .then((data) => {
        if (cancelled) return;
        // hasPartnership: false is a real, confirmed answer — used to
        // `return` here without recording that anywhere, which meant a
        // genuinely solo real user got the exact same "unreachable" mock
        // fallback as someone whose fetch had actually failed (found
        // 2026-08-08, same bug already fixed for Activity above).
        setMeetingHasPartnership(data.hasPartnership);
        if (data.hasPartnership) {
          setApiMeeting({ id: data.id, weekOf: data.weekOf, topics: data.topics, status: data.status });
        }
      })
      .catch(() => {
        // No database/Clerk reachable — stays null, falls back to the mock below.
      })
      .finally(() => {
        if (!cancelled) setMeetingResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/activity")
      .then(async (res) => {
        if (!res.ok) throw new Error("activity fetch failed");
        return res.json() as Promise<{ hasPartnership: boolean; events: { id: string; text: string; time: string }[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        // hasPartnership: false is a real, confirmed answer (PRD §10.3's
        // "Unpartnered... a valid, supported, permanent state"), not a
        // sign the backend is unreachable — this used to `return` here
        // without setting apiActivity at all, which left it `null` forever
        // and fell through to the mock `activityFeed` below for a
        // genuinely solo real user (found 2026-08-08, same bug as
        // AppShell.tsx's bell dropdown fixed in the same commit), showing
        // fabricated events about a partner who doesn't exist. The render
        // below already has a real "No activity yet" empty state for
        // exactly this — just needed to actually reach it with `[]`
        // instead of falling through to the mock.
        setApiActivity(data.hasPartnership ? data.events : []);
      })
      .catch(() => {
        // No database/Clerk reachable — fall back to the mock below.
      })
      .finally(() => {
        if (!cancelled) setActivityResolved(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCompleteMeeting() {
    if (!apiMeeting) return;
    setCompletingMeeting(true);
    try {
      const res = await fetch("/api/money-meeting/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: apiMeeting.id }),
      });
      if (res.ok) {
        setApiMeeting((prev) => (prev ? { ...prev, status: "completed" } : prev));
      }
    } catch {
      // Best-effort — the button just won't visually update.
    } finally {
      setCompletingMeeting(false);
    }
  }

  const savingsTotal = backendAvailable
    ? apiGoals.reduce((sum, g) => sum + g.contributions.reduce((s, c) => s + c.amount, 0), 0)
    : mockGoals.reduce((sum, g) => sum + g.contributors.reduce((s, c) => s + c.amount, 0), 0);

  const weddingGoal = backendAvailable
    ? apiGoals.find((g) => g.goalType === "wedding")
    : mockGoals.find((g) => g.type === "wedding");
  const weddingTotal = backendAvailable
    ? (weddingGoal as ApiGoal | undefined)?.contributions.reduce((s, c) => s + c.amount, 0) ?? 0
    : (weddingGoal as (typeof mockGoals)[number] | undefined)?.contributors.reduce((s, c) => s + c.amount, 0) ?? 0;
  const weddingTarget = backendAvailable
    ? (weddingGoal as ApiGoal | undefined)?.targetAmount
    : (weddingGoal as (typeof mockGoals)[number] | undefined)?.target;
  const weddingPercent = weddingTarget ? Math.round((weddingTotal / weddingTarget) * 100) : null;

  // Independent fallback (apiBudget ?? budgetSnapshot), not gated on the
  // shared `backendAvailable` flag — same convention as apiBills/apiMeeting/
  // apiActivity below, each degrading to its own mock on its own fetch
  // failure rather than all-or-nothing with the Goals fetch specifically.
  const budget = apiBudget ?? budgetSnapshot;
  const overBudget = budget.spent > budget.planned * 0.9;

  const goalFacts: GoalProgressFact[] = backendAvailable
    ? apiGoals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: g.targetAmount,
        totalContributed: g.contributions.reduce((s, c) => s + c.amount, 0),
      }))
    : mockGoals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: g.target,
        totalContributed: g.contributors.reduce((s, c) => s + c.amount, 0),
      }));
  const categoryFacts: BudgetCategoryFact[] = apiBudget
    ? apiBudget.categories.map((c) => ({ id: c.id, name: c.name, planned: c.planned, spent: c.spent }))
    : budgetSnapshot.categories.map((c) => ({ id: c.name, name: c.name, planned: c.planned, spent: c.spent }));
  const computedInsights = buildInsights(
    categoryFacts,
    goalFacts,
    recurringChanges,
    categoryTrends,
    unusualPurchases,
    newRecurringCandidates,
    savingsStreakMonthlyTotals
  );

  const trend = useSavingsTrend(savingsTotal);

  return (
    <ScreenGrid>
      <ScreenGridWide>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: spacing.md,
          }}
        >
          <View>
            <Text variant="caption" secondary>
              {timeOfDayGreeting()}
            </Text>
            <Text variant="display">Hey, {displayName}</Text>
          </View>
          {/* Skeleton until the fetch genuinely settles (partnershipResolved) —
              was showing the mock "& Marcus" chip immediately on every load
              before that (found 2026-08-13). Once resolved: hidden only if
              we're genuinely certain there's no partner; if the backend
              turned out to be unreachable, still shows the couple-chip
              (with the mock name as a last resort) rather than flicker in
              and out — see partnershipChecked above. */}
          {!partnershipResolved ? (
            <Skeleton width={120} height={32} radiusSize={16} />
          ) : (
            (!partnershipChecked || partnerName) && (
              <AvatarStack names={[displayName, partnerName || currentUser.partnerName]} />
            )
          )}
        </View>
      </ScreenGridWide>

      {!budgetResolved ? (
        <ScreenGridWide>
          <Card glass>
            <Skeleton width="55%" height={11} />
            <Skeleton width="45%" height={34} style={{ marginTop: spacing.sm }} />
            <Skeleton height={10} radiusSize={999} style={{ marginTop: spacing.md }} />
          </Card>
        </ScreenGridWide>
      ) : (
        <ScreenGridWide>
          <Card glass>
            <Text variant="caption" secondary style={{ letterSpacing: 1, textTransform: "uppercase" }}>
              Left to spend this month
            </Text>
            <Text variant="display" style={{ marginTop: spacing.xs }}>
              ${Math.max(budget.planned - budget.spent, 0).toLocaleString()}
            </Text>
            <View style={{ height: 10, borderRadius: 999, backgroundColor: colors.border, marginTop: spacing.md, overflow: "hidden" }}>
              <View
                style={{
                  height: "100%",
                  width: `${budget.planned > 0 ? Math.min((budget.spent / budget.planned) * 100, 100) : 0}%`,
                  backgroundColor: overBudget ? palette.sourPunch : palette.sourLime,
                }}
              />
            </View>
            <Text variant="bodySmall" secondary style={{ marginTop: spacing.xs }}>
              ${budget.spent.toLocaleString()} of ${budget.planned.toLocaleString()} spent
            </Text>
          </Card>
        </ScreenGridWide>
      )}

      {/* No deltaLabel/deltaDirection here (unlike the tiles below) — there's
          no real historical savings data to compute one from yet (no daily
          balance snapshots wired; account_balance_snapshots has zero
          current app usage per 0007's audit). This used to hardcode
          "4.2% this month" unconditionally for every user regardless of
          their real trend (found 2026-08-08, same "specific fabricated
          fact" issue as the partner-name bugs fixed earlier, just a number
          instead of a name). The sparkline itself still rides on
          useSavingsTrend's synthetic shape (see that function's own
          comment) — a lower-severity, already-disclosed, purely decorative
          fabrication (no axis, no hover, no stated numeric claim) rather
          than a specific false fact, and genuinely fixing it needs new
          infrastructure this pass doesn't add, so it's left as-is and
          flagged rather than half-fixed. */}
      {!goalsResolved ? (
        <StatTileSkeleton glass />
      ) : (
        <StatTile
          label="Total saved"
          value={`$${savingsTotal.toLocaleString()}`}
          sparkline={trend.map((t) => t.value)}
          icon={PiggyBank}
          iconColor={palette.electricBlue}
          glass
        />
      )}
      {!budgetResolved ? (
        <StatTileSkeleton glass />
      ) : (
        <StatTile
          label="Spent this month"
          value={`$${budget.spent.toLocaleString()}`}
          deltaLabel={`of $${budget.planned.toLocaleString()} planned`}
          deltaDirection={overBudget ? "up" : "down"}
          deltaIsGood={!overBudget}
          icon={Receipt}
          iconColor={palette.citrus}
          glass
        />
      )}
      {!goalsResolved ? (
        <StatTileSkeleton glass />
      ) : (
        weddingGoal &&
        weddingPercent !== null && (
          <StatTile
            label="Wedding progress"
            value={`${weddingPercent}%`}
            deltaLabel={`$${weddingTotal.toLocaleString()} of $${weddingTarget?.toLocaleString()}`}
            icon={Heart}
            iconColor={palette.sourPunch}
            glass
          />
        )
      )}

      <ScreenGridWide>
        <Card>
          <Text variant="h3" style={{ marginBottom: spacing.sm }}>
            Quick Actions
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            {quickActions.map((action) => (
              <Pressable
                key={action.target}
                role="button"
                aria-label={action.label}
                onPress={() => onNavigate?.(action.target)}
                style={{ flexGrow: 1, flexBasis: 72, alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xs }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: palette.electricBlue,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <action.icon size={20} color={getTextColorFor(palette.electricBlue)} />
                </View>
                <Text variant="bodySmall" style={{ textAlign: "center" }}>
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </Card>
      </ScreenGridWide>

      {/* Money Meeting ritual card — a distinct treatment, UX Blueprint §3.3.
          Real as of 2026-08-05 once a Partnership exists: the agenda is
          derived from real Budget/Wedding data (see lib/moneyMeeting.ts),
          not an AI call. Falls back to the mock agenda while loading/
          unreachable; omitted entirely once a real fetch confirms this
          user genuinely has no Partnership (meetingHasPartnership === false)
          — Money Meetings can't exist without one, so there's no honest
          "empty" version of this card to show instead. */}
      {!meetingResolved ? (
        <ScreenGridWide>
          <Card glow={palette.grape}>
            <Skeleton width={140} height={11} />
            <Skeleton width="55%" height={20} style={{ marginTop: spacing.sm }} />
            <View style={{ marginTop: spacing.sm, gap: 6 }}>
              <Skeleton width="90%" height={13} />
              <Skeleton width="75%" height={13} />
            </View>
          </Card>
        </ScreenGridWide>
      ) : (
        meetingHasPartnership !== false && (
          <ScreenGridWide>
            <Card glow={palette.grape}>
              {/* Was color={palette.grape} directly (found 2026-08-13):
                  colored text sitting on the card's own neutral surface
                  (glow only tints the border/shadow — see Card.tsx) fails
                  WCAG AA in both themes (~3.91:1 dark, ~4.29:1 light,
                  both below the 4.5:1 minimum for this 11px caption). The
                  card's glow border already carries the grape identity;
                  secondary reuses the theme's already-verified-safe
                  muted-text token instead of inventing a new grape shade. */}
              <Text variant="caption" secondary>
                WEEK OF {(apiMeeting?.weekOf ?? moneyMeeting.weekOf).toUpperCase()}
              </Text>
              <Text variant="h3" style={{ marginTop: spacing.xs }}>
                {apiMeeting?.status === "completed" ? "Money Meeting complete" : "Your Money Meeting is ready"}
              </Text>
              <View style={{ marginTop: spacing.sm, gap: 4 }}>
                {(apiMeeting?.topics ?? moneyMeeting.topics).map((t, i) => (
                  <Text key={i} variant="bodySmall" secondary>
                    • {t}
                  </Text>
                ))}
              </View>
              {apiMeeting && apiMeeting.status !== "completed" && (
                <Pressable
                  onPress={handleCompleteMeeting}
                  disabled={completingMeeting}
                  role="button"
                  style={{
                    alignSelf: "flex-start",
                    marginTop: spacing.sm,
                    paddingVertical: 8,
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    backgroundColor: palette.grape,
                  }}
                >
                  <Text variant="bodySmall" color={getTextColorFor(palette.grape)} style={{ fontWeight: "600" }}>
                    {completingMeeting ? "Saving…" : "Mark as done"}
                  </Text>
                </Pressable>
              )}
            </Card>
          </ScreenGridWide>
        )
      )}

      <ScreenGridWide>
        <Card>
          <Text variant="h3" style={{ marginBottom: spacing.sm }}>
            Combined savings
          </Text>
          {!goalsResolved ? <Skeleton height={160} radiusSize={8} /> : <TrendChart points={trend} />}
        </Card>
      </ScreenGridWide>

      {!budgetResolved ? (
        <Card>
          <Skeleton width="40%" height={18} />
          <Skeleton height={10} radiusSize={999} style={{ marginTop: spacing.sm }} />
        </Card>
      ) : (
        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }}>
            <Text variant="h3">{budget.month} Budget</Text>
            <Text variant="bodySmall" secondary>
              ${budget.spent.toLocaleString()} of ${budget.planned.toLocaleString()}
            </Text>
          </View>
          <View style={{ height: 10, borderRadius: 999, backgroundColor: colors.border, marginTop: spacing.sm, overflow: "hidden" }}>
            <View
              style={{
                height: "100%",
                // Guards the same divide-by-zero StackedProgressBarMath.ts's
                // computeSegmentWidths() already guards against (2026-08-06) —
                // planned is always positive today (DEFAULT_CATEGORIES' own
                // test asserts it), but nothing stops a future all-zero-
                // planned budget from reaching this line, and Infinity%/NaN%
                // is an invalid width value either way.
                width: `${budget.planned > 0 ? Math.min((budget.spent / budget.planned) * 100, 100) : 0}%`,
                backgroundColor: palette.sourLime,
              }}
            />
          </View>
        </Card>
      )}

      {!goalsResolved ? (
        <Card glow={palette.sourLime}>
          <Skeleton width="45%" height={18} />
          <Skeleton width="65%" height={13} style={{ marginTop: 6 }} />
        </Card>
      ) : (
        weddingGoal &&
        weddingPercent !== null && (
          <Card glow={palette.sourLime}>
            <Text variant="h3">{weddingGoal.name}</Text>
            <Text variant="bodySmall" secondary style={{ marginTop: 2 }}>
              ${weddingTotal.toLocaleString()} of ${weddingTarget?.toLocaleString()} · {weddingPercent}%
            </Text>
          </Card>
        )
      )}

      <Card glass>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm }}>
          <BarChart3 size={16} color={palette.citrus} aria-hidden={true} />
          <Text variant="h3">AI Insights</Text>
        </View>
        {!budgetResolved || !goalsResolved ? (
          <View style={{ gap: spacing.sm }}>
            <Skeleton width="95%" height={14} />
            <Skeleton width="80%" height={14} />
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {computedInsights.map((i) => (
              <Text key={i.id} variant="body" secondary>
                {i.text}
              </Text>
            ))}
          </View>
        )}
      </Card>

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm }}>
          <CreditCard size={16} color={colors.textSecondary} aria-hidden={true} />
          <Text variant="h3">Upcoming Bills</Text>
        </View>
        {!billsResolved ? (
          <View style={{ gap: spacing.xs }}>
            <Skeleton width="100%" height={16} />
            <Skeleton width="85%" height={16} />
          </View>
        ) : (
          <>
            {(apiBills ?? upcomingBills).length === 0 && (
              <Text variant="bodySmall" secondary>
                No upcoming bills.
              </Text>
            )}
            {(apiBills ?? upcomingBills).map((b) => (
              <View key={b.id} style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 4 }}>
                <Text variant="body">{b.name}</Text>
                <Text variant="body" secondary>
                  ${b.amount.toLocaleString()} · {b.due}
                </Text>
              </View>
            ))}
          </>
        )}
      </Card>

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm }}>
          <ActivityIcon size={16} color={colors.textSecondary} aria-hidden={true} />
          <Text variant="h3">Activity</Text>
        </View>
        {!activityResolved ? (
          <View style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}>
              <Skeleton width={22} height={22} radiusSize={999} />
              <Skeleton width="70%" height={14} />
            </View>
            <View style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center" }}>
              <Skeleton width={22} height={22} radiusSize={999} />
              <Skeleton width="55%" height={14} />
            </View>
          </View>
        ) : (
          <>
            {apiActivity && apiActivity.length === 0 && (
              <Text variant="bodySmall" secondary>
                No activity yet — updates will show up here as you and your partner use Noivos.
              </Text>
            )}
            {(apiActivity ?? activityFeed).map((a) => (
              <View key={a.id} style={{ flexDirection: "row", gap: spacing.sm, marginBottom: spacing.xs, alignItems: "flex-start" }}>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 999,
                    backgroundColor: palette.electricBlue,
                    alignItems: "center",
                    justifyContent: "center",
                    marginTop: 2,
                  }}
                >
                  <Text variant="caption" style={{ color: getTextColorFor(palette.electricBlue), fontWeight: "700" }}>
                    {a.text.slice(0, 1)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="body">{a.text}</Text>
                  <Text variant="caption" secondary>
                    {apiActivity ? formatRelativeTime(a.time) : a.time}
                  </Text>
                </View>
              </View>
            ))}
          </>
        )}
      </Card>
    </ScreenGrid>
  );
}
