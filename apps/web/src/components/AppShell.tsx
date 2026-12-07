"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import { Bell, Target, House, LogOut, Search, Settings, Sparkles, PieChart, Ellipsis, ChevronLeft, ChevronRight } from "lucide-react-native";
import { Card, ThemeProvider, useTheme, palette, getTextColorFor, spacing, darkGradientStops } from "@noivos/ui";
import { HomeScreen } from "../screens/HomeScreen";
import { BudgetScreen } from "../screens/BudgetScreen";
import { GoalsScreen } from "../screens/GoalsScreen";
import { AICoachScreen } from "../screens/AICoachScreen";
import { MoreScreen } from "../screens/MoreScreen";
import { weddingDetails, currentUser, activityFeed as mockActivityFeed } from "../data/mockData";
import { formatRelativeTime } from "../lib/formatRelativeTime";

interface ActivityEvent {
  id: string;
  text: string;
  time: string; // ISO timestamp for real events; already a display string ("2h ago") for the mock fallback
}

interface NotificationItem {
  id: string;
  description: string;
  readAt: string | null;
  createdAt: string;
}

const TABS = ["Home", "Budget", "Goals", "AI Coach", "More"] as const;
type Tab = (typeof TABS)[number];

// Matches the founder's original brand moodboard's iconography (Home/Goals/
// Budget/AI Coach/More), per the 2026-08-02 decision that primary nav stays
// bespoke to the moodboard rather than generic Lucide defaults — never
// actually applied until now (2026-08-05).
const ICONS: Record<Tab, ComponentType<{ size?: number; color?: string }>> = {
  Home: House,
  Budget: PieChart,
  Goals: Target,
  "AI Coach": Sparkles,
  More: Ellipsis,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const SCREENS: Record<Tab, ComponentType<any>> = {
  Home: HomeScreen,
  Budget: BudgetScreen,
  Goals: GoalsScreen,
  "AI Coach": AICoachScreen,
  More: MoreScreen,
};

function Shell({ onSignOut, userName }: { onSignOut?: (options?: { redirectUrl?: string }) => void; userName?: string }) {
  const [tab, setTab] = useState<Tab>("Home");
  const { colors, mode, setMode } = useTheme();

  // Collapsible sidebar (2026-11, founder-approved via mockup) — a
  // per-device convenience, not app state, so it's localStorage-only
  // rather than a new profile column/API route. Starts expanded (the
  // safe default) and only flips if a prior choice is actually found.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useEffect(() => {
    // Deferred a tick (not read synchronously in the effect body) so this
    // can't produce a server/client hydration mismatch — SSR and the
    // client's first paint both start expanded, then this corrects it
    // right after mount if a prior collapsed choice is found.
    queueMicrotask(() => {
      try {
        if (window.localStorage.getItem("noivos-sidebar-collapsed") === "true") {
          setSidebarCollapsed(true);
        }
      } catch {
        // Private window/blocked storage — stays expanded.
      }
    });
  }, []);

  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("noivos-sidebar-collapsed", String(next));
      } catch {
        // Best-effort persistence only.
      }
      return next;
    });
  }

  // Cmd/Ctrl+B toggle, matching the reference this treatment was approved
  // from — skipped while typing so it can't hijack a text field.
  useEffect(() => {
    function handleKeydown(e: KeyboardEvent) {
      if (e.key.toLowerCase() !== "b" || !(e.metaKey || e.ctrlKey)) return;
      const target = e.target as HTMLElement | null;
      const isTyping = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (isTyping) return;
      e.preventDefault();
      toggleSidebar();
    }
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, []);

  // The bell dropdown has two sections: real, read-tracked Notifications
  // (PRD §12.14, SE-75 — notifications has existed since 0001_init.sql
  // with no read/unread tracking surfaced anywhere until now) on top, and
  // the Recent-activity feed (reuses /api/activity, wired 2026-08-05)
  // below it, kept exactly as it was — a different feature (a shared
  // partnership-visible log vs. a personal unread-tracked alert), not
  // merged into one list.
  const [showActivity, setShowActivity] = useState(false);
  const [activityEvents, setActivityEvents] = useState<ActivityEvent[] | null>(null);
  const [activityIsReal, setActivityIsReal] = useState(false);
  const activityFetched = useRef(false);

  const [notifications, setNotifications] = useState<NotificationItem[] | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  // Fetched eagerly on mount, not lazily like Activity — the unread badge
  // on the bell icon itself needs a real count before the dropdown is
  // ever opened, not just once someone clicks it.
  function loadNotifications() {
    fetch("/api/notifications")
      .then(async (res) => {
        if (!res.ok) throw new Error("notifications fetch failed");
        return res.json() as Promise<{ notifications: NotificationItem[]; unreadCount: number }>;
      })
      .then((data) => {
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount);
      })
      .catch(() => {
        // No database/Clerk reachable — stays empty rather than showing a
        // fabricated badge count.
      });
  }
  useEffect(() => {
    loadNotifications();
  }, []);

  async function handleMarkRead(id: string) {
    setNotifications((prev) => (prev ? prev.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)) : prev));
    setUnreadCount((prev) => Math.max(0, prev - 1));
    try {
      await fetch(`/api/notifications/${id}/read`, { method: "POST" });
    } catch {
      // Soft failure — the row already reads as read locally; next reload
      // will reconcile with whatever the server actually has.
    }
  }

  async function handleMarkAllRead() {
    setNotifications((prev) => (prev ? prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) : prev));
    setUnreadCount(0);
    try {
      await fetch("/api/notifications/read-all", { method: "POST" });
    } catch {
      // Same soft-failure posture as handleMarkRead.
    }
  }

  function toggleActivity() {
    setShowActivity((prev) => !prev);
    loadNotifications(); // refresh on every open, cheap enough and keeps the badge/list honest
    if (!activityFetched.current) {
      activityFetched.current = true;
      fetch("/api/activity")
        .then(async (res) => {
          if (!res.ok) throw new Error("activity fetch failed");
          return res.json() as Promise<{ hasPartnership: boolean; events: ActivityEvent[] }>;
        })
        .then((data) => {
          setActivityIsReal(true);
          // hasPartnership: false is a real, confirmed answer (PRD §10.3's
          // "Unpartnered... a valid, supported, permanent state"), not a
          // sign the backend is unreachable — was falling back to
          // mockActivityFeed here too (found 2026-08-08, same bug as
          // HomeScreen.tsx's Activity card fixed in the same commit),
          // showing a genuinely solo real user fabricated events about a
          // partner who doesn't exist. The dropdown already has a real
          // "No activity yet." empty state a few lines down for exactly
          // this — just needed to actually reach it instead of the mock.
          setActivityEvents(data.hasPartnership ? data.events : []);
        })
        .catch(() => {
          setActivityEvents(mockActivityFeed);
        });
    }
  }

  // Sync the theme to whatever's actually saved in the database (if
  // reachable) once on mount — ThemeProvider always starts at its 'dark'
  // default, so this is what makes a saved 'light' preference survive a
  // reload instead of silently reverting every time.
  useEffect(() => {
    fetch("/api/profile")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { appearanceMode?: string } | null) => {
        if (data?.appearanceMode === "dark" || data?.appearanceMode === "light") {
          setMode(data.appearanceMode);
        }
      })
      .catch(() => {
        // No database/Clerk reachable — stay on ThemeProvider's default.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Same relabel rule as apps/mobile's RootNavigator (UX/UI Blueprint §3.2)
  // — but was permanently wrong for every real user before this fix
  // (2026-08-08): `weddingDetails.active` is a static mock flag hardcoded
  // `true`, so this tab said "Wedding" regardless of whether the signed-in
  // user's real Partnership had actually started Wedding Mode. Fetches the
  // same /api/wedding GoalsScreen.tsx already calls — matches this app's
  // established "each component fetches its own data independently, falls
  // back to mock independently" convention (same posture as the /api/profile
  // fetch just above) rather than lifting state or prop-drilling from
  // GoalsScreen. Defaults to the safe "Goals" label while loading, not the
  // mock's `true` — a brief flash of "Goals" for a real Wedding-Mode user
  // costs far less than permanently mislabeling the tab for everyone who's
  // never started it, which is the bug this fixes. Falls back to the mock's
  // own `.active` flag only on genuine fetch failure, so the tab label and
  // the screen it leads to (GoalsScreen.tsx's own identical fallback,
  // fixed in the same commit) can't contradict each other in dev/preview
  // mode with no backend reachable at all.
  const [weddingActive, setWeddingActive] = useState(false);
  useEffect(() => {
    fetch("/api/wedding")
      .then((res) => {
        if (!res.ok) throw new Error("wedding fetch failed");
        return res.json() as Promise<{ hasPartnership: boolean; weddingDetails: unknown }>;
      })
      .then((data) => {
        setWeddingActive(Boolean(data.hasPartnership && data.weddingDetails));
      })
      .catch(() => {
        setWeddingActive(weddingDetails.active);
      });
  }, []);

  // Real signed-in name when Clerk is configured (see AuthenticatedAppShell);
  // falls back to the mock persona otherwise, same as everywhere else in
  // this dev-mode app.
  const displayName = userName || currentUser.name;
  const goalsLabel = weddingActive ? "Wedding" : "Goals";
  const ActiveScreen = SCREENS[tab];
  const pageTitle = tab === "Goals" ? goalsLabel : tab;

  // Same subtle top-to-bottom vignette as apps/mobile's GradientBackground.tsx,
  // built from the same darkGradientStops — background-attachment: fixed
  // pins it to the viewport rather than letting it scroll with .noivos-page-inner's
  // content, matching mobile's ScreenContainer (the gradient sits behind the
  // ScrollView, not inside its scrolling content). Dark mode only; light
  // mode keeps the flat colors.background it always had.
  const shellBackground =
    mode === "dark"
      ? {
          backgroundColor: colors.background,
          backgroundImage: `linear-gradient(180deg, ${darkGradientStops.map((s) => `${s.color} ${s.offset * 100}%`).join(", ")})`,
          backgroundAttachment: "fixed" as const,
        }
      : { backgroundColor: colors.background };

  return (
    <div style={{ minHeight: "100vh", ...shellBackground }}>
      <aside
        className={`noivos-sidebar${sidebarCollapsed ? " noivos-sidebar--collapsed" : ""}`}
        style={{
          flexDirection: "column",
          justifyContent: "space-between",
          // Glass material, dark mode only — a frosted surface over a flat
          // light background reads as muddy gray, not "glass," so light
          // mode keeps the original solid colors.surface. The fixed-
          // position sidebar sits on top of the same full-bleed
          // darkGradientStops background as the rest of the shell, so
          // backdrop-filter has real color variation behind it to blur.
          //
          // "Liquid glass" pass (2026-12) — same recipe as packages/ui's
          // Card.tsx isGlass branch (see its comment for the reasoning):
          // a second backgroundImage layer for a top-left specular
          // highlight, an inset top-edge glint instead of a flat border
          // alone, and deeper blur/saturate for more apparent depth.
          backgroundColor: mode === "dark" ? "rgba(245, 243, 240, 0.06)" : colors.surface,
          backgroundImage:
            mode === "dark"
              ? "radial-gradient(130% 90% at 10% -5%, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0) 40%), linear-gradient(165deg, rgba(255,255,255,0.1) 0%, rgba(255,255,255,0) 45%)"
              : undefined,
          boxShadow: mode === "dark" ? "inset -1px 0 0 rgba(255,255,255,0.08), inset 0 1px 0 rgba(255,255,255,0.3), 8px 0 30px rgba(0,0,0,0.3)" : undefined,
          backdropFilter: mode === "dark" ? "blur(36px) saturate(180%)" : undefined,
          WebkitBackdropFilter: mode === "dark" ? "blur(36px) saturate(180%)" : undefined,
          borderRight: `1px solid ${mode === "dark" ? "rgba(245, 243, 240, 0.16)" : colors.border}`,
          padding: "24px 16px",
        }}
      >
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: sidebarCollapsed ? "center" : "space-between",
              padding: "0 4px",
              marginBottom: 28,
            }}
          >
            {!sidebarCollapsed && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 999,
                    background: `linear-gradient(135deg, ${palette.sourLime}, ${palette.electricBlue})`,
                    flexShrink: 0,
                  }}
                />
                <span style={{ fontFamily: "var(--font-serif)", fontWeight: 600, fontSize: 20, color: colors.textPrimary, letterSpacing: 0.2 }}>
                  Noivos
                </span>
              </div>
            )}
            <button
              onClick={toggleSidebar}
              className="noivos-icon-btn"
              style={{ width: 30, height: 30, border: "none", flexShrink: 0 }}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar (⌘B)`}
            >
              {sidebarCollapsed ? (
                <ChevronRight size={16} color={colors.textSecondary} aria-hidden={true} />
              ) : (
                <ChevronLeft size={16} color={colors.textSecondary} aria-hidden={true} />
              )}
            </button>
          </div>

          <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            {TABS.map((t) => {
              const label = t === "Goals" ? goalsLabel : t;
              const active = tab === t;
              const IconCmp = ICONS[t];
              return (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className="noivos-sidebar-item"
                  aria-label={label}
                  title={sidebarCollapsed ? label : undefined}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: sidebarCollapsed ? "center" : "flex-start",
                    gap: sidebarCollapsed ? 0 : 12,
                    padding: sidebarCollapsed ? "10px" : "10px 12px",
                    borderRadius: sidebarCollapsed ? 999 : 10,
                    border: "none",
                    // A solid sourLime pill (founder-approved via mockup,
                    // 2026-11) rather than the previous translucent tint —
                    // text/icon routed through getTextColorFor like any
                    // other sourLime background (Button's primary variant,
                    // badge dots), so this stays accessible in both modes
                    // without reintroducing the raw-foreground contrast bug
                    // the colors.success token exists to avoid.
                    background: active ? palette.sourLime : "transparent",
                    boxShadow: active ? "0 6px 18px rgba(184, 240, 0, 0.28)" : "none",
                    color: active ? getTextColorFor(palette.sourLime) : colors.textSecondary,
                    cursor: "pointer",
                    font: "inherit",
                    textAlign: "left",
                  }}
                >
                  <IconCmp size={18} color={active ? getTextColorFor(palette.sourLime) : colors.textSecondary} aria-hidden={true} />
                  {!sidebarCollapsed && (
                    <span style={{ fontFamily: "var(--font-inter)", fontSize: 14, fontWeight: 600 }}>{label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: sidebarCollapsed ? "column" : "row",
            alignItems: "center",
            justifyContent: sidebarCollapsed ? "center" : "space-between",
            gap: sidebarCollapsed ? 8 : 0,
            padding: sidebarCollapsed ? "10px 6px" : "10px 12px",
            borderRadius: 12,
            border: `1px solid ${colors.border}`,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 999,
                backgroundColor: palette.sourLime,
                color: getTextColorFor(palette.sourLime),
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "var(--font-inter)",
                fontWeight: 700,
                fontSize: 12,
                flexShrink: 0,
              }}
            >
              {displayName.slice(0, 1)}
            </span>
            {!sidebarCollapsed && (
              <span
                style={{
                  fontFamily: "var(--font-inter)",
                  fontSize: 13,
                  color: colors.textPrimary,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {displayName}
              </span>
            )}
          </div>
          {onSignOut && (
            <button
              onClick={() => onSignOut()}
              className="noivos-icon-btn"
              style={{ width: 30, height: 30, border: "none" }}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut size={16} color={colors.textSecondary} aria-hidden={true} />
            </button>
          )}
        </div>
      </aside>

      <div className={`noivos-content${sidebarCollapsed ? " noivos-content--sidebar-collapsed" : ""}`}>
        <header
          className="noivos-topbar"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            padding: "20px 40px",
            borderBottom: `1px solid ${colors.border}`,
          }}
        >
          <span style={{ fontFamily: "var(--font-serif)", fontWeight: 600, fontSize: 24, color: colors.textPrimary }}>{pageTitle}</span>
          <div style={{ display: "flex", gap: 8, position: "relative" }}>
            {/* Not yet wired to anything — there's no cross-screen search
                index to query yet. Left visible rather than removed so the
                affordance isn't silently missing, but it's a known,
                deliberately-deferred gap, not a hidden dead end. */}
            <button className="noivos-icon-btn" aria-label="Search" title="Search — coming soon">
              <Search size={16} color={colors.textSecondary} aria-hidden={true} />
            </button>
            <button
              className="noivos-icon-btn"
              aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
              aria-expanded={showActivity}
              title="Notifications"
              onClick={toggleActivity}
              style={{ position: "relative" }}
            >
              <Bell size={16} color={colors.textSecondary} aria-hidden={true} />
              {unreadCount > 0 && (
                <span
                  aria-hidden={true}
                  style={{
                    position: "absolute",
                    top: 2,
                    right: 2,
                    minWidth: 14,
                    height: 14,
                    borderRadius: 999,
                    backgroundColor: palette.sourPunch,
                    color: getTextColorFor(palette.sourPunch),
                    fontFamily: "var(--font-inter)",
                    fontSize: 9,
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "0 3px",
                  }}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
            <button className="noivos-icon-btn" aria-label="Settings" title="Settings" onClick={() => setTab("More")}>
              <Settings size={16} color={colors.textSecondary} aria-hidden={true} />
            </button>

            {showActivity && (
              <div style={{ position: "absolute", top: 44, right: 0, width: 320, zIndex: 20 }}>
                <Card style={{ padding: spacing.md }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: spacing.sm }}>
                    <span style={{ fontFamily: "var(--font-inter)", fontSize: 13, fontWeight: 600, color: colors.textPrimary }}>
                      Notifications
                    </span>
                    <div style={{ display: "flex", gap: spacing.sm, alignItems: "center" }}>
                      {unreadCount > 0 && (
                        <button
                          onClick={handleMarkAllRead}
                          style={{ background: "none", border: "none", color: colors.textSecondary, cursor: "pointer", fontFamily: "var(--font-inter)", fontSize: 11 }}
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        onClick={() => setShowActivity(false)}
                        aria-label="Close"
                        style={{ background: "none", border: "none", color: colors.textSecondary, cursor: "pointer", fontSize: 16, lineHeight: 1 }}
                      >
                        &times;
                      </button>
                    </div>
                  </div>
                  {notifications === null && (
                    <span style={{ fontFamily: "var(--font-inter)", fontSize: 13, color: colors.textSecondary }}>Loading…</span>
                  )}
                  {notifications?.length === 0 && (
                    <span style={{ fontFamily: "var(--font-inter)", fontSize: 13, color: colors.textSecondary, marginBottom: spacing.sm }}>
                      No notifications yet.
                    </span>
                  )}
                  {notifications?.slice(0, 5).map((n) => (
                    // A Pressable-style <button>, not a plain <div> — this
                    // row is a real action (mark as read on tap/click), so
                    // it needs to be reachable by keyboard the same way
                    // every other real action in this app is.
                    <button
                      key={n.id}
                      onClick={() => handleMarkRead(n.id)}
                      style={{
                        display: "block",
                        width: "100%",
                        textAlign: "left",
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        padding: 0,
                        marginBottom: spacing.sm,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                        {!n.readAt && (
                          <span
                            aria-hidden={true}
                            style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: palette.sourLime, marginTop: 5, flexShrink: 0 }}
                          />
                        )}
                        <div>
                          <div style={{ fontFamily: "var(--font-inter)", fontSize: 13, color: n.readAt ? colors.textSecondary : colors.textPrimary }}>
                            {n.description}
                          </div>
                          <div style={{ fontFamily: "var(--font-inter)", fontSize: 11, color: colors.textSecondary }}>
                            {formatRelativeTime(n.createdAt)}
                          </div>
                        </div>
                      </div>
                    </button>
                  ))}

                  <div style={{ height: 1, backgroundColor: colors.border, margin: `${spacing.sm}px 0` }} />

                  <span style={{ fontFamily: "var(--font-inter)", fontSize: 13, fontWeight: 600, color: colors.textPrimary }}>
                    Recent activity
                  </span>
                  <div style={{ marginTop: spacing.sm }} />
                  {activityEvents === null && (
                    <span style={{ fontFamily: "var(--font-inter)", fontSize: 13, color: colors.textSecondary }}>Loading…</span>
                  )}
                  {activityEvents?.length === 0 && (
                    <span style={{ fontFamily: "var(--font-inter)", fontSize: 13, color: colors.textSecondary }}>
                      No activity yet.
                    </span>
                  )}
                  {activityEvents?.slice(0, 5).map((a) => (
                    <div key={a.id} style={{ marginBottom: spacing.sm }}>
                      <div style={{ fontFamily: "var(--font-inter)", fontSize: 13, color: colors.textPrimary }}>{a.text}</div>
                      <div style={{ fontFamily: "var(--font-inter)", fontSize: 11, color: colors.textSecondary }}>
                        {activityIsReal ? formatRelativeTime(a.time) : a.time}
                      </div>
                    </div>
                  ))}
                </Card>
              </div>
            )}
          </div>
        </header>

        <div className="noivos-page-inner">
          <ActiveScreen
            userName={displayName}
            {...(tab === "More" ? { onSignOut } : {})}
            {...(tab === "Home" ? { onNavigate: setTab, goalsLabel } : {})}
          />
        </div>
      </div>

      <nav
        className="noivos-bottomnav"
        style={{
          position: "fixed",
          bottom: 0,
          left: 0,
          right: 0,
          justifyContent: "space-around",
          backgroundColor: colors.surface,
          borderTop: `1px solid ${colors.border}`,
          padding: "10px 0",
        }}
      >
        {TABS.map((t) => {
          const label = t === "Goals" ? goalsLabel : t;
          const active = tab === t;
          const IconCmp = ICONS[t];
          return (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="noivos-bottomnav-item"
              style={{
                background: "none",
                border: "none",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
                // colors.success, not palette.sourLime directly (found
                // 2026-08-14 — see the sidebar nav's own comment above and
                // tokens.ts's `success` token comment for the full
                // explanation): raw sourLime text/icon on colors.surface
                // was ~1.3:1 in light mode, far under WCAG AA.
                color: active ? colors.success : colors.textSecondary,
                cursor: "pointer",
                font: "inherit",
              }}
            >
              <IconCmp size={18} color={active ? colors.success : colors.textSecondary} aria-hidden={true} />
              <span style={{ fontSize: 11 }}>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

// Dark mode is primary (UX/UI Blueprint §2) — ThemeProvider defaults to it.
// onSignOut/userName are injected by the caller rather than read via
// useClerk()/useUser() here, so this component never assumes a ClerkProvider
// ancestor exists (it's also rendered directly when Clerk isn't configured
// — see app/page.tsx).
export function AppShell({ onSignOut, userName }: { onSignOut?: (options?: { redirectUrl?: string }) => void; userName?: string } = {}) {
  return (
    <ThemeProvider>
      <Shell onSignOut={onSignOut} userName={userName} />
    </ThemeProvider>
  );
}
