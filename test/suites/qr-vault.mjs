// Offline Scan and Save QR Vault: payload parsing (Wi-Fi, URL, vCard, safe scheme check),
// decoding real QR PNGs from photo upload (jsqr), creating Wi-Fi & link QR codes (qrcode),
// and saving/pinning/searching/displaying QR cards in on-device localStorage on phone (390px).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import QRCode from 'qrcode'
import { startKit, checks, sleep, browser, page, shot } from '../lib/harness.mjs'
import { parseQrPayload, buildWifiPayload } from '../../src/components/tools/qrVaultStore.js'

const { ok, done } = checks('qr-vault')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }

// Pure unit checks for payload parsing and safety (runs before browser).
await part('payload parser & scheme safety', async () => {
  const wifi = parseQrPayload('WIFI:T:WPA;S:Studio\\;5G;P:top\\:secret;;')
  ok(wifi.kind === 'wifi' && wifi.label === 'Studio;5G Wi-Fi' && wifi.fields.some((f) => f.k === 'Password' && f.v === 'top:secret' && f.secret),
    'parses escaped Wi-Fi QR payloads and marks password secret', wifi)

  const built = buildWifiPayload({ ssid: 'HomeNet', password: 'abc', auth: 'WPA', hidden: true })
  ok(built === 'WIFI:T:WPA;S:HomeNet;P:abc;H:true;;', 'builds valid standard Wi-Fi QR string', built)

  const url = parseQrPayload('https://boldbridge.ai/docs')
  ok(url.kind === 'url' && url.safeUrl === 'https://boldbridge.ai/docs', 'recognizes safe https URL', url)

  const xss = parseQrPayload('javascript:alert(1)')
  ok(xss.kind === 'text' && xss.safeUrl === null, 'never marks javascript: URL as clickable safeUrl', xss)

  const vc = parseQrPayload('BEGIN:VCARD\nVERSION:3.0\nFN:Ada Lovelace\nTEL:+14155550100\nEMAIL:ada@example.com\nEND:VCARD')
  ok(vc.kind === 'contact' && vc.label === 'Ada Lovelace' && vc.fields.length >= 3, 'parses vCard contact QR', vc)
})

const kit = await startKit('qr-vault')
const { b } = await browser()
const tmpPng = path.join(os.tmpdir(), `bridge-test-qr-${Date.now()}.png`)

try {
  await kit.api('/setup', { name: 'Tester' })
  // Generate a real scannable Wi-Fi QR PNG to test the photo-scan decoder end-to-end.
  await QRCode.toFile(tmpPng, 'WIFI:T:WPA;S:BridgeGuest;P:launch2026;;', { width: 400, margin: 2 })

  await part('phone UI: scan from photo, make Wi-Fi QR, save & pin in vault', async () => {
    const { ctx, p, errors } = await page(b, kit.url, { phone: true })
    await p.locator('.tabbar button', { hasText: 'Tools' }).click()
    await p.waitForSelector('.tl-tile', { timeout: 15000 })
    await p.locator('.tl-tile[data-tool="qr-vault"]').click()
    await p.waitForSelector('.qrv-tabs', { timeout: 10000 })

    // 1. Scan real QR PNG from photo input
    await p.locator('.qrv input[type="file"]').setInputFiles(tmpPng)
    await p.waitForSelector('[data-qr-decoded]', { timeout: 10000 })
    const decodedText = await p.locator('[data-qr-decoded]').innerText()
    ok(/BridgeGuest/.test(decodedText) && /••••••••/.test(decodedText) && !/launch2026/.test(decodedText.split('WIFI:')[0]),
      'scans QR from photo, shows Wi-Fi SSID and masks password by default', decodedText)

    // Save scanned QR to Vault
    await p.fill('.qrv-save-row input', 'Office Guest Wi-Fi')
    await p.locator('.qrv-save-row button', { hasText: 'Save to Vault' }).click()
    await sleep(200)

    // 2. Make a link QR & save it
    await p.locator('.qrv-tab', { hasText: 'Make' }).click()
    await p.fill('.qrv textarea', 'https://boldbridge.ai')
    await p.waitForSelector('.qrv-qr-stage img.tl-qr', { timeout: 10000 })
    await p.fill('.qrv-save-row input', 'Bold Bridge Site')
    await p.locator('.qrv-save-row button', { hasText: 'Save to Vault' }).click()
    await sleep(200)

    // 3. Saved Vault tab: shows 2 items, pin second item to top, tap to show scannable QR card
    await p.locator('.qrv-tab', { hasText: 'Saved' }).click()
    await p.waitForSelector('.qrv-item', { timeout: 5000 })
    const countBefore = await p.locator('.qrv-item').count()
    ok(countBefore === 2, 'Saved Vault shows both scanned and generated QR codes', countBefore)

    // Pin Office Guest Wi-Fi and verify it moves first
    await p.locator('.qrv-item', { hasText: 'Office Guest Wi-Fi' }).locator('button[aria-label="Pin"]').click()
    await sleep(150)
    const firstTitle = await p.locator('.qrv-item .qrv-item-title').first().innerText()
    ok(/Office Guest Wi-Fi/.test(firstTitle), 'pinning a saved QR moves it to the top of the vault', firstTitle)

    // Tap to display scannable QR card
    await p.locator('.qrv-item-main').first().click()
    await p.waitForSelector('.qrv-qr-stage img.tl-qr', { timeout: 10000 })
    await shot(p, 'phone-qr-vault-saved')

    // Search filters vault
    await p.fill('input[type="search"]', 'Bold Bridge')
    await sleep(120)
    const filteredCount = await p.locator('.qrv-item').count()
    ok(filteredCount === 1, 'search filters saved QR vault cleanly', filteredCount)

    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    ok(overflow <= 1, '390px: QR Vault has zero horizontal overflow', overflow)
    ok(!errors.length, 'no page errors in QR Vault', errors)
    await ctx.close()
  })
} finally {
  fs.rmSync(tmpPng, { force: true })
  await b.close()
  await kit.stop()
}

process.exit(done().fail ? 1 : 0)
