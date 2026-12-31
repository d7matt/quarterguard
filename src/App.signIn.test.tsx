import "fake-indexeddb/auto";
// @vitest-environment jsdom
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import App from "./App";

// A real sign-in through the screen. Nothing is pre-filled in localStorage.
vi.mock("./lib/supabase", () => {
  const listeners: Array<(e: string, s: null) => void> = [];
  const activeMembership = {
    company_id: "11111111-1111-4111-8111-111111111111",
    role: "DIRECTOR",
    is_active: true,
  };
  const query = (table: string) => {
    const q: any = {
      eq: () => q,
      order: () => q,
      range: async () => ({ data: table === "user_memberships" ? [activeMembership] : [], error: null }),
      maybeSingle: async () => ({ data: table === "user_memberships" ? activeMembership : null, error: null }),
      single: async () => ({ data: activeMembership, error: null }),
      then: (done: any) => done({ data: table === "user_memberships" ? activeMembership : [], error: null }),
    };
    return q;
  };
  return {
    isCloudConfigured: () => true,
    supabase: {
      auth: {
        onAuthStateChange: (cb: any) => (listeners.push(cb), { data: { subscription: { unsubscribe() {} } } }),
        signInWithPassword: async () => {
          listeners.forEach((l) => l("SIGNED_IN", null)); // Supabase fires this before signIn() finishes
          return { data: { user: { id: "22222222-2222-4222-8222-222222222222", email: "d@x.ug" } }, error: null };
        },
        signOut: async () => ({ error: null }),
      },
      from: (t: string) => ({ select: () => query(t), upsert: async () => ({ error: null }) }),
    },
  };
});

describe("signing in", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("zamu_dppa_consent", "1");
  });

  it("shows the dashboard straight away, without restarting the app", async () => {
    render(<App />);
    await waitFor(() => screen.getByText("Open Sign In / Guard PIN Login"), { timeout: 4000 });
    fireEvent.click(screen.getByText("Open Sign In / Guard PIN Login"));
    fireEvent.click(screen.getByText(/Management, Supervisor/));
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "d@x.ug" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: /^Sign in$/i }));
    await waitFor(() => expect(screen.getByText("Posts Covered")).toBeTruthy(), { timeout: 4000 });
    expect(screen.queryByText(/Opening your local records/)).toBeNull();
  });
});
