import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { logActivity } from "@/lib/activityLogger";

const PAGE_LABELS: Record<string, string> = {
  "/blood-stock": "Blood Stock",
  "/rewards": "Rewards",
  "/admin": "Admin portal",
  "/admin/sms": "Admin SMS broadcast",
  "/history": "Donation history",
  "/profile": "Profile",
  "/request-blood": "Blood request form",
  "/hospital": "Hospital portal",
  "/merchant": "Merchant portal",
  "/register": "Registration",
  "/auth": "Sign in",
};

const BLOOD_GROUP_RE = /\b(AB|A|B|O)[+-]/;

function requestMetaFromCard(card: Element | null): { id: string | null; meta: Record<string, string> } {
  if (!card) return { id: null, meta: {} };
  const text = card.textContent || "";
  const group = (text.match(BLOOD_GROUP_RE) || [])[0] || "";
  const hospitalBtn = Array.from(card.querySelectorAll("button")).find((b) =>
    (b.getAttribute("onclick") || "") === "" && b.querySelector("svg.lucide-map-pin"),
  );
  const hospital = hospitalBtn?.textContent?.trim() || "";
  return { id: null, meta: { blood_group: group, hospital } };
}

/**
 * Records app opens, key page visits, and UI interactions (donor profile views,
 * calls, shares, notification opens). Mounted once inside the router.
 * Uses passive document listeners so individual screens need no edits.
 * Renders nothing.
 */
export function ActivityTracker() {
  const location = useLocation();
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    let referrer = "";
    try {
      referrer = document.referrer ? new URL(document.referrer).host : "";
    } catch {
      referrer = "";
    }
    logActivity("app_open", {
      oncePerSession: true,
      path: location.pathname + location.search,
      metadata: { landing: location.pathname, referrer: referrer || "direct" },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const path = location.pathname;
    if (path === "/blood-requests") {
      logActivity("requests_feed_open", { targetId: path, oncePerSession: true });
      const highlight = new URLSearchParams(location.search).get("highlight");
      if (highlight) {
        logActivity("request_open", {
          targetId: highlight,
          title: "Blood request opened from notification",
          details: "Opened via notification link",
        });
      }
      return;
    }
    const isVerifyDonor = path.startsWith("/verify-donor/");
    const label = PAGE_LABELS[path] ?? (isVerifyDonor ? "Donor public profile" : null);
    if (label) {
      logActivity(isVerifyDonor ? "donor_profile_open" : "page_open", {
        title: label + " opened",
        targetId: isVerifyDonor ? path.split("/")[2] || path : path,
        oncePerSession: !isVerifyDonor,
        metadata: { page: label },
      });
    }
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onClick = (ev: MouseEvent) => {
      try {
        const el = ev.target as HTMLElement | null;
        if (!el || typeof el.closest !== "function") return;
        const path = window.location.pathname;

        // tel: / sms: links
        const link = el.closest("a[href]") as HTMLAnchorElement | null;
        if (link) {
          const href = link.getAttribute("href") || "";
          if (href.startsWith("tel:") || href.startsWith("sms:")) {
            const phone = href.replace(/^(tel:|sms:)/, "");
            const dialog = link.closest('[role="dialog"]');
            const inDonorDialog = Boolean(dialog && /Donor Profile/i.test(dialog.textContent || ""));
            if (inDonorDialog) {
              const name = dialog?.querySelector("h2")?.textContent?.trim() || "";
              logActivity(href.startsWith("tel:") ? "donor_call" : "donor_sms", {
                targetId: phone,
                metadata: { donor: name },
              });
            } else {
              const { meta } = requestMetaFromCard(link.closest("article"));
              logActivity(href.startsWith("tel:") ? "request_call" : "donor_sms", {
                targetId: phone,
                details: "Contact: " + phone,
                metadata: meta,
              });
            }
            return;
          }
        }

        const button = el.closest("button");
        if (!button) {
          // Tap on a request card body = viewing that request
          const card = el.closest("article");
          if (card && path === "/blood-requests") {
            const { meta } = requestMetaFromCard(card);
            const patient = card.querySelector("h3, h2")?.textContent?.trim() || "";
            logActivity("request_open", {
              targetId: [meta.blood_group, meta.hospital, patient].filter(Boolean).join("|") || null,
              metadata: { ...meta, patient },
            });
          }
          return;
        }

        // Notifications bell
        if (button.querySelector("svg.lucide-bell") || /^Notifications/.test(button.getAttribute("aria-label") || "")) {
          logActivity("notifications_open", { oncePerSession: true });
          return;
        }

        const label = (button.textContent || "").trim();
        const dialog = button.closest('[role="dialog"]');

        // Share button on a request card
        if (/^Share$/i.test(label) && button.querySelector("svg.lucide-share2, svg.lucide-share-2")) {
          const { meta } = requestMetaFromCard(button.closest("article"));
          logActivity("request_share", { targetId: [meta.blood_group, meta.hospital].join("|") || null, metadata: meta });
          return;
        }
        // Share / download actions inside the share card dialog
        if (dialog && /share/i.test(dialog.textContent || "") && /^(Share|Share Card|Download|Save Image|Copy Link)/i.test(label)) {
          logActivity("request_share", { targetId: "share-card:" + label.toLowerCase(), details: "Share card: " + label });
          return;
        }

        if (dialog && /Donor Profile/i.test(dialog.textContent || "")) {
          const name = dialog.querySelector("h2")?.textContent?.trim() || "";
          if (/whatsapp/i.test(label)) {
            logActivity("donor_whatsapp", { targetId: name || null, metadata: { donor: name } });
          } else if (/^Request\b.*Blood$/i.test(label)) {
            const group = (label.match(BLOOD_GROUP_RE) || [])[0] || "";
            logActivity("donor_request_blood", { targetId: name || null, metadata: { donor: name, blood_group: group } });
          }
        }
      } catch {
        /* ignore */
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Donor profile dialog opened (detected when the dialog mounts).
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const seen = new WeakSet<Element>();
    const check = () => {
      try {
        document.querySelectorAll('[role="dialog"][data-state="open"]').forEach((dialog) => {
          if (seen.has(dialog)) return;
          const srTitle = dialog.querySelector("h2.sr-only, [id] ")?.textContent || "";
          const isDonor = /Donor Profile/i.test(srTitle) || Array.from(dialog.querySelectorAll(".sr-only")).some((n) => /Donor Profile/i.test(n.textContent || ""));
          if (!isDonor) return;
          seen.add(dialog);
          const name = dialog.querySelector("h2:not(.sr-only)")?.textContent?.trim() || "";
          const group = ((dialog.textContent || "").match(BLOOD_GROUP_RE) || [])[0] || "";
          logActivity("donor_profile_open", {
            targetId: name || null,
            metadata: { donor: name, donor_blood_group: group },
          });
        });
      } catch {
        /* ignore */
      }
    };
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state"] });
    return () => observer.disconnect();
  }, []);

  return null;
}

export default ActivityTracker;
