import { TextAttributes } from "@opentui/core"
import { For, Show } from "solid-js"
import { useTheme } from "@tui/context/theme"
import { useAccessibility } from "@tui/util/accessibility"

const LOGO_LEFT = [`                   `, `█▀▀█ █▀▀█ █▀▀█ █▀▀▄`, `█░░█ █░░█ █▀▀▀ █░░█`, `▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀  ▀`]

const LOGO_RIGHT = [`             ▄     `, `█▀▀▀ █▀▀█ █▀▀█ █▀▀█`, `█░░░ █░░█ █░░█ █▀▀▀`, `▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀`]

export function Logo() {
  const { theme } = useTheme()
  const accessibility = useAccessibility()
  return (
    <box>
      <Show
        when={!accessibility()}
        fallback={
          <text fg={theme.text} attributes={TextAttributes.BOLD} selectable={false}>
            OpenCode
          </text>
        }
      >
        <For each={LOGO_LEFT}>
          {(line, index) => (
            <box flexDirection="row" gap={1}>
              <text fg={theme.textMuted} selectable={false}>
                {line}
              </text>
              <text fg={theme.text} attributes={TextAttributes.BOLD} selectable={false}>
                {LOGO_RIGHT[index()]}
              </text>
            </box>
          )}
        </For>
      </Show>
    </box>
  )
}
