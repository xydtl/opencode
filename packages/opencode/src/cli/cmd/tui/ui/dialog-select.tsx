import { InputRenderable, RGBA, ScrollBoxRenderable, TextAttributes } from "@opentui/core"
import { useTheme, selectedForeground } from "@tui/context/theme"
import { entries, filter, flatMap, groupBy, pipe, take } from "remeda"
import { batch, createEffect, createMemo, createSignal, For, Show, type JSX, on } from "solid-js"
import { createStore } from "solid-js/store"
import { useKeyboard, useRenderer, useTerminalDimensions } from "@opentui/solid"
import * as fuzzysort from "fuzzysort"
import { isDeepEqual } from "remeda"
import { useDialog, type DialogContext } from "@tui/ui/dialog"
import { useKeybind } from "@tui/context/keybind"
import { Keybind } from "@/util/keybind"
import { Locale } from "@/util/locale"
import { useAccessibility, useNumberedMenus } from "@tui/util/accessibility"

export interface DialogSelectProps<T> {
  title: string
  placeholder?: string
  options: DialogSelectOption<T>[]
  ref?: (ref: DialogSelectRef<T>) => void
  onMove?: (option: DialogSelectOption<T>) => void
  onFilter?: (query: string) => void
  onSelect?: (option: DialogSelectOption<T>) => void
  skipFilter?: boolean
  keybind?: {
    keybind: Keybind.Info
    title: string
    disabled?: boolean
    onTrigger: (option: DialogSelectOption<T>) => void
  }[]
  current?: T
}

export interface DialogSelectOption<T = any> {
  title: string
  value: T
  description?: string
  footer?: JSX.Element | string
  category?: string
  disabled?: boolean
  bg?: RGBA
  gutter?: JSX.Element
  onSelect?: (ctx: DialogContext, trigger?: "prompt") => void
}

export type DialogSelectRef<T> = {
  filter: string
  filtered: DialogSelectOption<T>[]
}

