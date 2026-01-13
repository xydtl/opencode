// @refresh reload
import { render } from "solid-js/web"
import { AppBaseProviders, AppInterface } from "@/app"
import { Platform, PlatformProvider } from "@/context/platform"
import pkg from "../package.json"

// Register service worker for PWA support (only in production)
// In dev mode, unregister any existing service workers to avoid caching issues
if ("serviceWorker" in navigator) {
  if (import.meta.env.PROD) {
    navigator.serviceWorker
      .register("/sw.js")
      .then(async (registration) => {
        // Subscribe to push notifications if supported and permission granted
        if (!("PushManager" in window)) return
        if (Notification.permission !== "granted") return

        try {
          // Check if already subscribed
          const existing = await registration.pushManager.getSubscription()
          if (existing) return

          // Subscribe to push (applicationServerKey would be the VAPID public key)
          // For now, we use a null key which works for testing but not production
          const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
          })

          // Send subscription to server
          const serverUrl = window.location.origin
          await fetch(`${serverUrl}/push/subscribe`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(subscription.toJSON()),
          })
        } catch {
          // Push subscription failed - not critical
        }
      })
      .catch(() => {})
  } else {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) {
        registration.unregister()
      }
    })
  }
}

const root = document.getElementById("root")
if (import.meta.env.DEV && !(root instanceof HTMLElement)) {
  throw new Error(
    "Root element not found. Did you forget to add it to your index.html? Or maybe the id attribute got misspelled?",
  )
}

const platform: Platform = {
  platform: "web",
  version: pkg.version,
  openLink(url: string) {
    window.open(url, "_blank")
  },
  restart: async () => {
    window.location.reload()
  },
  notify: async (title, description, href) => {
    // On iOS Safari/PWA, native notifications aren't supported
    // Check if Notification API is available and functional
    if (!("Notification" in window)) return

    // Skip notification if app is in view and has focus
    const inView = document.visibilityState === "visible" && document.hasFocus()
    if (inView) return

    try {
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission().catch(() => "denied" as NotificationPermission)
          : Notification.permission

      if (permission !== "granted") return

      const notification = new Notification(title, {
        body: description ?? "",
        icon: "https://opencode.ai/favicon-96x96.png",
        tag: href ?? "opencode-notification",
      })
      notification.onclick = () => {
        window.focus()
        if (href) {
          window.history.pushState(null, "", href)
          window.dispatchEvent(new PopStateEvent("popstate"))
        }
        notification.close()
      }
    } catch {
      // Notification API may throw on some mobile browsers
      // The in-app notification system will still track these
    }
  },
}

render(
  () => (
    <PlatformProvider value={platform}>
      <AppBaseProviders>
        <AppInterface />
      </AppBaseProviders>
    </PlatformProvider>
  ),
  root!,
)
