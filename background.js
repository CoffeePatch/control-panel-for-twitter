import { get, SERVER_ORIGIN, set } from './shared/settings.js'
import { initSettingsSync, startSync } from './shared/settings-background.js'
import { isObject } from './shared/settings-schema.js'
import { crossesVersionThreshold } from './shared/version.js'

import { runSettingsMigrations, scheduleSettingsMigrations } from './migrations.js'

//#region Constants
const DISABLED_ICONS = {
  16: 'icons/icon16-disabled.png',
  32: 'icons/icon32-disabled.png',
  48: 'icons/icon48-disabled.png',
  64: 'icons/icon64-disabled.png',
  96: 'icons/icon96-disabled.png',
  128: 'icons/icon128-disabled.png',
}
const ENABLED_ICONS = {
  16: 'icons/icon16.png',
  32: 'icons/icon32.png',
  48: 'icons/icon48.png',
  64: 'icons/icon64.png',
  96: 'icons/icon96.png',
  128: 'icons/icon128.png',
}
const IS_PRO = Number(chrome.runtime.getManifest().version.split('.')[0]) >= 5
const IS_SAFARI = location.protocol.startsWith('safari-web-extension:')
//#endregion

//#region Functions
function updateToolbarIcon(enabled) {
  const title = chrome.i18n.getMessage(enabled ? 'extensionName' : 'extensionNameDisabled')
  if (chrome.runtime.getManifest().manifest_version == 3) {
    chrome.action.setTitle({ title })
    if (!IS_SAFARI) {
      chrome.action.setIcon({ path: enabled ? ENABLED_ICONS : DISABLED_ICONS })
    } else {
      chrome.action.setBadgeText({ text: enabled ? '' : '⏻' })
    }
  } else {
    chrome.browserAction.setTitle({ title })
    chrome.browserAction.setIcon({ path: enabled ? ENABLED_ICONS : DISABLED_ICONS })
  }
}
//#endregion

//#region Main
let startupTask = Promise.resolve()
let migrationsCompletedThisStartup = false

/** @param {chrome.runtime.InstalledDetails} [details] */
function main(details) {
  const task = startupTask.then(async () => {
    const currentVersion = chrome.runtime.getManifest().version
    if (details?.reason == 'install') {
      const { settings } = await get('settings')
      if (!isObject(settings)) await set({ settings: {} })
    } else if (details?.reason == 'update' && !migrationsCompletedThisStartup) {
      await scheduleSettingsMigrations(details.previousVersion, currentVersion)
    }
    if (await runSettingsMigrations(currentVersion)) migrationsCompletedThisStartup = true
    const { pendingStorageMigration } = await get('pendingStorageMigration')
    if (pendingStorageMigration) return
    if (IS_PRO) await startSync()
  })
  startupTask = task.catch(() => {})
  return task
}

initSettingsSync({ apiBase: SERVER_ORIGIN, proEnabled: IS_PRO })
const startup = main().catch((error) => {
  console.error('[background]', error)
})

chrome.storage.local.get({ enabled: true }, ({ enabled }) => {
  updateToolbarIcon(enabled)
})

chrome.runtime.onInstalled.addListener((details) => {
  const startup = main(details)
  startup.catch((error) => console.error('[background]', error))
  if (details.reason == 'install') {
    chrome.tabs.create({
      url: 'https://soitis.dev/control-panel-for-twitter/welcome',
    })
  } else if (details.reason == 'update') {
    const previous = details.previousVersion
    const current = chrome.runtime.getManifest().version
    const significantVersions = [crossesVersionThreshold(previous, current, '5') && '5'].filter(
      Boolean,
    )
    if (significantVersions.length > 0) {
      chrome.tabs.create({
        url: `https://soitis.dev/control-panel-for-twitter/updated?version=${significantVersions[0]}`,
        active: false,
      })
    }
  }
  return startup
})

chrome.runtime.onStartup.addListener(() => {
  // Wake the background at browser startup without running main() twice
  return startup
})

chrome.storage.local.onChanged.addListener((changes) => {
  if (changes.enabled) {
    updateToolbarIcon(changes.enabled.newValue)
  }
})

