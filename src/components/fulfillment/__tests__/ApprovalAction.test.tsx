import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ApprovalAction, readAppAction } from "../work/ApprovalAction";

const reply = {
  app_action: true,
  area: "ticket_messages",
  area_label: "Ticket messages",
  does: "Sends this reply to the client on the ticket. The client is notified.",
  about: { title: "Add Google Ads conversion event", status: "open" },
  values: { body_richtext: "<p>We have added the event.</p>" },
  record_id: null,
  parent_id: "0fe0a000-0000-4000-8000-000000000011",
};

describe("readAppAction", () => {
  it("returns null for an approval that is not an app action", () => {
    expect(readAppAction(null)).toBeNull();
    expect(readAppAction({ some: "payload" })).toBeNull();
    expect(readAppAction("text")).toBeNull();
  });

  it("reads the change and strips markup from the text", () => {
    const action = readAppAction(reply);
    expect(action?.areaLabel).toBe("Ticket messages");
    expect(action?.values).toEqual([["Reply to the client", "We have added the event."]]);
    expect(action?.about).toEqual([["Title", "Add Google Ads conversion event"], ["Status", "open"]]);
  });
});

describe("ApprovalAction", () => {
  it("shows what approving will do before a decision", () => {
    render(<ApprovalAction payload={reply} />);
    expect(screen.getByText("Approving does this, straight away")).toBeInTheDocument();
    expect(screen.getByText(reply.does)).toBeInTheDocument();
    expect(screen.getByText("We have added the event.")).toBeInTheDocument();
  });

  it("says it was carried out once it has been", () => {
    render(<ApprovalAction payload={reply} executedAt="2026-12-12T10:00:00Z" />);
    expect(screen.getByText("Carried out on approval")).toBeInTheDocument();
  });

  it("renders nothing for other approvals", () => {
    const { container } = render(<ApprovalAction payload={{ other: true }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