export function DialogSelect<T>(props: DialogSelectProps<T>) {
  const dialog = useDialog()
  const { theme } = useTheme()
  const renderer = useRenderer()
  const [numberBuffer, setNumberBuffer] = createSignal("")
  const numberedMenus = useNumberedMenus()
  const [store, setStore] = createStore({
    selected: 0,
    filter: "",
  })

  createEffect(
    on(
      () => props.current,
      (current) => {
        if (current) {
          const currentIndex = flat().findIndex((opt) => isDeepEqual(opt.value, current))
          if (currentIndex >= 0) {
            setStore("selected", currentIndex)
          }
        }
      },
    ),
  )

  let input: InputRenderable
  const placeholder = createMemo(() => props.placeholder ?? (numberedMenus() ? "Search (/)" : "Search"))
  const isInputFocused = () => !!input && renderer.currentFocusedRenderable === input

  createEffect(
    on(
      () => numberedMenus(),
      (enabled) => {
        if (!input) return
        if (numberBuffer().length > 0) setNumberBuffer("")
        if (enabled) {
          input.blur()
        } else {
          setTimeout(() => input.focus(), 1)
        }
      },
      { defer: true },
    ),
  )

  const filtered = createMemo(() => {
    if (props.skipFilter) {
      return props.options.filter((x) => x.disabled !== true)
    }
    const needle = store.filter.toLowerCase()
    const result = pipe(
      props.options,
      filter((x) => x.disabled !== true),
      (x) => (!needle ? x : fuzzysort.go(needle, x, { keys: ["title", "category"] }).map((x) => x.obj)),
    )
    return result
  })

  const grouped = createMemo(() => {
    const result = pipe(
      filtered(),
      groupBy((x) => x.category ?? ""),
      // mapValues((x) => x.sort((a, b) => a.title.localeCompare(b.title))),
      entries(),
    )
    return result
  })

  const flat = createMemo(() => {
    return pipe(
      grouped(),
      flatMap(([_, options]) => options),
    )
  })
  const numberWidth = createMemo(() => String(Math.max(flat().length, 1)).length)

  const dimensions = useTerminalDimensions()
  const height = createMemo(() =>
    Math.min(flat().length + grouped().length * 2 - 1, Math.floor(dimensions().height / 2) - 6),
  )

  const selected = createMemo(() => flat()[store.selected])

  createEffect(
    on([() => store.filter, () => props.current], ([filter, current]) => {
      if (filter.length > 0) {
        setStore("selected", 0)
      } else if (current) {
        const currentIndex = flat().findIndex((opt) => isDeepEqual(opt.value, current))
        if (currentIndex >= 0) {
          setStore("selected", currentIndex)
        }
      }
      scroll?.scrollTo(0)
    }),
  )

  function move(direction: number) {
    if (flat().length === 0) return
    let next = store.selected + direction
    if (next < 0) next = flat().length - 1
    if (next >= flat().length) next = 0
    moveTo(next)
  }

  function moveTo(next: number, opts?: { preserveNumberBuffer?: boolean }) {
    if (!opts?.preserveNumberBuffer && numberBuffer().length > 0) {
      setNumberBuffer("")
    }
    setStore("selected", next)
    props.onMove?.(selected()!)
    if (!scroll) return
    const target = scroll.getChildren().find((child) => {
      return child.id === JSON.stringify(selected()?.value)
    })
    if (!target) return
    const y = target.y - scroll.y
    if (y >= scroll.height) {
      scroll.scrollBy(y - scroll.height + 1)
    }
    if (y < 0) {
      scroll.scrollBy(y)
      if (isDeepEqual(flat()[0].value, selected()?.value)) {
        scroll.scrollTo(0)
      }
    }
  }

  function isDigit(value?: string) {
    return value !== undefined && value.length === 1 && value >= "0" && value <= "9"
  }

  function updateNumberBuffer(next: string) {
    setNumberBuffer(next)
    const index = Number.parseInt(next, 10) - 1
    if (!Number.isNaN(index) && index >= 0 && index < flat().length) {
      moveTo(index, { preserveNumberBuffer: true })
    }
  }

  const keybind = useKeybind()
  useKeyboard((evt) => {
    if (numberedMenus() && !isInputFocused()) {
      if (evt.name === "/") {
        if (numberBuffer().length > 0) setNumberBuffer("")
        input?.focus()
        evt.preventDefault()
        evt.stopPropagation()
        return
      }

      if (evt.name === "backspace" && numberBuffer().length > 0) {
        setNumberBuffer(numberBuffer().slice(0, -1))
        evt.preventDefault()
        evt.stopPropagation()
        return
      }

      if (evt.name === "return" && numberBuffer().length > 0) {
        const index = Number.parseInt(numberBuffer(), 10) - 1
        const option = flat()[index]
        setNumberBuffer("")
        if (option) {
          evt.preventDefault()
          evt.stopPropagation()
          if (option.onSelect) option.onSelect(dialog)
          props.onSelect?.(option)
        }
        return
      }

      if (isDigit(evt.name)) {
        const maxDigits = numberWidth()
        const next = (numberBuffer() + evt.name).slice(0, maxDigits)
        updateNumberBuffer(next)
        evt.preventDefault()
        evt.stopPropagation()
        return
      }
    }

    if (evt.name === "up" || (evt.ctrl && evt.name === "p")) move(-1)
    if (evt.name === "down" || (evt.ctrl && evt.name === "n")) move(1)
    if (evt.name === "pageup") move(-10)
    if (evt.name === "pagedown") move(10)
    if (evt.name === "return") {
      const option = selected()
      if (option) {
        evt.preventDefault()
        evt.stopPropagation()
        if (option.onSelect) option.onSelect(dialog)
        props.onSelect?.(option)
      }
    }

    for (const item of props.keybind ?? []) {
      if (item.disabled) continue
      if (Keybind.match(item.keybind, keybind.parse(evt))) {
        const s = selected()
        if (s) {
          evt.preventDefault()
          item.onTrigger(s)
        }
      }
    }
  })

  let scroll: ScrollBoxRenderable | undefined
  const ref: DialogSelectRef<T> = {
    get filter() {
      return store.filter
    },
    get filtered() {
      return filtered()
    },
  }
  props.ref?.(ref)

  const keybinds = createMemo(() => props.keybind?.filter((x) => !x.disabled) ?? [])

  return (
    <box gap={1} paddingBottom={1}>
      <box paddingLeft={4} paddingRight={4}>
        <box flexDirection="row" justifyContent="space-between">
          <text fg={theme.text} attributes={TextAttributes.BOLD}>
            {props.title}
          </text>
          <box flexDirection="row" gap={1}>
            <Show when={numberedMenus()}>
              <text fg={theme.textMuted}>/ search</text>
            </Show>
            <Show when={numberedMenus() && numberBuffer().length > 0}>
              <text fg={theme.textMuted}>select {numberBuffer()}</text>
            </Show>
            <text fg={theme.textMuted}>esc</text>
          </box>
        </box>
        <box paddingTop={1} paddingBottom={1}>
          <input
            onInput={(e) => {
              batch(() => {
                setStore("filter", e)
                props.onFilter?.(e)
                if (numberedMenus()) setNumberBuffer("")
              })
            }}
            focusedBackgroundColor={theme.backgroundPanel}
            cursorColor={theme.primary}
            focusedTextColor={theme.textMuted}
            ref={(r) => {
              input = r
              if (!numberedMenus()) {
                setTimeout(() => input.focus(), 1)
              }
            }}
            placeholder={placeholder()}
          />
        </box>
      </box>
      <Show
        when={grouped().length > 0}
        fallback={
          <box paddingLeft={4} paddingRight={4} paddingTop={1}>
            <text fg={theme.textMuted}>No results found</text>
          </box>
        }
      >
        <scrollbox
          paddingLeft={1}
          paddingRight={1}
          scrollbarOptions={{ visible: false }}
          ref={(r: ScrollBoxRenderable) => (scroll = r)}
          maxHeight={height()}
        >
          <For each={grouped()}>
            {([category, options], index) => (
              <>
                <Show when={category}>
                  <box paddingTop={index() > 0 ? 1 : 0} paddingLeft={3}>
                    <text fg={theme.accent} attributes={TextAttributes.BOLD}>
                      {category}
                    </text>
                  </box>
                </Show>
                <For each={options}>
                  {(option) => {
                    const active = createMemo(() => isDeepEqual(option.value, selected()?.value))
                    const current = createMemo(() => isDeepEqual(option.value, props.current))
                    const index = createMemo(() => flat().indexOf(option))
                    return (
                      <box
                        id={JSON.stringify(option.value)}
                        flexDirection="row"
                        onMouseUp={() => {
                          option.onSelect?.(dialog)
                          props.onSelect?.(option)
                        }}
                        onMouseOver={() => {
                          const index = flat().findIndex((x) => isDeepEqual(x.value, option.value))
                          if (index === -1) return
                          moveTo(index)
                        }}
                        backgroundColor={active() ? (option.bg ?? theme.primary) : RGBA.fromInts(0, 0, 0, 0)}
                        paddingLeft={numberedMenus() ? 1 : current() || option.gutter ? 1 : 3}
                        paddingRight={3}
                        gap={1}
                      >
                        <Option
                          title={option.title}
                          footer={option.footer}
                          description={option.description !== category ? option.description : undefined}
                          active={active()}
                          current={current()}
                          gutter={option.gutter}
                          index={index()}
                          numbered={numberedMenus()}
                          numberWidth={numberWidth()}
                        />
                      </box>
                    )
                  }}
                </For>
              </>
            )}
          </For>
        </scrollbox>
      </Show>
      <Show when={keybinds().length} fallback={<box flexShrink={0} />}>
        <box paddingRight={2} paddingLeft={4} flexDirection="row" gap={2} flexShrink={0} paddingTop={1}>
          <For each={keybinds()}>
            {(item) => (
              <text>
                <span style={{ fg: theme.text }}>
                  <b>{item.title}</b>{" "}
                </span>
                <span style={{ fg: theme.textMuted }}>{Keybind.toString(item.keybind)}</span>
              </text>
            )}
          </For>
        </box>
      </Show>
    </box>
  )
}

