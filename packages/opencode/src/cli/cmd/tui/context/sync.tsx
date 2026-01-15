import type {
  Message,
  Agent,
  Provider,
  Session,
  Part,
  Config,
  Todo,
  Command,
  PermissionRequest,
  QuestionRequest,
  LspStatus,
  McpStatus,
  McpResource,
  FormatterStatus,
  SessionStatus,
  ProviderListResponse,
  ProviderAuthMethod,
  VcsInfo,
} from "@opencode-ai/sdk/v2"
import { createStore, produce, reconcile } from "solid-js/store"
import { useSDK } from "@tui/context/sdk"
import { Binary } from "@opencode-ai/util/binary"
import { createSimpleContext } from "./helper"
import type { Snapshot } from "@/snapshot"
import { useExit } from "./exit"
import { useArgs } from "./args"
import { batch, onMount } from "solid-js"
import { Log } from "@/util/log"
import type { Path } from "@opencode-ai/sdk"
import { parseLinkHeader } from "@/util/link-header"

/** Maximum messages kept in memory per session */
const MAX_LOADED_MESSAGES = 500
/** Chunk size for eviction when limit exceeded */
const EVICTION_CHUNK_SIZE = 50

export const { use: useSync, provider: SyncProvider } = createSimpleContext({
  name: "Sync",
  init: () => {
    const [store, setStore] = createStore<{
      status: "loading" | "partial" | "complete"
      provider: Provider[]
      provider_default: Record<string, string>
      provider_next: ProviderListResponse
      provider_auth: Record<string, ProviderAuthMethod[]>
      agent: Agent[]
      command: Command[]
      permission: {
        [sessionID: string]: PermissionRequest[]
      }
      question: {
        [sessionID: string]: QuestionRequest[]
      }
      config: Config
      session: Session[]
      message_page: {
        [sessionID: string]: {
          hasOlder: boolean
          hasNewer: boolean
          loading: boolean
          loadingDirection?: "older" | "newer"
          error?: string
        }
      }
      session_status: {
        [sessionID: string]: SessionStatus
      }
      session_diff: {
        [sessionID: string]: Snapshot.FileDiff[]
      }
      todo: {
        [sessionID: string]: Todo[]
      }
      message: {
        [sessionID: string]: Message[]
      }
      part: {
        [messageID: string]: Part[]
      }
      lsp: LspStatus[]
      mcp: {
        [key: string]: McpStatus
      }
      mcp_resource: {
        [key: string]: McpResource
      }
      formatter: FormatterStatus[]
      vcs: VcsInfo | undefined
      path: Path
    }>({
      provider_next: {
        all: [],
        default: {},
        connected: [],
      },
      provider_auth: {},
      config: {},
      status: "loading",
      agent: [],
      permission: {},
      question: {},
      command: [],
      provider: [],
      provider_default: {},
      session: [],
      message_page: {},
      session_status: {},
      session_diff: {},
      todo: {},
      message: {},
      part: {},
      lsp: [],
      mcp: {},
      mcp_resource: {},
      formatter: [],
      vcs: undefined,
      path: { state: "", config: "", worktree: "", directory: "" },
    })

    const sdk = useSDK()

    sdk.event.listen((e) => {
      const event = e.details
      switch (event.type) {
        case "server.instance.disposed":
          bootstrap()
          break
        case "permission.replied": {
          const requests = store.permission[event.properties.sessionID]
          if (!requests) break
          const match = Binary.search(requests, event.properties.requestID, (r) => r.id)
          if (!match.found) break
          setStore(
            "permission",
            event.properties.sessionID,
            produce((draft) => {
              draft.splice(match.index, 1)
            }),
          )
          break
        }

        case "permission.asked": {
          const request = event.properties
          const requests = store.permission[request.sessionID]
          if (!requests) {
            setStore("permission", request.sessionID, [request])
            break
          }
          const match = Binary.search(requests, request.id, (r) => r.id)
          if (match.found) {
            setStore("permission", request.sessionID, match.index, reconcile(request))
            break
          }
          setStore(
            "permission",
            request.sessionID,
            produce((draft) => {
              draft.splice(match.index, 0, request)
            }),
          )
          break
        }

        case "question.replied":
        case "question.rejected": {
          const requests = store.question[event.properties.sessionID]
          if (!requests) break
          const match = Binary.search(requests, event.properties.requestID, (r) => r.id)
          if (!match.found) break
          setStore(
            "question",
            event.properties.sessionID,
            produce((draft) => {
              draft.splice(match.index, 1)
            }),
          )
          break
        }

        case "question.asked": {
          const request = event.properties
          const requests = store.question[request.sessionID]
          if (!requests) {
            setStore("question", request.sessionID, [request])
            break
          }
          const match = Binary.search(requests, request.id, (r) => r.id)
          if (match.found) {
            setStore("question", request.sessionID, match.index, reconcile(request))
            break
          }
          setStore(
            "question",
            request.sessionID,
            produce((draft) => {
              draft.splice(match.index, 0, request)
            }),
          )
          break
        }

        case "todo.updated":
          setStore("todo", event.properties.sessionID, event.properties.todos)
          break

        case "session.diff":
          setStore("session_diff", event.properties.sessionID, event.properties.diff)
          break

        case "session.deleted": {
          const result = Binary.search(store.session, event.properties.info.id, (s) => s.id)
          if (result.found) {
            setStore(
              "session",
              produce((draft) => {
                draft.splice(result.index, 1)
              }),
            )
          }
          break
        }
        case "session.updated": {
          const result = Binary.search(store.session, event.properties.info.id, (s) => s.id)
          if (result.found) {
            setStore("session", result.index, reconcile(event.properties.info))
            break
          }
          setStore(
            "session",
            produce((draft) => {
              draft.splice(result.index, 0, event.properties.info)
            }),
          )
          break
        }

        case "session.status": {
          setStore("session_status", event.properties.sessionID, event.properties.status)
          break
        }

        case "message.updated": {
          const sessionID = event.properties.info.sessionID
          const page = store.message_page[sessionID]
          const messages = store.message[sessionID]
          if (!messages) {
            setStore("message", sessionID, [event.properties.info])
            break
          }
          const result = Binary.search(messages, event.properties.info.id, (m) => m.id)
          if (result.found) {
            setStore("message", sessionID, result.index, reconcile(event.properties.info))
            break
          }
          if (page?.hasNewer) {
            break
          }
          setStore(
            "message",
            sessionID,
            produce((draft) => {
              draft.splice(result.index, 0, event.properties.info)
            }),
          )
          break
        }
        case "message.removed": {
          const messages = store.message[event.properties.sessionID]
          const result = Binary.search(messages, event.properties.messageID, (m) => m.id)
          if (result.found) {
            setStore(
              "message",
              event.properties.sessionID,
              produce((draft) => {
                draft.splice(result.index, 1)
              }),
            )
          }
          break
        }
        case "message.part.updated": {
          const sessionID = event.properties.part.sessionID
          const page = store.message_page[sessionID]
          const messages = store.message[sessionID]
          const messageExists = messages?.some((m) => m.id === event.properties.part.messageID)
          if (page?.hasNewer && !messageExists) {
            break
          }
          const parts = store.part[event.properties.part.messageID]
          if (!parts) {
            setStore("part", event.properties.part.messageID, [event.properties.part])
            break
          }
          const result = Binary.search(parts, event.properties.part.id, (p) => p.id)
          if (result.found) {
            setStore("part", event.properties.part.messageID, result.index, reconcile(event.properties.part))
            break
          }
          setStore(
            "part",
            event.properties.part.messageID,
            produce((draft) => {
              draft.splice(result.index, 0, event.properties.part)
            }),
          )
          break
        }

        case "message.part.removed": {
          const parts = store.part[event.properties.messageID]
          const result = Binary.search(parts, event.properties.partID, (p) => p.id)
          if (result.found)
            setStore(
              "part",
              event.properties.messageID,
              produce((draft) => {
                draft.splice(result.index, 1)
              }),
            )
          break
        }

        case "lsp.updated": {
          sdk.client.lsp.status().then((x) => setStore("lsp", x.data!))
          break
        }

        case "vcs.branch.updated": {
          setStore("vcs", { branch: event.properties.branch })
          break
        }
      }
    })

    const exit = useExit()
    const args = useArgs()

    async function bootstrap() {
      console.log("bootstrapping")
      const start = Date.now() - 30 * 24 * 60 * 60 * 1000
      const sessionListPromise = sdk.client.session
        .list({ start: start })
        .then((x) => setStore("session", reconcile((x.data ?? []).toSorted((a, b) => a.id.localeCompare(b.id)))))

      // blocking - include session.list when continuing a session
      const blockingRequests: Promise<unknown>[] = [
        sdk.client.config.providers({}, { throwOnError: true }).then((x) => {
          batch(() => {
            setStore("provider", reconcile(x.data!.providers))
            setStore("provider_default", reconcile(x.data!.default))
          })
        }),
        sdk.client.provider.list({}, { throwOnError: true }).then((x) => {
          batch(() => {
            setStore("provider_next", reconcile(x.data!))
          })
        }),
        sdk.client.app.agents({}, { throwOnError: true }).then((x) => setStore("agent", reconcile(x.data ?? []))),
        sdk.client.config.get({}, { throwOnError: true }).then((x) => setStore("config", reconcile(x.data!))),
        ...(args.continue ? [sessionListPromise] : []),
      ]

      await Promise.all(blockingRequests)
        .then(() => {
          if (store.status !== "complete") setStore("status", "partial")
          // non-blocking
          Promise.all([
            ...(args.continue ? [] : [sessionListPromise]),
            sdk.client.command.list().then((x) => setStore("command", reconcile(x.data ?? []))),
            sdk.client.lsp.status().then((x) => setStore("lsp", reconcile(x.data!))),
            sdk.client.mcp.status().then((x) => setStore("mcp", reconcile(x.data!))),
            sdk.client.experimental.resource.list().then((x) => setStore("mcp_resource", reconcile(x.data ?? {}))),
            sdk.client.formatter.status().then((x) => setStore("formatter", reconcile(x.data!))),
            sdk.client.session.status().then((x) => {
              setStore("session_status", reconcile(x.data!))
            }),
            sdk.client.provider.auth().then((x) => setStore("provider_auth", reconcile(x.data ?? {}))),
            sdk.client.vcs.get().then((x) => setStore("vcs", reconcile(x.data))),
            sdk.client.path.get().then((x) => setStore("path", reconcile(x.data!))),
          ]).then(() => {
            setStore("status", "complete")
          })
        })
        .catch(async (e) => {
          Log.Default.error("tui bootstrap failed", {
            error: e instanceof Error ? e.message : String(e),
            name: e instanceof Error ? e.name : undefined,
            stack: e instanceof Error ? e.stack : undefined,
          })
          await exit(e)
        })
    }

    onMount(() => {
      bootstrap()
    })

    const fullSyncedSessions = new Set<string>()
    const loadingGuard = new Set<string>()
    const result = {
      data: store,
      set: setStore,
      get status() {
        return store.status
      },
      get ready() {
        return store.status !== "loading"
      },
      session: {
        get(sessionID: string) {
          const match = Binary.search(store.session, sessionID, (s) => s.id)
          if (match.found) return store.session[match.index]
          return undefined
        },
        status(sessionID: string) {
          const session = result.session.get(sessionID)
          if (!session) return "idle"
          if (session.time.compacting) return "compacting"
          const messages = store.message[sessionID] ?? []
          const last = messages.at(-1)
          if (!last) return "idle"
          if (last.role === "user") return "working"
          return last.time.completed ? "idle" : "working"
        },
        async sync(sessionID: string) {
          if (fullSyncedSessions.has(sessionID)) return
          const [session, messages, todo, diff] = await Promise.all([
            sdk.client.session.get({ sessionID }, { throwOnError: true }),
            sdk.client.session.messages({ sessionID, limit: 100 }),
            sdk.client.session.todo({ sessionID }),
            sdk.client.session.diff({ sessionID }),
          ])
          const link = messages.response.headers.get("link") ?? ""
          const hasOlder = parseLinkHeader(link).prev !== undefined
          setStore(
            produce((draft) => {
              const match = Binary.search(draft.session, sessionID, (s) => s.id)
              if (match.found) draft.session[match.index] = session.data!
              if (!match.found) draft.session.splice(match.index, 0, session.data!)
              draft.todo[sessionID] = todo.data ?? []
              draft.message[sessionID] = messages.data!.map((x) => x.info)
              for (const message of messages.data!) {
                draft.part[message.info.id] = message.parts
              }
              draft.session_diff[sessionID] = diff.data ?? []
              draft.message_page[sessionID] = { hasOlder, hasNewer: false, loading: false, error: undefined }
            }),
          )
          fullSyncedSessions.add(sessionID)
        },
        async loadOlder(sessionID: string) {
          if (loadingGuard.has(sessionID)) return
          loadingGuard.add(sessionID)
          try {
            const page = store.message_page[sessionID]
            if (page?.loading || !page?.hasOlder) return

            const messages = store.message[sessionID] ?? []
            const oldest = messages.at(0)
            if (!oldest) return

            setStore("message_page", sessionID, { ...page, loading: true, loadingDirection: "older", error: undefined })

            const res = await sdk.client.session.messages(
              { sessionID, before: oldest.id, limit: 100 },
              { throwOnError: true },
            )
            const link = res.response.headers.get("link") ?? ""
            const hasOlder = parseLinkHeader(link).prev !== undefined
            setStore(
              produce((draft) => {
                const existing = draft.message[sessionID] ?? []
                for (const msg of res.data ?? []) {
                  const match = Binary.search(existing, msg.info.id, (m) => m.id)
                  if (!match.found) {
                    existing.splice(match.index, 0, msg.info)
                    draft.part[msg.info.id] = msg.parts
                  }
                }
                if (existing.length > MAX_LOADED_MESSAGES + EVICTION_CHUNK_SIZE) {
                  const evicted = existing.splice(-(existing.length - MAX_LOADED_MESSAGES))
                  for (const msg of evicted) delete draft.part[msg.id]
                  draft.message_page[sessionID] = { hasOlder, hasNewer: true, loading: false, error: undefined }
                } else {
                  draft.message_page[sessionID] = {
                    hasOlder,
                    hasNewer: draft.message_page[sessionID]?.hasNewer ?? false,
                    loading: false,
                    error: undefined,
                  }
                }
              }),
            )
          } catch (e) {
            const page = store.message_page[sessionID]
            setStore("message_page", sessionID, {
              hasOlder: page?.hasOlder ?? true,
              hasNewer: page?.hasNewer ?? false,
              loading: false,
              error: e instanceof Error ? e.message : String(e),
            })
          } finally {
            loadingGuard.delete(sessionID)
          }
        },
        async loadNewer(sessionID: string) {
          if (loadingGuard.has(sessionID)) return
          loadingGuard.add(sessionID)
          try {
            const page = store.message_page[sessionID]
            if (page?.loading || !page?.hasNewer) return

            const messages = store.message[sessionID] ?? []
            const newest = messages.at(-1)
            if (!newest) return

            setStore("message_page", sessionID, { ...page, loading: true, loadingDirection: "newer", error: undefined })

            const res = await sdk.client.session.messages(
              { sessionID, after: newest.id, limit: 100 },
              { throwOnError: true },
            )
            const link = res.response.headers.get("link") ?? ""
            const hasNewer = parseLinkHeader(link).next !== undefined
            setStore(
              produce((draft) => {
                const existing = draft.message[sessionID] ?? []
                for (const msg of res.data ?? []) {
                  const match = Binary.search(existing, msg.info.id, (m) => m.id)
                  if (!match.found) {
                    existing.splice(match.index, 0, msg.info)
                    draft.part[msg.info.id] = msg.parts
                  }
                }
                if (existing.length > MAX_LOADED_MESSAGES + EVICTION_CHUNK_SIZE) {
                  const evicted = existing.splice(0, existing.length - MAX_LOADED_MESSAGES)
                  for (const msg of evicted) delete draft.part[msg.id]
                  draft.message_page[sessionID] = { hasOlder: true, hasNewer, loading: false, error: undefined }
                } else {
                  draft.message_page[sessionID] = {
                    hasOlder: draft.message_page[sessionID]?.hasOlder ?? false,
                    hasNewer,
                    loading: false,
                    error: undefined,
                  }
                }
              }),
            )
          } catch (e) {
            const page = store.message_page[sessionID]
            setStore("message_page", sessionID, {
              hasOlder: page?.hasOlder ?? false,
              hasNewer: page?.hasNewer ?? true,
              loading: false,
              error: e instanceof Error ? e.message : String(e),
            })
          } finally {
            loadingGuard.delete(sessionID)
          }
        },
      },
      bootstrap,
    }
    return result
  },
})