// Listen for download requests, tab opening, and reverse search from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'DOWNLOAD_MEDIA') {
    handleDownloadMedia(message, sendResponse, sender)
    return true
  }
  if (message?.type === 'OPEN_TAB') {
    handleOpenTab(message, sender)
  }
  if (message?.type === 'REVERSE_SEARCH') {
    handleReverseSearch(message, sender.tab)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => {
        console.error('[CPFT] Reverse search failed:', err)
        sendResponse({ ok: false, error: String(err) })
      })
    return true
  }
  if (message?.type === 'GET_REVERSE_SEARCH_FRAME') {
    const entry = pendingFrameUploads.get(message.id) || null
    if (entry) {
      entry.readsRemaining -= 1
      if (entry.readsRemaining <= 0) pendingFrameUploads.delete(message.id)
    }
    sendResponse(entry ? { frameDataUrl: entry.frameDataUrl } : null)
    return false
  }
})

/** @type {Map<string, { frameDataUrl: string, readsRemaining: number, createdAt: number }>} */
const pendingFrameUploads = new Map()

function storePendingFrame(frameDataUrl, count) {
  const now = Date.now()
  for (const [k, v] of pendingFrameUploads.entries()) {
    if (now - v.createdAt > 60000) pendingFrameUploads.delete(k)
  }
  const id = `${now}-${Math.random().toString(36).slice(2, 10)}`
  pendingFrameUploads.set(id, { frameDataUrl, readsRemaining: count, createdAt: now })
  return id
}

//#region Reverse Image / Video-Frame Search
const CONTEXT_MENU_PARENT_ID = 'cpft-reverse-search-parent'
const CONTEXT_MENU_LENS_ID = 'cpft-search-lens'
const CONTEXT_MENU_YANDEX_ID = 'cpft-search-yandex'
const CONTEXT_MENU_BOTH_ID = 'cpft-search-both'
const TWITTER_URL_PATTERNS = ['https://x.com/*', 'https://twitter.com/*']

function registerContextMenus() {
  if (!chrome.contextMenus) return
  chrome.contextMenus.removeAll(() => {
    if (chrome.runtime.lastError) return
    chrome.contextMenus.create({
      id: CONTEXT_MENU_PARENT_ID,
      title: 'Reverse Search (Google Lens / Yandex)',
      contexts: ['image', 'video', 'page', 'link'],
      documentUrlPatterns: TWITTER_URL_PATTERNS,
    })
    chrome.contextMenus.create({
      id: CONTEXT_MENU_LENS_ID,
      parentId: CONTEXT_MENU_PARENT_ID,
      title: 'Search with Google Lens',
      contexts: ['image', 'video', 'page', 'link'],
      documentUrlPatterns: TWITTER_URL_PATTERNS,
    })
    chrome.contextMenus.create({
      id: CONTEXT_MENU_YANDEX_ID,
      parentId: CONTEXT_MENU_PARENT_ID,
      title: 'Search with Yandex Images',
      contexts: ['image', 'video', 'page', 'link'],
      documentUrlPatterns: TWITTER_URL_PATTERNS,
    })
    chrome.contextMenus.create({
      id: CONTEXT_MENU_BOTH_ID,
      parentId: CONTEXT_MENU_PARENT_ID,
      title: 'Search with both',
      contexts: ['image', 'video', 'page', 'link'],
      documentUrlPatterns: TWITTER_URL_PATTERNS,
    })
  })
}

registerContextMenus()

