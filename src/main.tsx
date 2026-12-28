import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { DonorProvider } from "./contexts/DonorContext";
import { ErrorBoundary } from "./components/ErrorBoundary";

const RELOAD_GUARD_KEY = "lh_chunk_reload_v2";

async function recoverFromStaleChunk() {
  try {
    if (sessionStorage.getItem(RELOAD_GUARD_KEY) === "1") return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, "1");
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore storage/SW errors
  }
  window.location.reload();
}

// Recover once if Vite fails to preload a dynamically imported chunk right after a deploy
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  void recoverFromStaleChunk();
});

// Clear reload guard once the app runs cleanly
try {
  window.setTimeout(() => sessionStorage.removeItem(RELOAD_GUARD_KEY), 8000);
} catch {
  // ignore
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <DonorProvider>
      <App />
    </DonorProvider>
  </ErrorBoundary>
);
