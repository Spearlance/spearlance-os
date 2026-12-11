import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OpenClickUpBoard } from "../OpenClickUpBoard";

const URL_OK = "https://app.clickup.com/1800230000000800/v/b/abc";

describe("OpenClickUpBoard", () => {
  it("links to a verified board in a new tab without leaking the opener", () => {
    render(<OpenClickUpBoard mapping={{ board_url: URL_OK, mapping_state: "verified" }} isAdmin={false} />);
    const link = screen.getByRole("link", { name: /open clickup board/i });
    expect(link).toHaveAttribute("href", URL_OK);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows no link and an action for staff when there is no mapping", () => {
    render(<OpenClickUpBoard mapping={null} isAdmin={false} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/No ClickUp board is set.*Ask an admin/);
  });

  it("tells an admin where to set it", () => {
    render(<OpenClickUpBoard mapping={null} isAdmin />);
    expect(screen.getByRole("status")).toHaveTextContent(/Set it in Admin/);
  });

  it("shows no link for an unverified mapping", () => {
    render(<OpenClickUpBoard mapping={{ board_url: URL_OK, mapping_state: "unverified" }} isAdmin={false} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/has not been verified/);
  });

  it("never renders a non-ClickUp URL, even if it is marked verified", () => {
    render(
      <OpenClickUpBoard mapping={{ board_url: "javascript:alert(1)", mapping_state: "verified" }} isAdmin={false} />,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/marked invalid/);
  });
});