if (chrome.contextMenus?.onClicked) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    let provider = null
    if (info.menuItemId === CONTEXT_MENU_LENS_ID) provider = 'lens'
    else if (info.menuItemId === CONTEXT_MENU_YANDEX_ID) provider = 'yandex'
    else if (info.menuItemId === CONTEXT_MENU_BOTH_ID) provider = 'both'
    if (!provider || !tab?.id) return

    chrome.tabs.sendMessage(tab.id, { type: 'GET_LAST_CONTEXT_MEDIA' }, (media) => {
      if (chrome.runtime.lastError || !media) {
        if (info.srcUrl && info.mediaType === 'image') {
          handleReverseSearch(
            { provider, targetType: 'image', imageUrl: upgradeTwimgUrl(info.srcUrl) },
            tab,
          ).catch((err) => console.error('[CPFT] Context menu reverse search error:', err))
        }
        return
      }
      handleReverseSearch(
        {
          provider,
          targetType: media.type,
          imageUrl: media.imageUrl || (info.srcUrl ? upgradeTwimgUrl(info.srcUrl) : null),
          frameResult: media.frameResult || null,
          rect: media.rect || null,
          dpr: media.dpr || 1,
        },
        tab,
      ).catch((err) => console.error('[CPFT] Context menu reverse search error:', err))
    })
  })
}

function upgradeTwimgUrl(rawUrl) {
  try {
    const u = new URL(rawUrl)
    if (u.hostname === 'pbs.twimg.com' && u.pathname.startsWith('/media/')) {
      u.searchParams.set('name', 'orig')
      return u.toString()
    }
  } catch {}
  return rawUrl
}

async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl)
  return await res.blob()
}

async function cropVisibleTabToBlob(tab, rect, dpr = 1) {
  const screenshotDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
  if (typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
    const res = await fetch(screenshotDataUrl)
    const blob = await res.blob()
    const bitmap = await createImageBitmap(blob)
    const sx = Math.max(0, Math.round(rect.left * dpr))
    const sy = Math.max(0, Math.round(rect.top * dpr))
    const sw = Math.min(bitmap.width - sx, Math.round(rect.width * dpr))
    const sh = Math.min(bitmap.height - sy, Math.round(rect.height * dpr))
    if (sw <= 0 || sh <= 0) {
      bitmap.close()
      throw new Error('Invalid crop dimensions')
    }
    const canvas = new OffscreenCanvas(sw, sh)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      throw new Error('OffscreenCanvas 2D context unavailable')
    }
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh)
    bitmap.close()
    return await canvas.convertToBlob({ type: 'image/png' })
  }

  // Fallback to content script canvas cropping (e.g. MV2 environments without OffscreenCanvas)
  const cropped = await new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(
      tab.id,
      { type: 'CROP_VISIBLE_TAB_FRAME', dataUrl: screenshotDataUrl, rect, dpr },
      (resp) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message))
        } else if (!resp?.ok || !resp.dataUrl) {
          reject(new Error(resp?.reason || 'Content script crop failed'))
        } else {
          resolve(resp.dataUrl)
        }
      },
    )
  })
  return await dataUrlToBlob(cropped)
}

function openResultTab(url, openerTab) {
  /** @type {chrome.tabs.CreateProperties} */
  const props = { url, active: true }
  if (openerTab?.id) props.openerTabId = openerTab.id
  chrome.tabs.create(props)
}

async function handleReverseSearch(message, tab) {
  const { provider, targetType, imageUrl, frameResult, rect, dpr } = message
  const useLens = provider === 'lens' || provider === 'both'
  const useYandex = provider === 'yandex' || provider === 'both'
  if (!useLens && !useYandex) return

  if (targetType === 'image' && imageUrl) {
    const cleanUrl = upgradeTwimgUrl(imageUrl)
    if (useLens) {
      openResultTab(`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(cleanUrl)}`, tab)
    }
    if (useYandex) {
      openResultTab(
        `https://yandex.com/images/search?rpt=imageview&url=${encodeURIComponent(cleanUrl)}`,
        tab,
      )
    }
    return
  }

  if (targetType === 'video') {
    let frameDataUrl = null
    if (frameResult?.ok && frameResult.dataUrl) {
      frameDataUrl = frameResult.dataUrl
    } else if (rect && tab?.id) {
      const croppedBlob = await cropVisibleTabToBlob(tab, rect, dpr || 1)
      frameDataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('Failed to read cropped frame'))
        reader.readAsDataURL(croppedBlob)
      })
    }
    if (!frameDataUrl) {
      throw new Error('Could not capture video frame via canvas or tab screenshot')
    }

    const providers = []
    if (useLens) providers.push('lens')
    if (useYandex) providers.push('yandex')
    const id = storePendingFrame(frameDataUrl, providers.length)
    for (const p of providers) {
      const url = chrome.runtime.getURL(
        `reverse-search.html?id=${encodeURIComponent(id)}&provider=${encodeURIComponent(p)}`,
      )
      openResultTab(url, tab)
    }
  }
}
//#endregion

