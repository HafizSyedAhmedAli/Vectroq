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
    expect(container.textContent).toBe(
      "Site: Clearing and levelling, 2 * 3 = 6.",
    );
  });

  it("italicises *segments* without touching maths or bold", () => {
    const { container } = render(
      <p>
        <Inline text="*Illustrative only.* Area 2 * 3 * 4 and **bold** text." />
      </p>,
    );
    expect(container.querySelector("em")?.textContent).toBe(
      "Illustrative only.",
    );
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.textContent).toBe(
      "Illustrative only. Area 2 * 3 * 4 and bold text.",
    );
  });
});
