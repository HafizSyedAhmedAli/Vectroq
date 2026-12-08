import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { BlogCover, coverFor } from "./BlogCover";

describe("BlogCover", () => {
  it("is stable for a slug and uses the site photos", () => {
    expect(coverFor("a-post")).toEqual(coverFor("a-post"));
    const { container } = render(<BlogCover seed="a-post" />);
    const srcs = Array.from(container.querySelectorAll("img")).map((i) =>
      i.getAttribute("src"),
    );
    expect(srcs).toHaveLength(2);
    srcs.forEach((s) => expect(s).toMatch(/^\/(login-hero|demo)(-dark)?\.jpg$/));
  });
});
