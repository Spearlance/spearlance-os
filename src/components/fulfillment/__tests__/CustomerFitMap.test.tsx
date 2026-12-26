import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerFitMap } from "../buyer-questions/CustomerFitMap";
import { fitDraft } from "@/lib/fulfillment/customerFitMap";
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
      <CustomerFitMap clientId="client" />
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
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText("Save owner confirmation")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Save draft"));
    expect(mutate).toHaveBeenCalledWith(expect.objectContaining({
      confirm: false, draft: expect.objectContaining({ situation: "Room for two cooks", question_id: null }),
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
    fireEvent.click(screen.getByText("My door is broken"));
    expect(screen.getByText("Try a carpenter")).toBeVisible();
    expect(screen.getByText("No repairs")).toBeVisible();
    expect(screen.queryByText("Edit situation")).toBeNull();
    expect(screen.queryByText("Add situation")).toBeNull();
  });
});
