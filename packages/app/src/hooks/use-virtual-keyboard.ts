import { createSignal, onCleanup, onMount } from "solid-js"

// Minimum height difference to consider keyboard visible (accounts for browser chrome changes)
const KEYBOARD_VISIBILITY_THRESHOLD = 150

export function useVirtualKeyboard() {
  const [height, setHeight] = createSignal(0)
  const [visible, setVisible] = createSignal(false)

  onMount(() => {
    // Initialize CSS property to prevent stale values from previous mounts
    document.documentElement.style.setProperty("--keyboard-height", "0px")

    // Use visualViewport API if available (iOS Safari 13+, Chrome, etc.)
    const viewport = window.visualViewport
    if (!viewport) return

    // Track baseline height, reset on orientation change
    let baselineHeight = viewport.height

    const updateBaseline = () => {
      // Only update baseline when keyboard is likely closed (viewport near window height)
      // This handles orientation changes correctly
      if (Math.abs(viewport.height - window.innerHeight) < 100) {
        baselineHeight = viewport.height
      }
    }

    const handleResize = () => {
      const currentHeight = viewport.height
      const keyboardHeight = Math.max(0, baselineHeight - currentHeight)

      // Consider keyboard visible if it takes up more than threshold
      const isVisible = keyboardHeight > KEYBOARD_VISIBILITY_THRESHOLD

      // If keyboard just closed, update baseline for potential orientation change
      if (!isVisible && visible()) {
        baselineHeight = currentHeight
      }

      setHeight(keyboardHeight)
      setVisible(isVisible)

      // Update CSS custom property for use in styles
      document.documentElement.style.setProperty("--keyboard-height", `${keyboardHeight}px`)

      // On iOS Safari, scroll the viewport to compensate for browser auto-scrolling
      // This keeps the input visible without the page jumping around
      if (isVisible && viewport.offsetTop > 0) {
        // The browser scrolled the page - we need to compensate
        window.scrollTo(0, 0)
      }
    }

    // Handle orientation changes - reset baseline after orientation settles
    const handleOrientationChange = () => {
      // Delay to let viewport settle after orientation change
      setTimeout(updateBaseline, 300)
    }

    viewport.addEventListener("resize", handleResize)
    viewport.addEventListener("scroll", handleResize)
    window.addEventListener("orientationchange", handleOrientationChange)

    onCleanup(() => {
      viewport.removeEventListener("resize", handleResize)
      viewport.removeEventListener("scroll", handleResize)
      window.removeEventListener("orientationchange", handleOrientationChange)
      document.documentElement.style.removeProperty("--keyboard-height")
    })
  })

  return {
    height,
    visible,
  }
}
