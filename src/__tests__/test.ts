import fs from "fs"
import os from "os"
import path from "path"
import { EventEmitter } from "events"
import { Context, PublicAPI, Query, WoxImage } from "@wox-launcher/wox-plugin"
import { plugin } from "../index"
import pluginManifest from "../../plugin.json"

const manifest = pluginManifest as { I18n: Record<string, Record<string, string>> }
const spawnMock = jest.fn()
const updateResultMock = jest.fn()

jest.mock("child_process", () => ({
  spawn: (...args: unknown[]) => spawnMock(...args)
}))

function createQuery(overrides: Partial<Query>): Query {
  return {
    Id: "1",
    Env: { ActiveWindowTitle: "", ActiveWindowPid: 0, ActiveBrowserUrl: "", ActiveWindowIcon: {} as WoxImage },
    RawQuery: "",
    Selection: { Type: "text", Text: "", FilePaths: [] },
    Type: "input",
    Search: "",
    TriggerKeyword: "ri",
    Command: "",
    IsGlobalQuery(): boolean {
      return false
    },
    ...overrides
  } as Query
}

beforeEach(async () => {
  spawnMock.mockReset()
  updateResultMock.mockReset()
  updateResultMock.mockResolvedValue(true)
  await plugin.init({} as Context, {
    PluginDirectory: process.cwd(),
    API: {
      Log: async () => undefined,
      GetTranslation: async (_ctx: Context, key: string) => manifest.I18n.zh_CN[key] || key,
      GetSetting: async () => "",
      Notify: async () => undefined,
      ShowToolbarMsg: async () => undefined,
      ClearToolbarMsg: async () => undefined,
      UpdateResult: updateResultMock
    } as unknown as PublicAPI
  })
})

test("prompts for images on an empty input query", async () => {
  const results = await plugin.query({} as Context, createQuery({ Type: "input", Search: " " }))

  expect(results).toEqual([{ Title: "拖动图片到这里进行压缩", Icon: { ImageType: "relative", ImageData: "images/app.svg" } }])
})

test("ignores non-empty input queries", async () => {
  const results = await plugin.query({} as Context, createQuery({ Type: "input", Search: "test" }))

  expect(results).toHaveLength(0)
})

test("returns no results when the selection has no supported image files", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wox-rimage-unsupported-test-"))
  const textPath = path.join(tempDir, "notes.txt")
  const directoryPath = path.join(tempDir, "directory.jpg")
  fs.writeFileSync(textPath, "text")
  fs.mkdirSync(directoryPath)

  for (const Selection of [
    { Type: "text" as const, Text: "hello", FilePaths: [] },
    { Type: "file" as const, Text: "", FilePaths: [] },
    { Type: "file" as const, Text: "", FilePaths: [textPath, directoryPath, path.join(tempDir, "missing.png")] }
  ]) {
    expect(await plugin.query({} as Context, createQuery({ Type: "selection", Selection }))).toEqual([])
  }
})

test("returns batch compression result for selected images", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wox-rimage-test-"))
  const jpgPath = path.join(tempDir, "photo.jpg")
  const pngPath = path.join(tempDir, "icon.png")
  const textPath = path.join(tempDir, "notes.txt")
  fs.writeFileSync(jpgPath, "jpeg")
  fs.writeFileSync(pngPath, "png")
  fs.writeFileSync(textPath, "text")

  const results = await plugin.query(
    {} as Context,
    createQuery({
      Type: "selection",
      Selection: { Type: "file", Text: "", FilePaths: [jpgPath, pngPath, textPath] }
    })
  )

  expect(results).toHaveLength(1)
  expect(results[0].Title).toBe("压缩 2 张图片")
  expect(results[0].SubTitle).toBeUndefined()
  expect(results[0].Preview?.PreviewType).toBe("list")
  expect(JSON.parse(results[0].Preview?.PreviewData || "{}")).toEqual({
    items: [
      { icon: { ImageType: "relative", ImageData: "images/app.svg" }, title: "photo.jpg", subtitle: "4 B", tails: [] },
      { icon: { ImageType: "relative", ImageData: "images/app.svg" }, title: "icon.png", subtitle: "3 B", tails: [] }
    ]
  })
  expect(results[0].Preview?.PreviewProperties).toEqual({
    文件: "2 文件",
    大小: "共 7 B"
  })
  expect(results[0].Tails).toBeUndefined()
  expect(results[0].Actions?.[0].Name).toBe("压缩图片")
  expect(results[0].Actions?.[0].IsDefault).toBe(true)
})

