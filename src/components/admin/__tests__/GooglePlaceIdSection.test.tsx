import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const db = vi.hoisted(() => ({
  rows: [] as { id: string; label: string; google_place_id: string | null }[],
  insert: vi.fn(),
  update: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: db.error, success: db.success } }));
vi.mock("@/integrations/supabase/client", () => {
  const read = { eq: () => read, order: () => read, then: (done: (r: unknown) => void) => done({ data: db.rows, error: null }) };
  return {
    supabase: {
      from: () => ({
        select: () => read,
        insert: async (row: unknown) => (db.insert(row), { error: null }),
        update: (row: unknown) => ({ eq: async (_: string, id: string) => (db.update(id, row), { error: null }) }),
      }),
    },
  };
});

import { GooglePlaceIdSection } from "../GooglePlaceIdSection";

const ID = "ChIJN1t_tDeuEmsRUsoyG83frY4";

describe("GooglePlaceIdSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.rows = [];
  });

  it("creates the main location when the client has none, without submitting the form around it", async () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(<form onSubmit={submit}><GooglePlaceIdSection clientId="c1" /></form>);
    const input = await screen.findByLabelText("Google Place ID");
    fireEvent.change(input, { target: { value: ` ${ID} ` } });
    fireEvent.click(screen.getByRole("button", { name: "Save Place ID" }));
    await waitFor(() => expect(db.insert).toHaveBeenCalledWith({ client_id: "c1", label: "Main location", google_place_id: ID }));
    expect(submit).not.toHaveBeenCalled();
  });

  it("updates only the location that changed", async () => {
    db.rows = [
      { id: "l1", label: "Concord", google_place_id: ID },
      { id: "l2", label: "Dover", google_place_id: null },
    ];
    render(<GooglePlaceIdSection clientId="c1" />);
    fireEvent.change(await screen.findByLabelText("Google Place ID: Dover"), { target: { value: "ChIJdover000001" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Place ID" }));
    await waitFor(() => expect(db.success).toHaveBeenCalled());
    expect(db.update.mock.calls).toEqual([["l2", { google_place_id: "ChIJdover000001" }]]);
  });

  it("refuses a pasted link", async () => {
    render(<GooglePlaceIdSection clientId="c1" />);
    fireEvent.change(await screen.findByLabelText("Google Place ID"), { target: { value: "https://maps.app.goo.gl/abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Place ID" }));
    expect(db.error).toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });
});
