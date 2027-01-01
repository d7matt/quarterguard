import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("AskariPulse could not find the #root element.");
}

// Unregister any legacy Service Workers on startup so Android WebView
// and browsers never serve a stale cached bundle or throw a cache error
// after an APK upgrade.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister().catch(() => {});
    }
  }).catch(() => {});
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);