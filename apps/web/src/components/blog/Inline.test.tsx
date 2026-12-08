import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { Inline } from "./Inline";

describe("Inline", () => {
  it("bolds **segments** and leaves the rest alone", () => {
    const { container } = render(
      <p>
        <Inline text="Site: **Clearing** and levelling, 2 * 3 = 6." />
      </p>,
    );
    expect(container.querySelector("strong")?.textContent).toBe("Clearing");
    expect(container.textContent).toBe("Site: Clearing and levelling, 2 * 3 = 6.");
  });
});
