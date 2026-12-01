import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/base.css";
import { installFileDropGuard } from "./dropGuard";
import { applyTheme } from "./ui/theme";

async function start() {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has("demo")) {
    const { installDemo } = await import("./preview/demo");
    installDemo();
  }
  applyTheme();

installFileDropGuard(window);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

}
void start();