test("updates list preview while compressing selected images", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wox-rimage-preview-test-"))
  const firstPath = path.join(tempDir, "first.jpg")
  const secondPath = path.join(tempDir, "second.jpg")
  fs.writeFileSync(firstPath, "a".repeat(2048))
  fs.writeFileSync(secondPath, "b".repeat(2 * 1024 * 1024))

  spawnMock.mockImplementation((_binaryPath: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter }
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    setImmediate(() => {
      const targetPath = args[args.length - 1]
      fs.writeFileSync(targetPath, targetPath === firstPath ? "a".repeat(1024) : "b".repeat(1024 * 1024))
      child.emit("close", 0)
    })
    return child
  })

  const results = await plugin.query(
    {} as Context,
    createQuery({
      Type: "selection",
      Selection: { Type: "file", Text: "", FilePaths: [firstPath, secondPath] }
    })
  )
  const action = results[0].Actions?.[0] as {
    Action: (ctx: Context, actionContext: { ResultId: string; ResultActionId: string; ContextData: Record<string, string> }) => Promise<void>
    ContextData?: Record<string, string>
  }

  await action.Action({} as Context, {
    ResultId: "result",
    ResultActionId: "action",
    ContextData: action.ContextData || {}
  })

  expect(updateResultMock).toHaveBeenCalled()
  const firstUpdatePreview = JSON.parse(updateResultMock.mock.calls[0][1].Preview.PreviewData)
  expect(firstUpdatePreview.items[0].icon.ImageType).toBe("svg")
  expect(firstUpdatePreview.items[0].icon.ImageData).toBe(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#5da3ef" d="M12 2a10 10 0 1 0 10 10h-3a7 7 0 1 1-7-7z"/><circle cx="12" cy="12" r="3" fill="#dbeafe"/></svg>'
  )
  expect(firstUpdatePreview.items[0].subtitle).toBe("2.0 KB")

  const partialPreview = JSON.parse(updateResultMock.mock.calls[1][1].Preview.PreviewData)
  expect(partialPreview.items[0].subtitle).toBe("2.0 KB → 1.0 KB")
  expect(partialPreview.items[1].subtitle).toBe("2.0 MB")

  const finalUpdatePreview = JSON.parse(updateResultMock.mock.calls[updateResultMock.mock.calls.length - 1][1].Preview.PreviewData)
  expect(updateResultMock.mock.calls[0][1].Preview.PreviewProperties).toEqual({
    文件: "2 文件",
    大小: "共 2.0 MB"
  })
  expect(finalUpdatePreview.items[0].icon.ImageType).toBe("svg")
  expect(finalUpdatePreview.items[0].icon.ImageData).toContain('<path d="m8 12 3 3 5-6"/>')
  expect(finalUpdatePreview.items[0].subtitle).toBe("2.0 KB → 1.0 KB")
  expect(finalUpdatePreview.items[0].tails).toEqual([{ Type: "text", Text: "-50%", TextCategory: "danger" }])
  expect(finalUpdatePreview.items[1].icon.ImageType).toBe("svg")
  expect(finalUpdatePreview.items[1].icon.ImageData).toContain('<path d="m8 12 3 3 5-6"/>')
  expect(finalUpdatePreview.items[1].subtitle).toBe("2.0 MB → 1.0 MB")
  expect(finalUpdatePreview.items[1].tails).toEqual([{ Type: "text", Text: "-50%", TextCategory: "danger" }])
})

test("keeps zh_CN and en_US translation keys aligned", () => {
  expect(Object.keys(manifest.I18n.zh_CN).sort()).toEqual(Object.keys(manifest.I18n.en_US).sort())
})

