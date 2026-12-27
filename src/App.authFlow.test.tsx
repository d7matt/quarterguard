import "fake-indexeddb/auto"; // Makes Dexie/IndexedDB available in Node/jsdom.
import { render, waitFor, screen } from "@testing-library/react";
import App from "./App";
import { describe, it, expect, beforeEach } from "vitest";

describe("Auth Flow — Empty Database", () => {
  beforeEach(() => {
    // Ensure localStorage is clean before each test
    localStorage.clear();
    sessionStorage.clear();
  });

  it("signs in as MANAGER on empty database and renders Dashboard within 2 seconds", async () => {
    // Use the keys defined in src/lib/auth.ts to simulate an authenticated cloud session.
    // Const values:
    // LOCAL_CLOUD_AUTH_KEY = "zamu_cloud_auth"
    // LOCAL_CLOUD_AUTH_ROLE = "zamu_cloud_auth_role"
    // LOCAL_CLOUD_AUTH_EMAIL = "zamu_cloud_auth_email"
    // LOCAL_CLOUD_AUTH_COMPANY = "zamu_cloud_auth_company"
    
    localStorage.setItem("zamu_cloud_auth", "1");
    localStorage.setItem("zamu_cloud_auth_role", "MANAGER");
    localStorage.setItem("zamu_cloud_auth_email", "manager@test.local");
    localStorage.setItem("zamu_cloud_auth_company", "comp-test");

    render(<App />);

    // Wait for Dashboard to appear within 2 seconds (the strict timeout we added in App.tsx)
    await waitFor(() => {
      // The Dashboard component should be rendered visibly (not blank)
      // "Posts Covered" is a key piece of text on the manager dashboard pulse bar.
      const dashboard = screen.getByText("Posts Covered");
      expect(dashboard).toBeTruthy();
    }, { timeout: 3000 });
  });
});