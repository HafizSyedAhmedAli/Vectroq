import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MobileNav } from "./MobileNav";

const LINKS = [
  ["/#product", "Product"],
  ["/blog", "Blog"],
] as const;

describe("MobileNav", () => {
  it("is closed until the button is pressed", () => {
    render(<MobileNav links={LINKS} />);
    expect(screen.queryByRole("link", { name: "Blog" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open menu" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("opens, lists the links with Log in, and marks the active page", async () => {
    render(<MobileNav links={LINKS} activeLabel="Blog" />);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const blog = screen.getByRole("link", { name: "Blog" });
    expect(blog).toHaveAttribute("href", "/blog");
    expect(blog).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("closes on Escape and when a link is chosen", async () => {
    render(<MobileNav links={LINKS} />);
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("link", { name: "Blog" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
    await userEvent.click(screen.getByRole("link", { name: "Product" }));
    expect(screen.queryByRole("link", { name: "Blog" })).toBeNull();
  });
});
