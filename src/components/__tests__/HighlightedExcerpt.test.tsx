// @vitest-environment happy-dom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { HighlightedExcerpt } from "../HighlightedExcerpt";

describe("HighlightedExcerpt", () => {
  afterEach(() => {
    cleanup();
  });

  it("highlights Portuguese accented terms diacritic-insensitively while preserving original characters", () => {
    const text =
      "O uso concomitante de ácido acetilsalicílico aumenta o risco de reações graves e prolongamento do intervalo QT.";

    const { container } = render(
      <HighlightedExcerpt
        text={text}
        terms={[
          "acido acetilsalicilico",
          "reacoes",
          "prolongamento do intervalo qt",
        ]}
      />
    );

    const marks = Array.from(container.querySelectorAll("mark")).map(
      (el) => el.textContent
    );
    expect(marks).toEqual([
      "ácido acetilsalicílico",
      "reações",
      "prolongamento do intervalo QT",
    ]);
    expect(container.textContent).toBe(text);
  });

  it("prefers the longest overlapping term cleanly without slicing characters", () => {
    const text =
      "Concomitant warfarin sodium or warfarin therapy increases risk of bleeding.";

    const { container } = render(
      <HighlightedExcerpt
        text={text}
        terms={["warfarin", "warfarin sodium", "bleeding", "risk of bleeding"]}
      />
    );

    const marks = Array.from(container.querySelectorAll("mark")).map(
      (el) => el.textContent
    );
    expect(marks).toEqual(["warfarin sodium", "warfarin", "risk of bleeding"]);
    expect(container.textContent).toBe(text);
  });

  it("renders plain text without mark elements when terms are empty or shorter than 2 characters", () => {
    const text = "Monitor INR closely.";
    const { container } = render(
      <HighlightedExcerpt text={text} terms={["", "a"]} />
    );

    expect(container.querySelectorAll("mark")).toHaveLength(0);
    expect(container.textContent).toBe(text);
  });
});
