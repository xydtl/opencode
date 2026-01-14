import { describe, expect, test } from "bun:test"
import path from "path"
import { Elicitation } from "../../src/mcp/elicitation"
import { Instance } from "../../src/project/instance"
import { Server } from "../../src/server/server"
import type { ElicitRequest } from "@modelcontextprotocol/sdk/types.js"

const projectRoot = path.join(__dirname, "../..")

// Helper to create a valid ElicitRequest
function createElicitRequest(message: string = "Test message"): ElicitRequest {
  return {
    method: "elicitation/create",
    params: {
      message,
      requestedSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            title: "Name",
          },
        },
        required: ["name"],
      },
    },
  }
}

describe("mcp.elicitation.list endpoint", () => {
  test("should return 200 with empty array when no pending", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation", {
          method: "GET",
        })

        expect(response.status).toBe(200)
        const body = await response.json()
        expect(body).toEqual([])
      },
    })
  })

  test("should return 200 with pending elicitations", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        // Create a pending elicitation
        Elicitation.handle("test-server", createElicitRequest("Test message"))

        const app = Server.App()
        const response = await app.request("/mcp/elicitation", {
          method: "GET",
        })

        expect(response.status).toBe(200)
        const body = (await response.json()) as Elicitation.Request[]
        expect(body.length).toBe(1)
        expect(body[0].message).toBe("Test message")
        expect(body[0].serverName).toBe("test-server")
      },
    })
  })
})

describe("mcp.elicitation.reply endpoint", () => {
  test("should return 200 when replying to pending elicitation", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        // Create a pending elicitation
        const handlePromise = Elicitation.handle("test-server", createElicitRequest())
        const pending = await Elicitation.list()
        const id = pending[0].id

        const app = Server.App()
        const response = await app.request(`/mcp/elicitation/${id}/reply`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: { name: "Test User" } }),
        })

        expect(response.status).toBe(200)
        const body = await response.json()
        expect(body).toBe(true)

        // Verify the handle promise resolved
        const result = await handlePromise
        expect(result.action).toBe("accept")
        expect(result.content).toEqual({ name: "Test User" })
      },
    })
  })

  test("should return 200 even for unknown elicitation id", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation/elicitation_unknown/reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: { name: "Test" } }),
        })

        // Currently returns 200 even for unknown (logs warning but doesn't error)
        expect(response.status).toBe(200)
      },
    })
  })

  test("should return 400 for invalid content", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation/elicitation_test/reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "invalid" }), // Should be object
        })

        expect(response.status).toBe(400)
      },
    })
  })

  test("should return 400 for missing content", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation/elicitation_test/reply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        })

        expect(response.status).toBe(400)
      },
    })
  })
})

describe("mcp.elicitation.reject endpoint", () => {
  test("should return 200 when rejecting with decline action", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        // Create a pending elicitation
        const handlePromise = Elicitation.handle("test-server", createElicitRequest())
        const pending = await Elicitation.list()
        const id = pending[0].id

        const app = Server.App()
        const response = await app.request(`/mcp/elicitation/${id}/reject`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "decline" }),
        })

        expect(response.status).toBe(200)
        const body = await response.json()
        expect(body).toBe(true)

        // Verify the handle promise resolved with decline
        const result = await handlePromise
        expect(result.action).toBe("decline")
      },
    })
  })

  test("should return 200 when rejecting with cancel action", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        // Create a pending elicitation
        const handlePromise = Elicitation.handle("test-server", createElicitRequest())
        const pending = await Elicitation.list()
        const id = pending[0].id

        const app = Server.App()
        const response = await app.request(`/mcp/elicitation/${id}/reject`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel" }),
        })

        expect(response.status).toBe(200)

        // Verify the handle promise resolved with cancel
        const result = await handlePromise
        expect(result.action).toBe("cancel")
      },
    })
  })

  test("should return 200 even for unknown elicitation id", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation/elicitation_unknown/reject", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "cancel" }),
        })

        // Currently returns 200 even for unknown (logs warning but doesn't error)
        expect(response.status).toBe(200)
      },
    })
  })

  test("should return 400 for invalid action", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation/elicitation_test/reject", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "invalid" }),
        })

        expect(response.status).toBe(400)
      },
    })
  })

  test("should return 400 for missing action", async () => {
    await Instance.provide({
      directory: projectRoot,
      fn: async () => {
        const app = Server.App()
        const response = await app.request("/mcp/elicitation/elicitation_test/reject", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        })

        expect(response.status).toBe(400)
      },
    })
  })
})
