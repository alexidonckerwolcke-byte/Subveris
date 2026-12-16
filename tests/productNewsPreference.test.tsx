/**
 * @vitest-environment jsdom
 */

import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock("@/lib/api", () => ({ apiFetch: mocks.apiFetch }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ getToken: async () => "token" }) }));

import { NotificationPreferences } from "../client/src/components/notification-preferences";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

describe("product news preference", () => {
  it("is off unless the server says the user opted in, and saves the choice", async () => {
    // An older server without the field: product news must read as off.
    mocks.apiFetch.mockResolvedValueOnce(ok({ emailNotifications: true, pushNotifications: true, weeklyDigest: false }));
    render(<NotificationPreferences />);
    const toggle = await screen.findByRole("switch", { name: "Product news and tips" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/At most one email a week/)).toBeInTheDocument();

    fireEvent.click(toggle);
    mocks.apiFetch.mockResolvedValueOnce(ok({}));
    fireEvent.click(screen.getByRole("button", { name: "Save Preferences" }));
    await waitFor(() => expect(mocks.apiFetch).toHaveBeenCalledTimes(2));
    const [path, init] = mocks.apiFetch.mock.calls[1];
    expect(path).toBe("/api/account/notification-preferences");
    expect(JSON.parse(init.body)).toEqual({ emailNotifications: true, pushNotifications: true, weeklyDigest: false, productNews: true });
  });
});
