import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { HostedWeb } from "./HostedWeb";
import { OfflineWeb } from "./OfflineWeb";
import "./style.css";

function initialTheme() {
  try {
    const saved = localStorage.getItem("us.theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* Storage is optional on the login page. */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
document.documentElement.dataset.theme = initialTheme();
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {document.querySelector('meta[name="us-web-offline"]') ? <OfflineWeb /> :
      document.querySelector('meta[name="us-web-hosted"]') ? <HostedWeb /> : <App />}
  </React.StrictMode>,
);