function handleOpenTab(message, sender) {
  const { url, active = false } = message
  if (typeof url !== 'string' || (!url.startsWith('https://') && !url.startsWith('http://'))) {
    return
  }
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (
      host !== 'twitter.com' &&
      !host.endsWith('.twitter.com') &&
      host !== 'x.com' &&
      !host.endsWith('.x.com')
    ) {
      console.warn('[CPFT] Unauthorized open tab host:', host)
      return
    }
    /** @type {chrome.tabs.CreateProperties} */
    const createProperties = { url, active: Boolean(active) }
    if (sender?.tab?.id) {
      createProperties.openerTabId = sender.tab.id
    }
    chrome.tabs.create(createProperties)
  } catch (e) {
    console.error('[CPFT] Error opening tab:', e)
  }
}

// Pending downloads tracking for filename determination enforcement
/**
 * @typedef {Object} PendingDownloadEntry
 * @property {string} url
 * @property {string} fullPath
 * @property {number} timestamp
 * @property {(response: any) => void} sendResponse
 * @property {boolean} responded
 * @property {string} [requestId]
 * @property {number} [tabId]
 * @property {number} [downloadId]
 * @property {boolean} [determined]
 * @property {boolean} [timedOut]
 * @property {any} [watchdogTimer]
 */

/** @type {Map<string, { inFlight: PendingDownloadEntry | null, timedOut: PendingDownloadEntry[], queue: PendingDownloadEntry[] }>} */
const downloadQueuesByUrl = new Map()

/** @type {Map<number, { requestId?: string, tabId?: number, url: string }>} */
const trackedDownloadsById = new Map()
/** @type {Map<number, { status: 'complete' | 'interrupted', error?: string, url?: string }>} */
const earlyTerminalById = new Map()
/** @type {Set<number>} */
const settledDownloadIds = new Set()
const SESSION_DOWNLOADS_KEY = 'cpftActiveDownloads'

function hasSessionStorage() {
  return (
    typeof chrome !== 'undefined' &&
    typeof chrome.storage?.session?.get === 'function' &&
    typeof chrome.storage?.session?.set === 'function'
  )
}

/** @param {number} downloadId @param {{ requestId?: string, tabId?: number, url: string }} info */
function trackActiveDownload(downloadId, info) {
  trackedDownloadsById.set(downloadId, info)
  if (!hasSessionStorage()) return
  try {
    chrome.storage.session.get(SESSION_DOWNLOADS_KEY, (data) => {
      if (chrome.runtime?.lastError) return
      const current =
        data && typeof data[SESSION_DOWNLOADS_KEY] === 'object' && data[SESSION_DOWNLOADS_KEY]
          ? { ...data[SESSION_DOWNLOADS_KEY] }
          : {}
      current[String(downloadId)] = info
      chrome.storage.session.set({ [SESSION_DOWNLOADS_KEY]: current }, () => {
        void chrome.runtime?.lastError
      })
    })
  } catch {}
}

/** @param {number} downloadId @returns {Promise<{ requestId?: string, tabId?: number, url: string } | null>} */
function takeTrackedDownload(downloadId) {
  const inMem = trackedDownloadsById.get(downloadId) || null
  trackedDownloadsById.delete(downloadId)
  if (!hasSessionStorage()) {
    return Promise.resolve(inMem)
  }
  return new Promise((resolve) => {
    try {
      chrome.storage.session.get(SESSION_DOWNLOADS_KEY, (data) => {
        if (chrome.runtime?.lastError) {
          resolve(inMem)
          return
        }
        const current =
          data && typeof data[SESSION_DOWNLOADS_KEY] === 'object' && data[SESSION_DOWNLOADS_KEY]
            ? { ...data[SESSION_DOWNLOADS_KEY] }
            : null
        const stored = current ? current[String(downloadId)] || null : null
        if (current && Object.hasOwn(current, String(downloadId))) {
          delete current[String(downloadId)]
          chrome.storage.session.set({ [SESSION_DOWNLOADS_KEY]: current }, () => {
            void chrome.runtime?.lastError
          })
        }
        resolve(inMem || stored)
      })
    } catch {
      resolve(inMem)
    }
  })
}

