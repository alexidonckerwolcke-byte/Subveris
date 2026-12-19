import * as React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { forwardStrayMarketingOAuthReturn } from "./lib/marketing-oauth-return";
import { initAnalytics } from "./lib/analytics";
import "./index.css";
import "./pages/home.css";

const preloadRecoveryKey = "subveris-preload-recovery";
let hasRetriedPreload = false;
const recoveryStorage = (() => {
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
})();

window.addEventListener("vite:preloadError", (event) => {
	event.preventDefault();

	const lastRecovery = Number(recoveryStorage?.getItem(preloadRecoveryKey) || 0);
	if (hasRetriedPreload || Date.now() - lastRecovery < 30_000) {
		recoveryStorage?.removeItem(preloadRecoveryKey);
		return;
	}

	hasRetriedPreload = true;
	recoveryStorage?.setItem(preloadRecoveryKey, String(Date.now()));
	// The HTML is served with no-cache, so a plain reload fetches the new asset list.
	// No extra query parameter: it created duplicate URLs that search engines indexed.
	window.location.reload();
});

if (recoveryStorage?.getItem(preloadRecoveryKey)) {
	window.setTimeout(() => recoveryStorage?.removeItem(preloadRecoveryKey), 30_000);
}

// Runtime diagnostics: log React version and dispatcher presence to browser console
try {
	// some React internals are intentionally private — use defensively
	// @ts-ignore
	const dispatcher = (React as any).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED?.ReactCurrentDispatcher;
	// Expose for easier inspection in browser console
	// @ts-ignore
	(window as any).__REACT_DEBUG__ = {
		version: React.version,
		hasDispatcher: !!dispatcher,
		dispatcher,
	};
	// eslint-disable-next-line no-console
	console.log("[react-debug] version:", React.version, "hasDispatcher:", !!dispatcher);
} catch (e) {
	// eslint-disable-next-line no-console
	console.warn("[react-debug] diagnostics failed", e);
}

// A Marketing connect answer that landed on the wrong page goes to its
// callback page before anything else renders (or redirects).
const forwardingOAuthReturn = forwardStrayMarketingOAuthReturn();

const appRoot = document.getElementById("root")!;
const prerenderedContent = document.getElementById("seo-prerender");
const root = createRoot(appRoot);

if (prerenderedContent?.hasChildNodes()) {
	const removePrerenderAfterPageMount = () => {
		if (!appRoot.querySelector("h1")) return;
		prerenderedContent.remove();
		observer.disconnect();
	};
	const observer = new MutationObserver(removePrerenderAfterPageMount);
	observer.observe(appRoot, { childList: true, subtree: true });
	removePrerenderAfterPageMount();
}

if (!forwardingOAuthReturn) root.render(<App />);

// Loads PostHog after the first render; it stays opted out until the visitor
// allows Analytics in the cookie banner.
void initAnalytics();
