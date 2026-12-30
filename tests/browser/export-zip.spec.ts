import { expect, test, type Page } from "@playwright/test"
import JSZip from "jszip"
import { readFile } from "node:fs/promises"

const red = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
const blue = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC"

test.use({ viewport: { width: 390, height: 844 } })

test.beforeEach(async ({ page }) => {
  await page.goto("./")
  await page.getByLabel("Abrir arquivo", { exact: true }).setInputFiles({
    name: "cards.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify([
      { name: "Farol", image: red, extra: "A" },
      { name: "Porto", image: blue, extra: "B" }
    ]))
  })
  await page.getByRole("button", { name: "Criar 2 carta(s)" }).click()
  await expect(page.getByAltText("Prévia de Farol").first()).toBeVisible()
})

async function download(page: Page, name: string, filename: string) {
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name, exact: true }).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe(filename)
  return readFile(await file.path())
}

async function unpack(bytes: Buffer) {
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
  const names = Object.keys(zip.files)
  expect(names).toEqual(["carta_001.png", "carta_002.png"])
  return Promise.all(names.map(name => zip.file(name)!.async("nodebuffer")))
}

async function checkArtwork(page: Page, png: Buffer, rgba: number[]) {
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a")
  const info = await page.evaluate(async base64 => {
    const response = await fetch(`data:image/png;base64,${base64}`)
    const image = await createImageBitmap(await response.blob())
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")!
    // Sample inside the fantasy preset's artwork, away from text and frame.
    ctx.drawImage(image, 630, 600, 1, 1, 0, 0, 1, 1)
    const pixel = Array.from(ctx.getImageData(0, 0, 1, 1).data)
    const size = [image.width, image.height]
    // The title occupies (48,45)-(418,90) in the 2x export, above the artwork.
    canvas.width = 740
    canvas.height = 90
    ctx.drawImage(image, 96, 90, 740, 90, 0, 0, 740, 90)
    const title = canvas.toDataURL()
    image.close()
    return { size, pixel, title }
  }, png.toString("base64"))
  expect(info).toMatchObject({ size: [1260, 1760], pixel: rgba })
  return info.title
}

test("guided ZIP keeps the artwork in input order and agrees with the API", async ({ page }) => {
  const project = await page.evaluate(() => window.cardMaker!.getProject())
  expect(project.template.guided?.id).toBe("fantasy")
  expect(project.cards.map(card => card.extra)).toEqual(["A", "B"])
  const single = await download(page, "Baixar", "carta.png")
  const [first, second] = await unpack(await download(page, "Baixar todas", "cartas.zip"))
  expect(first.equals(single)).toBe(true)
  for (const [name, png] of [["Farol", first], ["Porto", second]] as const) {
    const preview = page.getByAltText(`Prévia de ${name}`).first()
    const src = await preview.getAttribute("src")
    expect(src === `data:image/png;base64,${png.toString("base64")}`, name).toBe(true)
  }
  const farol = await checkArtwork(page, first, [255, 0, 0, 255])
  const porto = await checkArtwork(page, second, [0, 0, 255, 255])
  expect(farol === porto, "the exported names must be distinct").toBe(false)

  const downloads: string[] = []
  page.on("download", file => downloads.push(file.suggestedFilename()))
  const api = await page.evaluate(async () => {
    const progress: number[][] = []
    const { blob, count } = await window.cardMaker!.exportCards({
      download: false, onProgress: (current, total) => progress.push([current, total])
    })
    return { count, progress, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) }
  })
  expect(api.count).toBe(2)
  expect(api.progress).toEqual([[0, 2], [1, 2], [2, 2]])
  const [a, b] = await unpack(Buffer.from(api.bytes))
  expect(a.equals(first)).toBe(true)
  expect(b.equals(second)).toBe(true)
  expect(downloads).toEqual([])
})

async function replaceSecondImage(page: Page, image: string) {
  const result = await page.evaluate(async url => {
    const api = window.cardMaker!
    const { cards } = api.getProject()
    cards[1].image = url
    return api.execute({ type: "setDataset", cards })
  }, image)
  expect(result.ok).toBe(true)
}

test("card 2 failure produces no partial ZIP and the same deck can be retried", async ({ page }) => {
  const missing = new URL("missing-card-2.png", page.url()).href
  await page.route(missing, route => route.abort())
  await replaceSecondImage(page, missing)
  const downloads: string[] = []
  page.on("download", file => downloads.push(file.suggestedFilename()))
  const exportAll = page.getByRole("button", { name: "Baixar todas" })
  await exportAll.click()
  await expect(page.getByRole("status").filter({ hasText: /Carta 2/ })).toBeVisible()
  await expect(exportAll).toBeEnabled()
  const failure = await page.evaluate(async () => {
    const progress: number[][] = []
    try {
      await window.cardMaker!.exportCards({
        download: false, onProgress: (current, total) => progress.push([current, total])
      })
    } catch (error) {
      return { error: String(error), progress }
    }
  })
  expect(failure).toEqual({ error: expect.stringMatching(/Carta 2/), progress: [[0, 2], [1, 2]] })
  expect(downloads).toEqual([])
  await replaceSecondImage(page, blue)
  const [first, second] = await unpack(await download(page, "Baixar todas", "cartas.zip"))
  await checkArtwork(page, first, [255, 0, 0, 255])
  await checkArtwork(page, second, [0, 0, 255, 255])
  expect(downloads).toEqual(["cartas.zip"])
})
