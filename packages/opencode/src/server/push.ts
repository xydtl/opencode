import { Hono } from "hono"
import { describeRoute, resolver, validator } from "hono-openapi"
import z from "zod"
import { Log } from "../util/log"

const log = Log.create({ service: "push" })

// Web Push subscription schema
const PushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string(),
    auth: z.string(),
  }),
})

type PushSubscription = z.infer<typeof PushSubscriptionSchema>

// In-memory subscription store (per server instance)
const subscriptions = new Map<string, PushSubscription>()

export function getSubscriptionCount() {
  return subscriptions.size
}

export function getSubscriptions() {
  return Array.from(subscriptions.values())
}

export const PushRoute = new Hono()
  .post(
    "/subscribe",
    describeRoute({
      summary: "Subscribe to push notifications",
      description: "Register a push subscription for Web Push notifications",
      operationId: "push.subscribe",
      responses: {
        200: {
          description: "Subscription registered",
          content: {
            "application/json": {
              schema: resolver(z.object({ success: z.boolean() })),
            },
          },
        },
      },
    }),
    validator("json", PushSubscriptionSchema),
    async (c) => {
      const subscription = c.req.valid("json")
      // Use endpoint hash as unique ID
      const id = btoa(subscription.endpoint).slice(0, 32)
      subscriptions.set(id, subscription)
      log.info("push subscription added", { id, total: subscriptions.size })
      return c.json({ success: true })
    },
  )
  .post(
    "/unsubscribe",
    describeRoute({
      summary: "Unsubscribe from push notifications",
      description: "Remove a push subscription",
      operationId: "push.unsubscribe",
      responses: {
        200: {
          description: "Subscription removed",
          content: {
            "application/json": {
              schema: resolver(z.object({ success: z.boolean() })),
            },
          },
        },
      },
    }),
    validator("json", z.object({ endpoint: z.string().url() })),
    async (c) => {
      const { endpoint } = c.req.valid("json")
      const id = btoa(endpoint).slice(0, 32)
      const deleted = subscriptions.delete(id)
      log.info("push subscription removed", { id, deleted, total: subscriptions.size })
      return c.json({ success: true })
    },
  )