function Option(props: {
  title: string
  description?: string
  active?: boolean
  current?: boolean
  footer?: JSX.Element | string
  gutter?: JSX.Element
  index?: number
  numbered?: boolean
  numberWidth?: number
  onMouseOver?: () => void
}) {
  const { theme } = useTheme()
  const accessibility = useAccessibility()
  const fg = selectedForeground(theme)
  const currentIcon = createMemo(() => (accessibility() ? "*" : "●"))
  const numberLabel = createMemo(() => {
    if (props.index === undefined || props.index < 0) return ""
    const width = props.numberWidth ?? String(props.index + 1).length
    return `${String(props.index + 1).padStart(width, " ")}.`
  })

  return (
    <>
      <Show when={props.numbered && props.index !== undefined && props.index >= 0}>
        <text flexShrink={0} fg={props.active ? fg : theme.textMuted}>
          {numberLabel()}
        </text>
      </Show>
      <Show when={props.current}>
        <text flexShrink={0} fg={props.active ? fg : props.current ? theme.primary : theme.text} marginRight={0}>
          {currentIcon()}
        </text>
      </Show>
      <Show when={!props.current && props.gutter}>
        <box flexShrink={0} marginRight={0}>
          {props.gutter}
        </box>
      </Show>
      <text
        flexGrow={1}
        fg={props.active ? fg : props.current ? theme.primary : theme.text}
        attributes={props.active ? TextAttributes.BOLD : undefined}
        overflow="hidden"
        paddingLeft={3}
      >
        {Locale.truncate(props.title, 61)}
        <Show when={props.description}>
          <span style={{ fg: props.active ? fg : theme.textMuted }}> {props.description}</span>
        </Show>
      </text>
      <Show when={props.footer}>
        <box flexShrink={0}>
          <text fg={props.active ? fg : theme.textMuted}>{props.footer}</text>
        </box>
      </Show>
    </>
  )
}
