import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { installDialogScrollLock } from "./data/dialog-scroll";

const disposeDialogScrollLock = installDialogScrollLock(document, window);
if (import.meta.hot) import.meta.hot.dispose(disposeDialogScrollLock);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// The worker lives at the deployment base, so its scope never leaves the package root.
if ("serviceWorker" in navigator && import.meta.env.PROD)
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, {
        scope: import.meta.env.BASE_URL,
      })
      .catch(() => {
        /* The app works online without the offline shell. */
      });
  });