function markDownloadSettled(downloadId) {
  if (settledDownloadIds.size >= 500) {
    const oldest = settledDownloadIds.values().next().value
    if (oldest !== undefined) settledDownloadIds.delete(oldest)
  }
  settledDownloadIds.add(downloadId)
}

/**
 * @param {number | undefined} tabId
 * @param {{ downloadId: number, requestId?: string, url: string, status: 'complete' | 'interrupted', error?: string }} payload
 */
function notifyTabDownloadStatus(tabId, payload) {
  if (typeof tabId !== 'number' || typeof chrome === 'undefined') return
  if (typeof chrome.tabs?.sendMessage !== 'function') return
  try {
    chrome.tabs.sendMessage(tabId, { type: 'DOWNLOAD_STATUS', ...payload }, () => {
      void chrome.runtime?.lastError
    })
  } catch {}
}

/** How long a request may wait for the browser before it is failed. */
const PENDING_DOWNLOAD_TIMEOUT_MS = 60000

/**
 * File naming is only applied when the browser can veto/suggest a filename.
 * Without that signal the request settles as soon as it is accepted, and
 * tracking download ids would only leak memory.
 * @type {Map<number, PendingDownloadEntry>}
 */
const pendingDownloadsById = new Map()

const hasOnDeterminingFilenameSupport =
  typeof chrome !== 'undefined' &&
  typeof chrome.downloads?.onDeterminingFilename?.addListener === 'function'

/**
 * Settles a request exactly once, so a pruned or timed-out entry can no longer
 * look like a completed transfer to the caller.
 * @param {PendingDownloadEntry} entry
 * @param {{success: boolean, downloadId?: number, error?: string}} response
 */
function respondToEntry(entry, response) {
  if (entry.responded) return
  entry.responded = true
  try {
    entry.sendResponse(response)
  } catch (error) {
    console.error('[CPFT] Error settling download request:', error)
  }
}

/**
 * Fails queued requests which outlived the wait window. Callers waiting on a
 * response must never be dropped silently.
 * @param {PendingDownloadEntry[]} entries
 */
function failExpiredEntries(entries) {
  for (const entry of entries) {
    respondToEntry(entry, { success: false, error: 'Download request expired' })
  }
}

/**
 * Drops and fails the entries that outlived the wait window, so a caller
 * waiting on a response is never left unanswered.
 * @param {PendingDownloadEntry[]} entries
 * @param {number} now
 * @returns {PendingDownloadEntry[]} the entries still waiting
 */
function pruneExpiredEntries(entries, now) {
  const expired = entries.filter((entry) => now - entry.timestamp >= PENDING_DOWNLOAD_TIMEOUT_MS)
  failExpiredEntries(expired)
  return entries.filter((entry) => now - entry.timestamp < PENDING_DOWNLOAD_TIMEOUT_MS)
}

function cleanupStalePendingDownloads() {
  const now = Date.now()
  for (const [url, urlState] of downloadQueuesByUrl.entries()) {
    if (urlState.inFlight && now - urlState.inFlight.timestamp >= PENDING_DOWNLOAD_TIMEOUT_MS) {
      if (urlState.inFlight.watchdogTimer) clearTimeout(urlState.inFlight.watchdogTimer)
      respondToEntry(urlState.inFlight, { success: false, error: 'Download request expired' })
      urlState.inFlight = null
    }
    if (urlState.timedOut) urlState.timedOut = pruneExpiredEntries(urlState.timedOut, now)
    urlState.queue = pruneExpiredEntries(urlState.queue, now)
    if (
      !urlState.inFlight &&
      (!urlState.timedOut || urlState.timedOut.length === 0) &&
      urlState.queue.length === 0
    ) {
      downloadQueuesByUrl.delete(url)
    }
  }
  for (const [id, entry] of pendingDownloadsById.entries()) {
    if (now - entry.timestamp >= PENDING_DOWNLOAD_TIMEOUT_MS) {
      pendingDownloadsById.delete(id)
    }
  }
}

