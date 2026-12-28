import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerFitMap } from "../buyer-questions/CustomerFitMap";
import { fitDraft, fitFields } from "@/lib/fulfillment/customerFitMap";
import { EditScopeContext } from "../shared/edit/scope";

const map = vi.hoisted(() => vi.fn());
const mutate = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useCustomerFitMap", () => ({
  useCustomerFitMap: map,
  useSaveFitScenario: () => ({ mutate }),
}));

function show(scopeId = "client") {
  render(
    <EditScopeContext.Provider value={{ clientId: scopeId, canEdit: true }}>
      <CustomerFitMap clientId="client" businessName="Sample company" />
    </EditScopeContext.Provider>,
  );
}

beforeEach(() => {
  mutate.mockReset();
  map.mockReturnValue({ data: [] });
});

describe("Customer fit editor", () => {
  it("starts without questions and saves a scenario for later review", () => {
    show();
    fireEvent.click(screen.getByText("Add situation"));
    fireEvent.change(screen.getByLabelText("Service"), { target: { value: "Kitchen remodeling" } });
    fireEvent.change(screen.getByLabelText("Customer situation"), { target: { value: "Room for two cooks" } });
    const confirmation = screen.getByRole("checkbox", { name: /The owner confirmed/ });
    fireEvent.click(confirmation);
    expect(screen.getByText("Save owner confirmation")).toBeDisabled();
    fireEvent.click(confirmation);
    fireEvent.click(screen.getByText("Save draft"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
      confirm: false, draft: expect.objectContaining({
        situation: "Room for two cooks", question_id: null, pulse_visible: false, track_prompt: false, test_locale: "en-US",
      }),
    }), expect.anything());
  });

  it("distinguishes failed reads from empty maps and hides edits if the scope changes", () => {
    map.mockReturnValue({ isError: true });
    show("other");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load");
    expect(screen.queryByText("Add situation")).toBeNull();
  });

  it("shows limits and alternatives without edit rights for a different scope", () => {
    map.mockReturnValue({ data: [{ ...fitDraft(), id: "scenario", client_id: "client",
      service: "Painting", situation: "My door is broken", limits: "No repairs", alternatives: "Try a carpenter" }] });
    show("other");
    expect(screen.getByTestId("customer-fit-graph")).toBeVisible();
    expect(screen.getByText("Sample company")).toBeVisible();
    fireEvent.click(screen.getByText("My door is broken"));
    expect(screen.getByRole("dialog", { name: "My door is broken" })).toBeVisible();
    expect(screen.getByText("Try a carpenter")).toBeVisible();
    expect(screen.getByText("No repairs")).toBeVisible();
    expect(screen.getByText("No linked prompt")).toBeVisible();
    expect(screen.getByText("Tests unavailable · Mentions unavailable")).toBeVisible();
    expect(screen.queryByText("Edit situation")).toBeNull();
    expect(screen.queryByText("Add situation")).toBeNull();
  });

  it("preserves filtering in the list and excludes records for another client", () => {
    const row = { ...fitDraft(), id: "first", client_id: "client", service: "Painting", situation: "Apartment walls" };
    map.mockReturnValue({ data: [row, { ...row, id: "second", situation: "Kitchen cabinets" },
      { ...row, client_id: "other", id: "third", situation: "Other account" }] });
    show();
    expect(screen.queryByText("Other account")).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter situations"), { target: { value: "kitchen" } });
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.queryByTestId("customer-fit-graph")).toBeNull();
    expect(screen.getByText("Kitchen cabinets")).toBeVisible();
    expect(screen.queryByText("Apartment walls")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(screen.getByText("Kitchen cabinets")).toBeVisible();
    expect(screen.queryByText("Apartment walls")).toBeNull();
  });

  it("shows recorded observations and rechecks sharing and tracking independently on edit", () => {
    map.mockReturnValue({ data: [{ ...fitDraft(), id: "scenario", client_id: "client",
      service: "Painting", situation: "High ceilings", test_prompt: "Who paints tall ceilings?",
      pulse_visible: true, track_prompt: true, tracking_status: "active", tests: 3, mentions: 0 }] });
    show();
    fireEvent.click(screen.getByText("High ceilings"));
    expect(screen.getByText("active")).toBeVisible();
    expect(screen.getByText("3 tests · 0 mentions")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit situation" }));
    const pulse = screen.getByRole("checkbox", { name: /Show audience/ });
    const track = screen.getByRole("checkbox", { name: /Use in AI visibility tracking/ });
    expect(pulse).toBeChecked();
    expect(track).toBeChecked();
    for (const label of ["Audience", "Service", "Customer situation"]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: label + " updated" } });
      expect(pulse).not.toBeChecked();
      expect(track).toBeChecked();
      fireEvent.click(pulse);
    }
    const prompt = screen.getByLabelText(fitFields.find(([name]) => name === "test_prompt")![1]);
    fireEvent.change(prompt, { target: { value: "   " } });
    expect(track).not.toBeChecked();
    expect(track).toBeDisabled();
    expect(pulse).toBeChecked();
    fireEvent.change(prompt, { target: { value: "Who paints a stairwell?" } });
    expect(track).toBeEnabled();
    expect(track).not.toBeChecked();
    fireEvent.click(track);
    fireEvent.change(screen.getByLabelText("Prompt language and country"), { target: { value: "en-CA" } });
    expect(track).not.toBeChecked();
    fireEvent.click(track);
    fireEvent.click(screen.getByText("Save draft"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
      draft: expect.objectContaining({ pulse_visible: true, track_prompt: true, test_locale: "en-CA" }),
    }), expect.anything());
  });

  it("distinguishes a requested test from a linked tracker", () => {
    map.mockReturnValue({ data: [{ ...fitDraft(), id: "scenario", client_id: "client",
      service: "Painting", situation: "High ceilings", test_prompt: "Who paints tall ceilings?",
      track_prompt: true, tracking_status: null, tests: null, mentions: null }] });
    show();
    fireEvent.click(screen.getByText("High ceilings"));
    expect(screen.getByText("Requested · no linked prompt yet")).toBeVisible();
  });
});