test("passes per-run form values and persistent settings to rimage", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wox-rimage-settings-test-"))
  const jpgPath = path.join(tempDir, "photo.jpg")
  fs.writeFileSync(jpgPath, "jpeg")

  const settings: Record<string, string> = {
    strip_metadata: "true",
    threads: "4",
    jpeg_quality: "22"
  }

  await plugin.init({} as Context, {
    PluginDirectory: process.cwd(),
    API: {
      Log: async () => undefined,
      GetTranslation: async (_ctx: Context, key: string) => manifest.I18n.zh_CN[key] || key,
      GetSetting: async (_ctx: Context, key: string) => settings[key] || "",
      Notify: async () => undefined,
      ShowToolbarMsg: async () => undefined,
      ClearToolbarMsg: async () => undefined
    } as unknown as PublicAPI
  })

  spawnMock.mockImplementation(() => {
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter }
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    setImmediate(() => child.emit("close", 0))
    return child
  })

  const results = await plugin.query(
    {} as Context,
    createQuery({
      Type: "selection",
      Selection: { Type: "file", Text: "", FilePaths: [jpgPath] }
    })
  )
  const action = results[0].Actions?.[1]
  if (!action || action.Type !== "form") throw new Error("Missing form action")
  expect(action.Form.map(field => (field.Value as { Key: string }).Key)).toEqual(["resize", "jpeg_quality"])
  await action.OnSubmit({} as Context, {
    ResultId: "result",
    ResultActionId: "action",
    ContextData: action.ContextData || {},
    Values: { resize: "1000w", jpeg_quality: "68" }
  })

  expect(spawnMock).toHaveBeenCalledTimes(1)
  expect(spawnMock.mock.calls[0][1]).toEqual(["mozjpeg", "--quiet", "--no-progress", "-x", "--resize", "1000w", "--quality", "68", jpgPath])
})

test("shows only applicable quality fields and rejects invalid quality before writing", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wox-rimage-form-test-"))
  const files = ["a.png", "b.webp", "c.avif"].map(name => path.join(tempDir, name))
  files.forEach(file => fs.writeFileSync(file, "original"))
  const notify = jest.fn()
  await plugin.init({} as Context, {
    PluginDirectory: process.cwd(),
    API: {
      Log: async () => undefined,
      GetTranslation: async (_ctx: Context, key: string) => manifest.I18n.zh_CN[key] || key,
      Notify: notify
    } as unknown as PublicAPI
  })
  const results = await plugin.query(
    {} as Context,
    createQuery({
      Type: "selection",
      Selection: { Type: "file", Text: "", FilePaths: files }
    })
  )
  const action = results[0].Actions?.[1]
  if (!action || action.Type !== "form") throw new Error("Missing form action")
  expect(action.Form.map(field => (field.Value as { Key: string }).Key)).toEqual(["resize", "webp_quality", "avif_quality"])
  await action.OnSubmit({} as Context, {
    ResultId: "result",
    ResultActionId: "action",
    ContextData: action.ContextData || {},
    Values: { resize: "", webp_quality: "101", avif_quality: "50" }
  })
  expect(spawnMock).not.toHaveBeenCalled()
  expect(notify).toHaveBeenCalledWith(expect.anything(), "质量必须是 0 到 100 的整数")
  files.forEach(file => expect(fs.readFileSync(file, "utf8")).toBe("original"))
})

test("compresses sibling copies when replace original is disabled", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wox-rimage-copy-test-"))
  const jpgPath = path.join(tempDir, "photo.jpg")
  const compressedPath = path.join(tempDir, "compress_photo.jpg")
  fs.writeFileSync(jpgPath, "original jpeg")

  await plugin.init({} as Context, {
    PluginDirectory: process.cwd(),
    API: {
      Log: async () => undefined,
      GetTranslation: async (_ctx: Context, key: string) => manifest.I18n.zh_CN[key] || key,
      GetSetting: async (_ctx: Context, key: string) => (key === "replace_original" ? "false" : ""),
      Notify: async () => undefined,
      ShowToolbarMsg: async () => undefined,
      ClearToolbarMsg: async () => undefined
    } as unknown as PublicAPI
  })

  spawnMock.mockImplementation((_binaryPath: string, args: string[]) => {
    const child = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter }
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    setImmediate(() => {
      fs.writeFileSync(args[args.length - 1], "compressed jpeg")
      child.emit("close", 0)
    })
    return child
  })

  const results = await plugin.query(
    {} as Context,
    createQuery({
      Type: "selection",
      Selection: { Type: "file", Text: "", FilePaths: [jpgPath] }
    })
  )
  const action = results[0].Actions?.[0] as {
    Action: (ctx: Context, actionContext: { ResultId: string; ResultActionId: string; ContextData: Record<string, string> }) => Promise<void>
    ContextData?: Record<string, string>
  }
  await action.Action({} as Context, {
    ResultId: "result",
    ResultActionId: "action",
    ContextData: action.ContextData || {}
  })

  expect(results[0].Preview?.PreviewProperties).toMatchObject({
    文件: "1 文件",
    大小: "共 13 B"
  })
  expect(spawnMock.mock.calls[0][1][spawnMock.mock.calls[0][1].length - 1]).toBe(compressedPath)
  expect(fs.readFileSync(jpgPath, "utf-8")).toBe("original jpeg")
  expect(fs.readFileSync(compressedPath, "utf-8")).toBe("compressed jpeg")
})