function advanceUrlQueue(url, completedEntry) {
  const urlState = downloadQueuesByUrl.get(url)
  if (!urlState) return

  if (completedEntry) {
    if (urlState.inFlight === completedEntry) {
      urlState.inFlight = null
    } else if (urlState.timedOut) {
      const idx = urlState.timedOut.indexOf(completedEntry)
      if (idx !== -1) {
        urlState.timedOut.splice(idx, 1)
      }
    }
  } else {
    urlState.inFlight = null
  }

  if (!urlState.inFlight && urlState.queue.length > 0) {
    const nextEntry = urlState.queue.shift()
    if (nextEntry) startDownloadEntry(urlState, nextEntry)
  } else if (!urlState.inFlight && (!urlState.timedOut || urlState.timedOut.length === 0)) {
    downloadQueuesByUrl.delete(url)
  }
}

const WATCHDOG_TIMEOUT_MS = 15000

function startDownloadEntry(urlState, entry) {
  urlState.inFlight = entry

  entry.watchdogTimer = setTimeout(() => {
    if (urlState.inFlight === entry && !entry.determined) {
      entry.timedOut = true
      if (!urlState.timedOut) {
        urlState.timedOut = []
      }
      urlState.timedOut.push(entry)
      urlState.inFlight = null
      advanceUrlQueue(entry.url, entry)
    }
  }, WATCHDOG_TIMEOUT_MS)

  chrome.downloads.download(
    {
      url: entry.url,
      filename: entry.fullPath,
      conflictAction: 'uniquify',
    },
    (downloadId) => {
      if (chrome.runtime.lastError) {
        if (entry.watchdogTimer) clearTimeout(entry.watchdogTimer)
        console.error('Download failed:', chrome.runtime.lastError.message)
        if (entry.downloadId) {
          pendingDownloadsById.delete(entry.downloadId)
        }
        respondToEntry(entry, { success: false, error: chrome.runtime.lastError.message })
        advanceUrlQueue(entry.url, entry)
        return
      }

      entry.downloadId = downloadId
      const trackingInfo = {
        requestId: entry.requestId,
        tabId: entry.tabId,
        url: entry.url,
      }
      const earlyTerminal = earlyTerminalById.get(downloadId)
      if (earlyTerminal) {
        earlyTerminalById.delete(downloadId)
        markDownloadSettled(downloadId)
      } else {
        trackActiveDownload(downloadId, trackingInfo)
      }

      if (!hasOnDeterminingFilenameSupport) {
        // The request is accepted; file naming is not tracked
        if (entry.watchdogTimer) clearTimeout(entry.watchdogTimer)
        respondToEntry(entry, { success: true, downloadId })
        advanceUrlQueue(entry.url, entry)
        if (earlyTerminal) {
          notifyTabDownloadStatus(entry.tabId, {
            downloadId,
            requestId: entry.requestId,
            url: entry.url,
            status: earlyTerminal.status,
            error: earlyTerminal.error,
          })
        }
        return
      }

      if (!entry.determined) {
        pendingDownloadsById.set(downloadId, entry)
      } else {
        pendingDownloadsById.delete(downloadId)
      }

      respondToEntry(entry, { success: true, downloadId })
      if (earlyTerminal) {
        notifyTabDownloadStatus(entry.tabId, {
          downloadId,
          requestId: entry.requestId,
          url: entry.url,
          status: earlyTerminal.status,
          error: earlyTerminal.error,
        })
      }
    },
  )
}

if (
  hasOnDeterminingFilenameSupport &&
  typeof chrome !== 'undefined' &&
  typeof chrome.downloads?.onCreated?.addListener === 'function'
) {
  chrome.downloads.onCreated.addListener((item) => {
    try {
      if (!chrome.runtime?.id || item.byExtensionId !== chrome.runtime.id) return
      if (!item.id || !item.url) return

      const urlState = downloadQueuesByUrl.get(item.url)
      if (urlState?.inFlight && !urlState.inFlight.downloadId) {
        urlState.inFlight.downloadId = item.id
        if (!urlState.inFlight.determined) {
          pendingDownloadsById.set(item.id, urlState.inFlight)
        }
      }
    } catch (e) {
      console.error('[CPFT] Error in onCreated listener:', e)
    }
  })
}

