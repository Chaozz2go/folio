import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReviewBar } from "./ReviewBar";

afterEach(cleanup);

describe("ReviewBar", () => {
  it("shows nothing without a Prüfdatum", () => {
    const { container } = render(<ReviewBar frontMatter={"---\nart: runbook\n---\n"} onChecked={vi.fn()} onEdit={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("says when a page is overdue and notes it checked", () => {
    const onChecked = vi.fn();
    render(
      <ReviewBar
        frontMatter={"---\npruefen_alle: 6 Monate\npruefen_bis: 2020-01-01\nverantwortlich: Chris\n---\n"}
        onChecked={onChecked}
        onEdit={vi.fn()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/Prüfung seit \d+ Tagen fällig \(01\.01\.2020\)/);
    expect(screen.getByRole("status")).toHaveTextContent("alle 6 Monate · Chris");
    fireEvent.click(screen.getByRole("button", { name: /Geprüft/ }));
    expect(onChecked).toHaveBeenCalled();
  });

  it("only shows the date when the page cannot be changed", () => {
    render(<ReviewBar frontMatter={"---\npruefen_bis: 2999-01-01\n---\n"} readOnly onChecked={vi.fn()} onEdit={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Prüfen bis 01.01.2999");
    expect(screen.queryByRole("button")).toBeNull();
  });
});
