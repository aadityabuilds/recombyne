import React from "react";
import { render, screen } from "@testing-library/react";
import App from "./App";

test("renders Recombyne header", () => {
  render(<App />);
  expect(screen.getAllByText(/Recombyne/i).length).toBeGreaterThan(0);
});