if (hasOnDeterminingFilenameSupport) {
  chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    let suggested = false
    function safeSuggest(suggestion) {
      if (suggested) return
      suggested = true
      try {
        if (suggestion) {
          suggest(suggestion)
        } else {
          suggest()
        }
      } catch (e) {
        console.error('[CPFT] Error calling suggest:', e)
      }
    }

    try {
      if (!chrome.runtime?.id || item.byExtensionId !== chrome.runtime.id) {
        safeSuggest()
        return
      }

      if (item.id && pendingDownloadsById.has(item.id)) {
        const entry = pendingDownloadsById.get(item.id)
        pendingDownloadsById.delete(item.id)
        if (entry) {
          entry.determined = true
          if (entry.watchdogTimer) clearTimeout(entry.watchdogTimer)
          advanceUrlQueue(entry.url, entry)
          if (entry.fullPath) {
            safeSuggest({ filename: entry.fullPath, conflictAction: 'uniquify' })
            return
          }
        }
      }

      const urlState = downloadQueuesByUrl.get(item.url)
      if (urlState) {
        if (urlState.timedOut && urlState.timedOut.length > 0) {
          const timedOutIdx = urlState.timedOut.findIndex(
            (e) => e.downloadId && item.id === e.downloadId,
          )
          if (timedOutIdx !== -1) {
            const timedEntry = urlState.timedOut.splice(timedOutIdx, 1)[0]
            timedEntry.determined = true
            if (timedEntry.downloadId) {
              pendingDownloadsById.delete(timedEntry.downloadId)
            }
            if (
              urlState.timedOut.length === 0 &&
              !urlState.inFlight &&
              urlState.queue.length === 0
            ) {
              downloadQueuesByUrl.delete(item.url)
            }
            safeSuggest({ filename: timedEntry.fullPath, conflictAction: 'uniquify' })
            return
          }
        }

        if (urlState.inFlight) {
          const entry = urlState.inFlight
          let isMatch = true
          if (urlState.timedOut && urlState.timedOut.length > 0) {
            if (urlState.timedOut.some((e) => e.downloadId && item.id === e.downloadId)) {
              isMatch = false
            }
          }

          if (isMatch) {
            entry.determined = true
            if (entry.watchdogTimer) clearTimeout(entry.watchdogTimer)
            if (entry.downloadId) {
              pendingDownloadsById.delete(entry.downloadId)
            }
            advanceUrlQueue(item.url, entry)
            safeSuggest({ filename: entry.fullPath, conflictAction: 'uniquify' })
            return
          }
        }
      }

      safeSuggest()
    } catch (err) {
      console.error('[CPFT] Error in onDeterminingFilename:', err)
      safeSuggest()
    }
  })
}

if (hasOnDeterminingFilenameSupport) {
  chrome.downloads.onErased.addListener((downloadId) => {
    pendingDownloadsById.delete(downloadId)
  })
}

