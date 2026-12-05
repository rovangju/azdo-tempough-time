import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { SearchableSelect, type SearchableOption } from "../src/searchable-select";

const options = [
  { id: 1, label: "Platform development" },
  { id: 2, label: "Customer support" },
];

describe("SearchableSelect", () => {
  it("filters case-insensitively, shows no matches, closes on Escape and clears selection", () => {
    const onChange = vi.fn();
    function Harness() {
      const [value, setValue] = useState<number | null>(1);
      function change(option: SearchableOption | null) {
        setValue(option?.id ?? null);
        onChange(option);
      }
      return <SearchableSelect label="Task" options={options} value={value} onChange={change} />;
    }
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Task" });
    expect(input).toHaveValue("Platform development");
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.focus(input);
    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(screen.getByRole("option", { name: "Platform development" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(input).toHaveValue("Platform development");

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "  SUPPORT  " } });
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByRole("option", { name: "Platform development" })).not.toBeInTheDocument();
    const support = screen.getByRole("option", { name: "Customer support" });
    expect(fireEvent.mouseDown(support)).toBe(false);
    fireEvent.click(support);
    expect(onChange).toHaveBeenLastCalledWith(options[1]);
    expect(input).toHaveValue("Customer support");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "missing" } });
    expect(screen.getByText("No matches")).toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input).toHaveValue("");
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("does not show options when disabled", () => {
    const onChange = vi.fn();
    render(<SearchableSelect label="Project" options={options} value={null} disabled onChange={onChange} />);
    const input = screen.getByRole("combobox", { name: "Project" });
    expect(input).toBeDisabled();
    fireEvent.focus(input);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