if (
  typeof chrome !== 'undefined' &&
  typeof chrome.downloads?.onChanged?.addListener === 'function'
) {
  chrome.downloads.onChanged.addListener((delta) => {
    const downloadId = delta?.id
    const nextState = delta?.state?.current
    if (typeof downloadId !== 'number') return
    if (nextState !== 'complete' && nextState !== 'interrupted') return
    if (settledDownloadIds.has(downloadId)) return

    const resolveItem =
      typeof chrome.downloads?.search === 'function'
        ? new Promise((resolve) => {
            try {
              chrome.downloads.search({ id: downloadId }, (items) => {
                if (chrome.runtime?.lastError) {
                  resolve(null)
                  return
                }
                resolve(Array.isArray(items) && items.length > 0 ? items[0] : null)
              })
            } catch {
              resolve(null)
            }
          })
        : Promise.resolve(null)

    Promise.all([takeTrackedDownload(downloadId), resolveItem]).then(([tracked, item]) => {
      if (settledDownloadIds.has(downloadId)) return
      const extId = chrome.runtime?.id
      if (item && extId && item.byExtensionId && item.byExtensionId !== extId) {
        return
      }
      if (!tracked && (!item || !extId || item.byExtensionId !== extId)) {
        return
      }

      let status = /** @type {'complete' | 'interrupted'} */ (nextState)
      let error =
        nextState === 'interrupted'
          ? delta.error?.current || item?.error || 'Download interrupted'
          : undefined

      if (status === 'complete' && item && item.bytesReceived === 0 && item.fileSize === 0) {
        status = 'interrupted'
        error = 'Empty downloaded file'
      }

      if (!tracked) {
        if (earlyTerminalById.size >= 200) {
          const oldest = earlyTerminalById.keys().next().value
          if (oldest !== undefined) earlyTerminalById.delete(oldest)
        }
        earlyTerminalById.set(downloadId, { status, error, url: item?.url })
        return
      }

      markDownloadSettled(downloadId)
      notifyTabDownloadStatus(tracked.tabId, {
        downloadId,
        requestId: tracked.requestId,
        url: tracked.url || item?.url || '',
        status,
        error,
      })
    })
  })
}

function handleDownloadMedia(message, sendResponse, sender) {
  const { url, filename, subfolder, requestId } = message
  if (typeof url !== 'string' || !url.startsWith('https://')) {
    sendResponse({ success: false, error: 'Invalid media URL' })
    return
  }

  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (
      host !== 'twimg.com' &&
      !host.endsWith('.twimg.com') &&
      host !== 'twitter.com' &&
      !host.endsWith('.twitter.com') &&
      host !== 'x.com' &&
      !host.endsWith('.x.com')
    ) {
      sendResponse({ success: false, error: `Unauthorized download host: ${host}` })
      return
    }
  } catch {
    sendResponse({ success: false, error: 'Invalid URL structure' })
    return
  }

  const safeFilename = sanitizeFilename(filename)
  const safeSubfolder = sanitizeSubfolder(subfolder)
  const fullPath = safeSubfolder ? `${safeSubfolder}/${safeFilename}` : safeFilename

  cleanupStalePendingDownloads()

  const entry = {
    url,
    fullPath,
    timestamp: Date.now(),
    sendResponse,
    responded: false,
    determined: false,
    requestId: typeof requestId === 'string' ? requestId : undefined,
    tabId: typeof sender?.tab?.id === 'number' ? sender.tab.id : undefined,
  }

  let urlState = downloadQueuesByUrl.get(url)
  if (!urlState) {
    urlState = { inFlight: null, timedOut: [], queue: [] }
    downloadQueuesByUrl.set(url, urlState)
  }

  if (urlState.inFlight) {
    urlState.queue.push(entry)
  } else {
    startDownloadEntry(urlState, entry)
  }
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: sanitize filenames and paths
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f-\x9f]/g

function sanitizeSubfolder(subfolder) {
  if (typeof subfolder !== 'string' || !subfolder.trim()) {
    return ''
  }

  const rawSegments = subfolder.split(/[/\\]+/)
  const cleanSegments = []

  for (const seg of rawSegments) {
    let clean = seg
      .replace(CONTROL_CHARS_RE, '')
      .replace(/[/\\:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()

    clean = clean.replace(/^[\s.]+|[\s.]+$/g, '').trim()

    if (!clean || clean === '.' || clean === '..') {
      continue
    }

    cleanSegments.push(clean)
  }

  return cleanSegments.join('/')
}

function sanitizeFilename(filename) {
  if (typeof filename !== 'string' || !filename.trim()) {
    return `twitter_media_${Date.now()}`
  }
  return (
    filename
      .replace(CONTROL_CHARS_RE, '')
      .replace(/[/\\:*?"<>|]/g, '_')
      .replace(/\s+/g, ' ')
      .replace(/_+/g, '_')
      .replace(/^[\s._]+|[\s._]+$/g, '')
      .trim() || `twitter_media_${Date.now()}`
  )
}
//#endregion
